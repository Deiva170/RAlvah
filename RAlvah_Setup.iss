#define MyAppName "RAlvah"
#define MyAppVersion "3.2.0"
#define MyAppPublisher "RAlvah Open Source"
#define MyAppExeName "RAlvah.exe"

[Setup]
AppId={{8F3B4A7E-92C1-4D6B-B5A2-3E7F1C9D4A10}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
OutputDir=installer
OutputBaseFilename=RAlvah_Setup
SetupIconFile=src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=zip
SolidCompression=no
WizardStyle=modern
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "dist\RAlvah\*"; DestDir: "{app}"; Excludes: "LibreOfficePortable\*"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "dist\RAlvah\LibreOfficePortable\*"; DestDir: "{app}\LibreOfficePortable"; Flags: ignoreversion recursesubdirs createallsubdirs; Check: ShouldCopyLibreOffice

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[Code]
function ShouldCopyLibreOffice: Boolean;
begin
  Result := not (
    FileExists(ExpandConstant('{app}\LibreOfficePortable\App\libreoffice\program\soffice.exe')) and
    FileExists(ExpandConstant('{app}\LibreOfficePortable\App\libreoffice\program\sal3.dll')) and
    FileExists(ExpandConstant('{app}\LibreOfficePortable\App\libreoffice\program\mergedlo.dll')) and
    FileExists(ExpandConstant('{app}\LibreOfficePortable\App\libreoffice\program\icudt78.dll')) and
    FileExists(ExpandConstant('{app}\LibreOfficePortable\App\libreoffice\program\unopkg.exe'))
  );
end;
