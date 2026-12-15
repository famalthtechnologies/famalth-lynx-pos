using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;

internal sealed class BundledPostgres
{
    public const string Database = "famalth_lynx";
    private const string User = "famalth_local";
    private readonly string root;
    private readonly string data;
    private readonly string credentials;
    public readonly string Bin;

    public BundledPostgres(string root, string packageFolder)
    {
        this.root = root;
        data = Path.Combine(root, "PostgreSQL18Data");
        credentials = Path.Combine(root, "database.credentials");
        Bin = Path.Combine(packageFolder, "PostgreSQL", "bin");
    }

    public bool HasData { get { return Directory.Exists(data); } }

    public void Start(ProcessStartInfo server)
    {
        if (!File.Exists(Path.Combine(Bin, "pg_ctl.exe")))
            throw new InvalidOperationException("This package is missing its PostgreSQL runtime.");
        if (HasData && !File.Exists(credentials))
            throw new InvalidOperationException("The existing database credentials are missing. Recover the original server data before starting.");

        var secrets = ReadCredentials();
        if (!HasData) Initialize(secrets[0]);
        var version = Path.Combine(data, "PG_VERSION");
        if (!File.Exists(version) || File.ReadAllText(version).Trim() != "18")
            throw new InvalidOperationException("The database folder must contain a PostgreSQL 18 cluster.");

        int port;
        if (Status())
        {
            var pidFile = File.ReadAllLines(Path.Combine(data, "postmaster.pid"));
            if (pidFile.Length < 4 || !int.TryParse(pidFile[3], out port) || port < 1 || port > 65535)
                throw new InvalidOperationException("The running PostgreSQL instance has no valid port.");
        }
        else
        {
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            try { port = ((IPEndPoint)listener.LocalEndpoint).Port; }
            finally { listener.Stop(); }
            Run("pg_ctl.exe", "-D " + Quote(data) + " -l " + Quote(Path.Combine(root, "postgresql.log")) +
                " -w -t 60 start -o " + Quote("-h 127.0.0.1 -p " + port.ToString(CultureInfo.InvariantCulture)),
                75, captureOutput: false);
        }
        var portNumber = port.ToString(CultureInfo.InvariantCulture);
        Run("psql.exe", "-X -w -h 127.0.0.1 -p " + portNumber + " -U " + User +
            " -d postgres -c " + Quote("SELECT 1"), 10, password: secrets[0]);
        server.EnvironmentVariables["FAMALTH_BUNDLED_POSTGRES"] = "true";
        server.EnvironmentVariables["DB_DATABASE"] = Database;
        server.EnvironmentVariables["DB_PORT"] = portNumber;
        server.EnvironmentVariables["DB_USER"] = User;
        server.EnvironmentVariables["DB_PASSWORD"] = secrets[0];
        server.EnvironmentVariables["DB_SSL"] = "false";
        server.EnvironmentVariables["JWT_SECRET"] = secrets[1];
        // Keep server-side license and health checks in Local Server mode.
        foreach (var name in new[] { "DATABASE_URL", "DB_HOST", "IS_CLOUD", "CLOUD_MODE", "RENDER" })
            server.EnvironmentVariables[name] = "";
        foreach (var name in new[] { "PGSERVICE", "PGHOSTADDR", "PGOPTIONS" })
            server.EnvironmentVariables.Remove(name);
        server.EnvironmentVariables["FAMALTH_PG_BIN"] = Bin;
        server.EnvironmentVariables["PATH"] = Bin + ";" + server.EnvironmentVariables["PATH"];
    }

    private bool Status()
    {
        return Run("pg_ctl.exe", "-D " + Quote(data) + " status", 10, allowStopped: true) == 0;
    }

    public void Stop()
    {
        if (HasData && Status())
            Run("pg_ctl.exe", "-D " + Quote(data) + " -w -t 30 stop -m fast", 40);
    }

    private string[] ReadCredentials()
    {
        if (!File.Exists(credentials))
        {
            var protectedBytes = ProtectedData.Protect(
                Encoding.UTF8.GetBytes(RandomSecret() + "\n" + RandomSecret()), null, DataProtectionScope.CurrentUser);
            var temporary = credentials + "." + Guid.NewGuid().ToString("N");
            try
            {
                File.WriteAllBytes(temporary, protectedBytes);
                File.Move(temporary, credentials);
            }
            finally { File.Delete(temporary); }
        }
        var values = Encoding.UTF8.GetString(ProtectedData.Unprotect(
            File.ReadAllBytes(credentials), null, DataProtectionScope.CurrentUser)).Split('\n');
        if (values.Length != 2 || values[0].Length < 32 || values[1].Length < 32)
            throw new InvalidOperationException("The saved PostgreSQL credentials are invalid.");
        return values;
    }

    private void Initialize(string password)
    {
        var suffix = Guid.NewGuid().ToString("N");
        var staged = data + ".initializing-" + suffix;
        var passwordFile = Path.Combine(root, ".pg-password-" + suffix);
        try
        {
            File.WriteAllText(passwordFile, password + Environment.NewLine, new UTF8Encoding(false));
            Run("initdb.exe", "-D " + Quote(staged) + " --username=" + User +
                " --pwfile=" + Quote(passwordFile) + " --auth=scram-sha-256 --encoding=UTF8 --no-locale", 120);
            Directory.Move(staged, data);
        }
        finally
        {
            File.Delete(passwordFile);
            if (Directory.Exists(staged)) Directory.Delete(staged, true);
        }
    }

    private int Run(string tool, string arguments, int seconds, bool allowStopped = false,
        string password = null, bool captureOutput = true)
    {
        var error = new StringBuilder();
        var info = new ProcessStartInfo(Path.Combine(Bin, tool), arguments) {
            WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = captureOutput, RedirectStandardError = captureOutput
        };
        info.EnvironmentVariables["PGPASSWORD"] = password ?? "";
        info.EnvironmentVariables["PGCONNECT_TIMEOUT"] = "5";
        info.EnvironmentVariables["PGSSLMODE"] = "disable";
        foreach (var name in new[] { "PGSERVICE", "PGHOSTADDR", "PGOPTIONS" })
            info.EnvironmentVariables.Remove(name);
        info.EnvironmentVariables["PATH"] = Bin + ";" + info.EnvironmentVariables["PATH"];
        using (var process = Process.Start(info))
        {
            if (captureOutput)
            {
                process.OutputDataReceived += delegate { };
                process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) {
                    if (e.Data != null) error.AppendLine(e.Data);
                };
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
            }
            if (!process.WaitForExit(seconds * 1000))
            {
                if (!process.HasExited) process.Kill();
                throw new InvalidOperationException(tool + " timed out. Check postgresql.log in the server data folder.");
            }
            if (captureOutput) process.WaitForExit();
            var code = process.ExitCode;
            if (code != 0 && !(allowStopped && code == 3))
                throw new InvalidOperationException(tool + " exited with code " + code + ". " +
                    (captureOutput ? error.ToString().Trim() : "Check postgresql.log in the server data folder."));
            return code;
        }
    }

    private static string RandomSecret()
    {
        var bytes = new byte[32];
        using (var random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
        return Convert.ToBase64String(bytes);
    }

    private static string Quote(string value) { return "\"" + value + "\""; }
}
