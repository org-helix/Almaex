; helix-study installer for Windows (Inno Setup 6).
;
; Build helix-study first, then from the repository root:
;   iscc packaging\windows\helix-study.iss
; The installer lands in dist\almaex-windows-setup.exe.
;
; Installs for the current user by default: no administrator rights, no UAC prompt.
; IT staff can install for every user of the machine with:  almaex-windows-setup.exe /ALLUSERS
; Silent install:  almaex-windows-setup.exe /VERYSILENT /SUPPRESSMSGBOXES

#define AppName "Almaex"
#define Exe "..\..\target\release\helix-study.exe"
#ifndef AppVersion
  #define AppVersion GetStringFileInfo(Exe, "ProductVersion")
#endif

[Setup]
; Never change AppId: it is how Windows recognises Almaex for updates and uninstall.
AppId={{FF4D5A7A-DCC2-43EF-AAFB-9CDC7B753F6E}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Helix
AppPublisherURL=https://github.com/org-helix
AppSupportURL=https://github.com/org-helix/helix-study/issues
AppUpdatesURL=https://github.com/org-helix/helix-study/releases
VersionInfoVersion={#AppVersion}
VersionInfoProductName={#AppName}
VersionInfoDescription={#AppName} setup

DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableReadyPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=commandline
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0

CloseApplications=yes
UninstallDisplayIcon={app}\helix-study.exe
UninstallDisplayName={#AppName}

WizardStyle=modern
SetupIconFile=..\..\assets\icon\helix-study.ico
WizardImageFile=wizard-100.bmp,wizard-125.bmp,wizard-150.bmp,wizard-200.bmp
WizardSmallImageFile=wizard-small-100.bmp,wizard-small-125.bmp,wizard-small-150.bmp,wizard-small-200.bmp
ShowLanguageDialog=auto

OutputDir=..\..\dist
OutputBaseFilename=almaex-windows-setup
Compression=lzma2/max
SolidCompression=yes

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#Exe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\assets\fonts\OFL-*.txt"; DestDir: "{app}\licenses"; Flags: ignoreversion

[InstallDelete]
; The shortcuts from before the app was renamed (Helix Study, up to 0.4).
Type: files; Name: "{autoprograms}\Helix Study.lnk"
Type: files; Name: "{autodesktop}\Helix Study.lnk"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\helix-study.exe"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\helix-study.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\helix-study.exe"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent
; An update started from the app (/relaunch=1) opens it again once installed.
Filename: "{app}\helix-study.exe"; Flags: nowait; Check: Relaunch

[Code]
function Relaunch: Boolean;
begin
  Result := ExpandConstant('{param:relaunch|0}') = '1';
end;
