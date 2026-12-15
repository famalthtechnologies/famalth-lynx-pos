#ifndef LynxServerBinary
  #define LynxServerBinary "..\backend\server.exe"
#endif
#ifndef LynxServerLauncher
  #define LynxServerLauncher "..\backend\run_hidden.vbs"
#endif
#ifdef LynxLicense
  #define LynxPrivateUpdate
#else
  #ifdef LynxSysConfig
    #define LynxPrivateUpdate
  #endif
#endif

[Setup]
AppName=Famalth Lynx
AppId={{8C07A1B8-7BE7-4F73-9A89-42D8F7B9D322}
AppVersion=1.1.32
AppPublisher=Famalth Technologies
DefaultDirName={sd}\FamalthLynx
UsePreviousAppDir=yes
DefaultGroupName=Famalth Lynx
#ifndef LynxPrivateUpdate
OutputBaseFilename=Famalth_Lynx_Installer
OutputDir=Output
#else
OutputBaseFilename=Famalth_Lynx_Private_Update
OutputDir=Output\Private
#endif
Compression=lzma
SolidCompression=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
CloseApplicationsFilter=FamalthLynx.exe
RestartApplications=no


[Files]
; Famalth Lynx client files
Source: "server_config.default.json"; DestDir: "{app}"; DestName: "server_config.json"; Flags: onlyifdoesntexist uninsneveruninstall
Source: "..\build\windows\x64\runner\Release\*"; DestDir: "{app}"; Excludes: "server_config.json,server_port.txt,server.exe,run_hidden.vbs,client.json,sync_status.json,*.enc,*.key,.env"; Flags: ignoreversion recursesubdirs createallsubdirs
; Update only a provisioned Local Server. Its original installer owns its files.
Source: "{#LynxServerBinary}"; DestDir: "{code:GetBackendDirectory}"; DestName: "server.exe"; Flags: ignoreversion uninsneveruninstall; Check: HasBackendUpdate
Source: "{#LynxServerLauncher}"; DestDir: "{code:GetBackendDirectory}"; DestName: "run_hidden.vbs"; Flags: ignoreversion uninsneveruninstall; Check: HasBackendUpdate
#ifdef LynxLicense
Source: "{#LynxLicense}"; DestDir: "{code:GetBackendDirectory}"; DestName: "license.key"; Flags: ignoreversion uninsneveruninstall; Check: HasBackendUpdate
#endif
#ifdef LynxSysConfig
Source: "{#LynxSysConfig}"; DestDir: "{code:GetBackendDirectory}"; DestName: "sysConfig.enc"; Flags: ignoreversion uninsneveruninstall; Check: HasBackendUpdate
#endif
Source: "..\windows\runner\resources\app_icon.ico"; DestDir: "{app}\resources"; Flags: ignoreversion
Source: "vc_redist.x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[InstallDelete]
Type: files; Name: "{app}\sync_status.json"
Type: files; Name: "{app}\client.json"
Type: files; Name: "{code:GetBackendDirectory}\sync_status.json"; Check: HasBackendUpdate
Type: files; Name: "{code:GetBackendDirectory}\client.json"; Check: HasBackendUpdate
; Older builds can restore the client record from this mirror.
Type: files; Name: "{code:GetBackendDirectory}\backend\client.json"; Check: HasBackendUpdate

[Icons]
Name: "{group}\Famalth Lynx"; Filename: "{app}\FamalthLynx.exe"; IconFilename: "{app}\resources\app_icon.ico"
Name: "{commondesktop}\Famalth Lynx"; Filename: "{app}\FamalthLynx.exe"; IconFilename: "{app}\resources\app_icon.ico"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional icons:"

[Run]
; VC++ Redist is required for both Flutter Windows apps and Node.js
Filename: "{tmp}\vc_redist.x64.exe"; Parameters: "/install /quiet /norestart"; Check: NeedsVC

Filename: "{sys}\wscript.exe"; Parameters: """{code:GetBackendDirectory}\run_hidden.vbs"""; WorkingDir: "{code:GetBackendDirectory}"; Flags: runhidden; Check: HasBackendUpdate
Filename: "{app}\FamalthLynx.exe"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent

[Code]
const
  BackendUninstallKey = 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{8C07A1B8-7BE7-4F73-9A89-42D8F7B9D323}_is1';

var
  BackendDirectory: String;
  BackendStopped: Boolean;
  InstallSucceeded: Boolean;

function IsProvisionedBackend(const Dir: String): Boolean;
begin
  Result := (Dir <> '') and FileExists(AddBackslash(Dir) + 'config.enc') and
    (FileExists(AddBackslash(Dir) + 'server.exe') or
     FileExists(AddBackslash(Dir) + 'server_port.txt') or
     FileExists(AddBackslash(Dir) + 'run_hidden.vbs'));
end;

function GetBackendDirectory(Param: String): String;
begin
  Result := BackendDirectory;
  if Result = '' then Result := ExpandConstant('{app}');
end;

function HasBackendUpdate: Boolean;
begin
  Result := BackendDirectory <> '';
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Candidate, ScriptPath, ScriptText, Target: String;
  Code: Integer;
begin
  Result := '';
  NeedsRestart := False;
  BackendDirectory := '';
  Candidate := ExpandConstant('{app}');
  if IsProvisionedBackend(Candidate) then
    BackendDirectory := RemoveBackslashUnlessRoot(Candidate)
  else if RegQueryStringValue(HKLM64, BackendUninstallKey, 'InstallLocation', Candidate) and
    IsProvisionedBackend(Candidate) then
    BackendDirectory := RemoveBackslashUnlessRoot(Candidate);

  if not HasBackendUpdate then
  begin
#ifdef LynxPrivateUpdate
    Result := 'This private update requires a configured Famalth Lynx Local Server on this PC.';
#endif
    Exit;
  end;

  Target := AddBackslash(BackendDirectory) + 'server.exe';
  StringChangeEx(Target, '''', '''''', True);
  ScriptPath := ExpandConstant('{tmp}\famalth-update-backend.ps1');
  ScriptText := '$ErrorActionPreference = ''Stop''' + #13#10 +
    '$target = ''' + Target + '''' + #13#10 +
    '$owned = Get-CimInstance Win32_Process -Filter "Name=''server.exe''" | Where-Object { $_.ExecutablePath -ieq $target }' + #13#10 +
    'if (!$owned) { exit 0 }' + #13#10 +
    '$owned | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Wait-Process -Id $_.ProcessId -Timeout 15 -ErrorAction SilentlyContinue }' + #13#10 +
    'if (Get-CimInstance Win32_Process -Filter "Name=''server.exe''" | Where-Object { $_.ExecutablePath -ieq $target }) { exit 1 }' + #13#10 +
    'exit 10';

  if SaveStringToFile(ScriptPath, ScriptText, False) then
  begin
    if Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -ExecutionPolicy Bypass -File "' + ScriptPath + '"',
      '', SW_HIDE, ewWaitUntilTerminated, Code) then
    begin
      BackendStopped := Code = 10;
      if (Code = 0) or BackendStopped then Exit;
    end;
  end;
  Result := 'Could not stop the Local Server at ' + BackendDirectory +
    '. Close it before installing the update.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssDone then InstallSucceeded := True;
end;

procedure DeinitializeSetup();
var
  Code: Integer;
begin
  { If installation was cancelled after stopping the server, restart the server left on disk. }
  if BackendStopped and (not InstallSucceeded) and
    FileExists(AddBackslash(BackendDirectory) + 'run_hidden.vbs') then
    Exec(ExpandConstant('{sys}\wscript.exe'),
      '"' + AddBackslash(BackendDirectory) + 'run_hidden.vbs"',
      BackendDirectory, SW_HIDE, ewNoWait, Code);
end;

function NeedsVC: Boolean;
var
  VCRuntimeInstalled: Cardinal;
begin
  if RegQueryDWordValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Installed', VCRuntimeInstalled) or
     RegQueryDWordValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\VisualStudio\14.0\VC\Runtimes\x64', 'Installed', VCRuntimeInstalled) then
  begin
    Result := (VCRuntimeInstalled <> 1);
  end
  else
  begin
    Result := True;
  end;
end;
