#ifndef AppVersion
  #define AppVersion "0.2.0"
#endif
#ifndef AppArch
  #define AppArch "x64"
#endif
#ifndef RustDir
  #define RustDir "target\release"
#endif
#ifndef UnpackedDir
  #define UnpackedDir "dist\renderer\win-unpacked"
#endif
#ifndef CompressionMode
  #define CompressionMode "lzma2/ultra64"
#endif
#ifndef OutputName
  #define OutputName "Onboarder-" + AppVersion + "-DEVELOPMENT-" + AppArch
#endif

[Setup]
AppId=Onboarder.Windows
AppName=Onboarder
AppVersion={#AppVersion}
AppVerName=Onboarder {#AppVersion}
AppPublisher=Amit Pandey
AppPublisherURL=https://onboarder.amit.codes/
AppSupportURL=https://github.com/Amitpandey88/onboarder/issues
AppUpdatesURL=https://github.com/Amitpandey88/onboarder/releases
VersionInfoVersion={#AppVersion}.0
VersionInfoCompany=Amit Pandey
VersionInfoProductName=Onboarder
VersionInfoDescription=Onboarder Desktop Installer
VersionInfoCopyright=MIT License - Amit Pandey
SetupIconFile=onboarder.ico
WizardStyle=modern dynamic
WizardImageFile=dist\assets\wizard-light.png
WizardImageFileDynamicDark=dist\assets\wizard-dark.png
WizardSmallImageFile=dist\assets\wizard-small-light.png
WizardSmallImageFileDynamicDark=dist\assets\wizard-small-dark.png
LicenseFile=..\..\LICENSE
DefaultDirName={localappdata}\Programs\Onboarder
UsePreviousAppDir=yes
UsePreviousTasks=yes
DisableDirPage=auto
PrivilegesRequired=lowest
#if AppArch == "arm64"
ArchitecturesAllowed=arm64
ArchitecturesInstallIn64BitMode=arm64
#else
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#endif
MinVersion=10.0.19041
DisableProgramGroupPage=yes
Compression={#CompressionMode}
LZMAUseSeparateProcess=yes
SolidCompression=yes
CloseApplications=yes
RestartApplications=yes
ChangesEnvironment=yes
OutputDir=dist\installer
OutputBaseFilename={#OutputName}
UninstallDisplayIcon={app}\Onboarder.exe
UninstallDisplayName=Onboarder

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "webshortcut"; Description: "Create Start Menu shortcut for Onboarder Web (browser workspace)"; GroupDescription: "{cm:AdditionalIcons}"
Name: "addtopath"; Description: "Add 'onboarder' CLI to my user PATH"; GroupDescription: "Developer integrations:"
Name: "contextmenu"; Description: "Add 'Open with Onboarder' to File Explorer folder menus"; GroupDescription: "Developer integrations:"

[Files]
Source: "{#RustDir}\desktop.exe"; DestDir: "{app}"; DestName: "Onboarder.exe"; Flags: ignoreversion
Source: "{#RustDir}\onboarder-web.exe"; DestDir: "{app}"; DestName: "onboarder-web.exe"; Flags: ignoreversion
Source: "{#UnpackedDir}\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs

[Registry]
Root: HKCU; Subkey: "Software\Classes\Directory\shell\Onboarder"; ValueType: string; ValueData: "Open with Onboarder"; Tasks: contextmenu; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Directory\shell\Onboarder"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\Onboarder.exe"",0"; Tasks: contextmenu
Root: HKCU; Subkey: "Software\Classes\Directory\shell\Onboarder\command"; ValueType: string; ValueData: """{app}\Onboarder.exe"" ""%1"""; Tasks: contextmenu
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\Onboarder"; ValueType: string; ValueData: "Open with Onboarder"; Tasks: contextmenu; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\Onboarder"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\Onboarder.exe"",0"; Tasks: contextmenu
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\Onboarder\command"; ValueType: string; ValueData: """{app}\Onboarder.exe"" ""%V"""; Tasks: contextmenu

[Icons]
Name: "{group}\Onboarder"; Filename: "{app}\Onboarder.exe"; IconFilename: "{app}\Onboarder.exe"
Name: "{group}\Onboarder Web"; Filename: "{app}\onboarder-web.exe"; IconFilename: "{app}\onboarder-web.exe"; WorkingDir: "{userdocs}"; Tasks: webshortcut
Name: "{autodesktop}\Onboarder"; Filename: "{app}\Onboarder.exe"; IconFilename: "{app}\Onboarder.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Onboarder.exe"; Description: "{cm:LaunchProgram,Onboarder}"; Flags: nowait postinstall skipifsilent

[Code]
const
  EnvSubkey = 'Environment';

function NormalizePathEntry(const Value: string): string;
begin
  Result := Trim(Value);
  while (Length(Result) > 1) and (Result[Length(Result)] = '\') do
    Delete(Result, Length(Result), 1);
end;

procedure UpdateUserPath(const DirPath: string; const AddEntry: Boolean);
var
  Current, Entry, NormTarget, Updated, Sep: string;
  StartPos, SemiPos: Integer;
  Found: Boolean;
begin
  if not RegQueryStringValue(HKEY_CURRENT_USER, EnvSubkey, 'Path', Current) then
    Current := '';
  NormTarget := Lowercase(NormalizePathEntry(DirPath));
  Updated := '';
  Found := False;
  StartPos := 1;
  while StartPos <= Length(Current) do
  begin
    SemiPos := Pos(';', Copy(Current, StartPos, Length(Current)));
    if SemiPos = 0 then
    begin
      Entry := Copy(Current, StartPos, Length(Current));
      StartPos := Length(Current) + 1;
    end
    else
    begin
      Entry := Copy(Current, StartPos, SemiPos - 1);
      StartPos := StartPos + SemiPos;
    end;
    if Trim(Entry) = '' then
      Continue;
    if Lowercase(NormalizePathEntry(Entry)) = NormTarget then
    begin
      Found := True;
      if not AddEntry then
        Continue;
    end;
    if Updated <> '' then
      Sep := ';'
    else
      Sep := '';
    Updated := Updated + Sep + Entry;
  end;
  if AddEntry and (not Found) then
  begin
    if Updated <> '' then
      Updated := Updated + ';' + DirPath
    else
      Updated := DirPath;
  end;
  if Updated = '' then
    RegDeleteValue(HKEY_CURRENT_USER, EnvSubkey, 'Path')
  else
    RegWriteExpandStringValue(HKEY_CURRENT_USER, EnvSubkey, 'Path', Updated);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  CliDir: string;
begin
  if CurStep = ssPostInstall then
  begin
    CliDir := ExpandConstant('{app}\runtime\resources\workspace\desktop-bin');
    if WizardIsTaskSelected('addtopath') then
      UpdateUserPath(CliDir, True)
    else
      UpdateUserPath(CliDir, False);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  CliDir, RoamingData, LocalData: string;
begin
  if CurUninstallStep = usUninstall then
  begin
    CliDir := ExpandConstant('{app}\runtime\resources\workspace\desktop-bin');
    UpdateUserPath(CliDir, False);
    if not UninstallSilent then
    begin
      if MsgBox('Also remove Onboarder preferences, recent project history, and saved credentials?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      begin
        RoamingData := ExpandConstant('{userappdata}\Onboarder');
        LocalData := ExpandConstant('{localappdata}\Onboarder');
        if DirExists(RoamingData) then DelTree(RoamingData, True, True, True);
        if DirExists(LocalData) then DelTree(LocalData, True, True, True);
      end;
    end;
  end;
end;
