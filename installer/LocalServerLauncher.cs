using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class LocalServerLauncher : Form
{
    private static readonly string[] RequiredFiles = { "license.key", "sysConfig.enc" };
    private readonly string dataFolder = GetDataFolder();
    private readonly NumericUpDown port = new NumericUpDown { Minimum = 1, Maximum = 65535, Value = 3000 };
    private readonly CheckBox lan = new CheckBox { Text = "Allow connections from other computers on the LAN", AutoSize = true };
    private readonly Label status = new Label { AutoSize = true, MaximumSize = new Size(510, 0) };
    private readonly Button start = new Button { Text = "Start server", AutoSize = true };
    private readonly Button stop = new Button { Text = "Stop server", AutoSize = true, Enabled = false };
    private readonly Button import = new Button { Text = "Import license and system configuration", AutoSize = true };
    private readonly Button copyUrl = new Button { Text = "Copy connection address", AutoSize = true, Enabled = false };
    private readonly BundledPostgres postgres;
    private readonly FileStream launcherLock;
    private Process server;
    private bool busy;
    private bool closing;
    private bool useBundledDatabase;
    private bool waitingForActivation;
    private bool checkingHealth;
    private int activePort;
    private readonly Timer monitor = new Timer { Interval = 1000 };

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int GetCurrentPackageFamilyName(ref uint length, StringBuilder name);

    private static string GetDataFolder()
    {
        const int insufficientBuffer = 122;
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        uint length = 0;
        if (GetCurrentPackageFamilyName(ref length, null) == insufficientBuffer)
        {
            var family = new StringBuilder((int)length);
            if (GetCurrentPackageFamilyName(ref length, family) == 0)
                return Path.Combine(local, "Packages", family.ToString(), "LocalState", "ServerData");
        }
        return Path.Combine(local, "Famalth", "LynxLocalServer");
    }

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try { Application.Run(new LocalServerLauncher()); }
        catch (Exception error) { MessageBox.Show(error.Message, "Famalth Lynx Local Server"); }
    }

    private LocalServerLauncher()
    {
        Directory.CreateDirectory(dataFolder);
        try { launcherLock = File.Open(Path.Combine(dataFolder, "launcher.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
        catch (IOException) { throw new InvalidOperationException("Famalth Lynx Local Server is already open for this Windows user."); }
        postgres = new BundledPostgres(dataFolder, AppDomain.CurrentDomain.BaseDirectory);
        Text = "Famalth Lynx Local Server";
        ClientSize = new Size(550, 340);
        StartPosition = FormStartPosition.CenterScreen;
        var panel = new FlowLayoutPanel {
            Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown,
            WrapContents = false, AutoScroll = true, Padding = new Padding(15)
        };
        Controls.Add(panel);
        panel.Controls.Add(status);
        copyUrl.Click += delegate { RunAction(() => Clipboard.SetText(ConnectionUrl(activePort))); };
        panel.Controls.Add(copyUrl);
        var advanced = new CheckBox { Text = "Advanced settings", AutoSize = true };
        var settings = new FlowLayoutPanel {
            AutoSize = true, FlowDirection = FlowDirection.TopDown, WrapContents = false, Visible = false
        };
        advanced.CheckedChanged += delegate { settings.Visible = advanced.Checked; };
        panel.Controls.Add(advanced);
        panel.Controls.Add(settings);
        settings.Controls.Add(import);
        import.Click += async delegate {
            if (ImportConfig()) await StartServer(true);
        };
        var portRow = new FlowLayoutPanel { AutoSize = true };
        portRow.Controls.Add(new Label { Text = "API port", AutoSize = true });
        portRow.Controls.Add(port);
        settings.Controls.Add(portRow);
        settings.Controls.Add(lan);
        settings.Controls.Add(start);
        settings.Controls.Add(stop);
        AddButton(settings, "Open server data folder", delegate { Process.Start("explorer.exe", "\"" + dataFolder + "\""); });

        int savedPort;
        if (int.TryParse(ReadSetting("server_port.txt"), out savedPort) && savedPort >= 1 && savedPort <= 65535)
            port.Value = savedPort;
        lan.Checked = ReadSetting("lan_enabled.txt") == "true";
        start.Click += async delegate { await StartServer(false); };
        stop.Click += async delegate { await StopServer(); };
        monitor.Tick += async delegate {
            if (busy) return;
            if (server == null)
            {
                if (waitingForActivation && HasProvisioning()) await StartServer(true);
                return;
            }
            if (server.HasExited)
            {
                var exitCode = server.ExitCode;
                await StopServer();
                if (server == null && exitCode != 0)
                    status.Text = "Local Server stopped unexpectedly. You can restart it from Advanced settings.";
            }
            else if (!copyUrl.Enabled && !checkingHealth) await CheckHealth();
        };
        Shown += async delegate { await StartServer(true); };
        FormClosing += async delegate(object sender, FormClosingEventArgs args) {
            if (closing) return;
            if (busy) { args.Cancel = true; return; }
            if (server == null && !useBundledDatabase) return;
            args.Cancel = true;
            if (await StopServer())
            {
                closing = true;
                Close();
            }
        };
        FormClosed += delegate { monitor.Dispose(); launcherLock.Dispose(); };
        status.Text = "Preparing Local Server…";
    }

    private string ReadSetting(string name)
    {
        var path = Path.Combine(dataFolder, name);
        return File.Exists(path) ? File.ReadAllText(path).Trim() : "";
    }

    private static string ConnectionUrl(int port)
    {
        return "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture);
    }

    private void AddButton(Control parent, string caption, Action action)
    {
        var button = new Button { Text = caption, AutoSize = true };
        button.Click += delegate { RunAction(action); };
        parent.Controls.Add(button);
    }

    private void RunAction(Action action)
    {
        try { action(); }
        catch (Exception error) { MessageBox.Show(this, error.Message, Text); }
    }

    private bool ImportConfig()
    {
        try
        {
            using (var dialog = new FolderBrowserDialog { Description = "Select the folder containing license.key and sysConfig.enc." })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return false;
                foreach (var name in RequiredFiles)
                    if (!File.Exists(Path.Combine(dialog.SelectedPath, name)))
                        throw new FileNotFoundException("The selected folder is missing " + name + ".");
                foreach (var name in RequiredFiles)
                {
                    var source = Path.Combine(dialog.SelectedPath, name);
                    var destination = Path.Combine(dataFolder, name);
                    if (!String.Equals(Path.GetFullPath(source), Path.GetFullPath(destination), StringComparison.OrdinalIgnoreCase))
                        File.Copy(source, destination, true);
                }
                return true;
            }
        }
        catch (Exception error) { status.Text = error.Message; return false; }
    }

    private bool HasProvisioning()
    {
        return RequiredFiles.All(name => File.Exists(Path.Combine(dataFolder, name)));
    }

    private void SetControls()
    {
        start.Enabled = import.Enabled = port.Enabled = lan.Enabled = !busy && server == null;
        stop.Enabled = !busy && (server != null || useBundledDatabase);
    }

    private async Task StartServer(bool automatic)
    {
        if (busy || server != null) return;
        if (!HasProvisioning())
        {
            waitingForActivation = true;
            status.Text = "Local Server is installed. Your Famalth administrator needs to activate it before it can run.";
            monitor.Start();
            return;
        }
        waitingForActivation = false;
        busy = true;
        SetControls();
        status.Text = "Preparing Local Server…";
        Exception launchError = null;
        try
        {
            var selectedPort = (int)port.Value;
            var allowLan = lan.Checked;
            if (automatic && File.Exists(Path.Combine(dataFolder, "server_port.txt")))
            {
                if (!int.TryParse(ReadSetting("server_port.txt"), out selectedPort) || selectedPort < 1 || selectedPort > 65535)
                    throw new InvalidOperationException("The saved API port in server_port.txt is invalid.");
            }
            else if (automatic)
                selectedPort = SelectPort(selectedPort);
            server = await Task.Run(() => LaunchServer(selectedPort, allowLan, !automatic));
            activePort = selectedPort;
            port.Value = activePort;
            monitor.Start();
            status.Text = "Starting Local Server. The first start prepares its database.";
        }
        catch (Exception error)
        {
            launchError = error;
        }
        try
        {
            if (launchError == null) return;
            var errorDetail = launchError.Message;
            if (useBundledDatabase)
            {
                try { await Task.Run(() => postgres.Stop()); useBundledDatabase = false; }
                catch (Exception cleanup) { errorDetail += Environment.NewLine + cleanup.Message; }
            }
            status.Text = "Local Server could not start. Open Advanced settings to try again or share the launcher log with support.";
            try { File.AppendAllText(Path.Combine(dataFolder, "launcher.log"), DateTimeOffset.Now + " " + errorDetail + Environment.NewLine); }
            catch (IOException) { status.Text = errorDetail; }
            catch (UnauthorizedAccessException) { status.Text = errorDetail; }
        }
        finally { busy = false; SetControls(); }
    }

    private static int SelectPort(int preferredPort)
    {
        var listeners = IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners();
        for (var candidate = preferredPort; candidate <= Math.Min(preferredPort + 50, 65535); candidate++)
            if (!listeners.Any(endpoint => endpoint.Port == candidate)) return candidate;
        throw new InvalidOperationException("No nearby Local Server port is available.");
    }

    private async Task CheckHealth()
    {
        var active = server;
        var url = ConnectionUrl(activePort);
        checkingHealth = true;
        try
        {
            var response = await Task.Run(() => ReadHealth(url));
            if (server != active || busy) return;
            switch (response)
            {
                case "OK":
                    status.Text = "Local Server is ready at " + url + ". You can minimize this window.";
                    if (lan.Checked) status.Text += " Other computers may need the API port allowed through Windows Firewall.";
                    copyUrl.Enabled = true;
                    break;
                case "LICENSE_ERROR":
                    status.Text = "Local Server needs activation or a license renewal. Contact your Famalth administrator.";
                    break;
                case "AUTO_REINSTALL":
                case "RECOVER_CONFIG":
                case "FULL_RECOVERY":
                    status.Text = "Local Server needs attention. Contact your Famalth administrator.";
                    break;
            }
        }
        finally { checkingHealth = false; }
    }

    private static string ReadHealth(string url)
    {
        try
        {
            var request = (HttpWebRequest)WebRequest.Create(url + "/health");
            request.Proxy = null;
            request.Timeout = request.ReadWriteTimeout = 1500;
            using (var response = request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream()))
            {
                var json = new System.Web.Script.Serialization.JavaScriptSerializer().DeserializeObject(reader.ReadToEnd())
                    as System.Collections.Generic.Dictionary<string, object>;
                object action;
                return json != null && json.TryGetValue("action", out action) ? action as string : null;
            }
        }
        catch (WebException) { return null; }
        catch (IOException) { return null; }
        catch (ArgumentException) { return null; }
        catch (InvalidOperationException) { return null; }
    }

    private Process LaunchServer(int selectedPort, bool allowLan, bool savePortSelection)
    {
        foreach (var name in RequiredFiles)
            if (!File.Exists(Path.Combine(dataFolder, name)))
                throw new FileNotFoundException("Import the provisioned configuration. Missing " + name + ".");

        var portNumber = selectedPort.ToString(CultureInfo.InvariantCulture);
        if (IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(endpoint => endpoint.Port == selectedPort))
            throw new InvalidOperationException("API port " + portNumber +
                " is already in use. Free that port or choose another port in Local Server setup.");
        var portFile = Path.Combine(dataFolder, "server_port.txt");
        if (!File.Exists(portFile) || (savePortSelection && ReadSetting("server_port.txt") != portNumber))
            File.WriteAllText(portFile, portNumber);
        File.WriteAllText(Path.Combine(dataFolder, "lan_enabled.txt"), allowLan ? "true" : "false");
        var info = new ProcessStartInfo {
            FileName = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "server.exe"),
            WorkingDirectory = dataFolder,
            UseShellExecute = false,
            RedirectStandardInput = true,
            CreateNoWindow = false
        };
        info.EnvironmentVariables["FAMALTH_SERVER_DATA_DIR"] = dataFolder;
        info.EnvironmentVariables["FAMALTH_SERVER_LAUNCHER"] = "true";
        info.EnvironmentVariables["PORT"] = portNumber;
        info.EnvironmentVariables["HOST"] = allowLan ? "0.0.0.0" : "127.0.0.1";
        useBundledDatabase = postgres.HasData || !File.Exists(Path.Combine(dataFolder, "config.enc"));
        if (useBundledDatabase) postgres.Start(info);
        else
        {
            var pgBin = ReadSetting("pg_bin.txt");
            if (Directory.Exists(pgBin))
            {
                info.EnvironmentVariables["FAMALTH_PG_BIN"] = pgBin;
                info.EnvironmentVariables["PATH"] = pgBin + ";" + info.EnvironmentVariables["PATH"];
            }
        }
        return Process.Start(info);
    }

    private async Task<bool> StopServer()
    {
        busy = true;
        SetControls();
        copyUrl.Enabled = false;
        monitor.Stop();
        status.Text = "Stopping Local Server…";
        try
        {
            await Task.Run(() => {
                if (server != null)
                {
                    if (!server.HasExited)
                    {
                        try
                        {
                            server.StandardInput.WriteLine("stop");
                            server.StandardInput.Flush();
                        }
                        catch (IOException) { }
                        if (!server.WaitForExit(15000)) throw new InvalidOperationException("The server is still shutting down. Try Stop server again.");
                    }
                    server.Dispose();
                    server = null;
                }
                if (useBundledDatabase)
                {
                    postgres.Stop();
                    useBundledDatabase = false;
                }
            });
            status.Text = "Local Server stopped.";
            return true;
        }
        catch (Exception error)
        {
            status.Text = error.Message;
            return false;
        }
        finally { busy = false; SetControls(); }
    }
}
