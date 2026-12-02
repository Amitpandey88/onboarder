[Setup]
AppId=Onboarder.Windows
SetupIconFile=onboarder.ico
AppName=Onboarder
AppVersion=0.1.0
AppPublisher=Amit Pandey
DefaultDirName={localappdata}\Programs\Onboarder
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
DisableProgramGroupPage=yes
Compression=lzma2/fast
SolidCompression=yes
OutputDir=dist\installer
OutputBaseFilename=Onboarder-0.1.0-DEVELOPMENT-x64
UninstallDisplayIcon={app}\runtime\Onboarder.exe
[Files]
Source: "target\release\desktop.exe"; DestDir: "{app}"; DestName: "Onboarder.exe"; Flags: ignoreversion
Source: "dist\renderer\win-unpacked\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{group}\Onboarder"; Filename: "{app}\Onboarder.exe"; IconFilename: "{app}\runtime\Onboarder.exe"
Name: "{group}\Onboarder Web"; Filename: "{app}\runtime\resources\workspace\node\node.exe"; Parameters: """{app}\runtime\resources\workspace\browser.mjs"""; IconFilename: "{app}\runtime\Onboarder.exe"; WorkingDir: "{userdocs}"
