#ifndef PayloadDir
  #error PayloadDir must be provided by build-installer.mjs
#endif
#ifndef OutputDir
  #error OutputDir must be provided by build-installer.mjs
#endif
#ifndef AppVersion
  #define AppVersion "1.12.0"
#endif

[Setup]
AppId={{E6D5CEB7-A082-429C-94D7-0C543883824A}
AppName=南网业绩助手连接器
AppVersion={#AppVersion}
AppPublisher=南网业绩助手
AppPublisherURL=https://wyf-cloud.github.io/nanwang-performance-assistant/
AppSupportURL=https://wyf-cloud.github.io/nanwang-performance-assistant/
DefaultDirName={localappdata}\Programs\NanwangConnector
DefaultGroupName=南网业绩助手
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutputDir}
OutputBaseFilename=NanwangConnector-{#AppVersion}-Setup-x64
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes
UninstallDisplayName=南网业绩助手连接器
UninstallDisplayIcon={app}\desktop\NanwangConnector.exe
CloseApplications=force
RestartApplications=no
SetupLogging=yes
VersionInfoDescription=南网业绩助手连接器安装程序
VersionInfoVersion={#AppVersion}
InfoBeforeFile={#PayloadDir}\安装说明.txt

[Languages]
Name: "chinesesimp"; MessagesFile: "compiler:Default.isl"

[LangOptions]
LanguageName=简体中文
LanguageID=$0804

[Messages]
SetupAppTitle=安装南网业绩助手连接器
SetupWindowTitle=安装向导 — %1
WelcomeLabel1=欢迎安装 [name]
WelcomeLabel2=本程序将安装 [name/ver]。%n%n安装后可以直接打开平台网页使用。连接器提供独立窗口，点击“打开官网”即可进入平台。%n%n点击“下一步”继续。
ButtonNext=下一步(&N) >
ButtonBack=< 上一步(&B)
ButtonInstall=安装(&I)
ButtonCancel=取消
ButtonFinish=完成(&F)
ButtonYes=是(&Y)
ButtonNo=否(&N)
ButtonOK=确定
SelectDirLabel3=安装程序将把 [name] 安装到以下文件夹。
SelectDirBrowseLabel=点击“下一步”继续，或点击“浏览”选择其他文件夹。
SelectDirDesc=选择安装位置
SelectDirLabel=选择安装文件夹。
ButtonBrowse=浏览(&B)...
SelectTasksLabel2=选择需要的附加设置，然后点击“下一步”。
SelectTasksDesc=附加设置
SelectTasksLabel=选择安装时需要启用的功能。
ReadyLabel1=准备安装 [name]
ReadyLabel2a=点击“安装”开始安装。点击“上一步”可以检查设置。
ReadyMemoDir=安装位置
ReadyMemoTasks=附加设置
InstallingLabel=正在安装 [name]，请稍候。
InstallingLabel2=正在安装，请稍候...
FinishedHeadingLabel=[name] 安装完成
FinishedLabelNoIcons=安装已完成。请从开始菜单打开连接器，然后打开平台网页。
FinishedLabel=安装已完成。点击连接器窗口中的“打开官网”进入平台。使用期间可将窗口最小化到任务栏。
ClickFinish=点击“完成”关闭安装程序。
ConfirmUninstall=确定卸载 %1 及其程序组件吗？本机资料库、浏览器配置及运行日志将被保留。
UninstallAppFullTitle=卸载 %1
UninstallStatusLabel=正在卸载 %1，请稍候。
UninstalledAll=%1 已卸载。本机资料库、浏览器配置及运行日志已保留。
ExitSetupMessage=安装尚未完成。是否退出安装？
InformationTitle=提示
ErrorTitle=错误
ConfirmTitle=确认

[Tasks]
Name: "autostart"; Description: "登录 Windows 后自动打开连接器窗口"; GroupDescription: "启动设置"
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "快捷方式"

[InstallDelete]
Type: files; Name: "{userstartup}\南网业绩助手连接器.lnk"

[Files]
Source: "{#PayloadDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\南网连接器"; Filename: "{app}\desktop\NanwangConnector.exe"; WorkingDir: "{app}"; Comment: "打开连接器控制窗口，点击按钮进入官网"
Name: "{group}\打开南网业绩助手网页"; Filename: "https://wyf-cloud.github.io/nanwang-performance-assistant/"
Name: "{group}\连接器使用说明"; Filename: "{app}\安装说明.txt"
Name: "{group}\卸载连接器"; Filename: "{uninstallexe}"
Name: "{userdesktop}\南网连接器"; Filename: "{app}\desktop\NanwangConnector.exe"; WorkingDir: "{app}"; Tasks: desktopicon
Name: "{userstartup}\南网业绩助手连接器"; Filename: "{app}\desktop\NanwangConnector.exe"; WorkingDir: "{app}"; Tasks: autostart

[Registry]
Root: HKCU; Subkey: "Software\Classes\nanwang-connector"; ValueType: string; ValueName: ""; ValueData: "URL:南网连接器登录验证"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\nanwang-connector"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCU; Subkey: "Software\Classes\nanwang-connector\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\desktop\NanwangConnector.exe,0"
Root: HKCU; Subkey: "Software\Classes\nanwang-connector\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\desktop\NanwangConnector.exe"" ""%1"""

[Run]
Filename: "{app}\desktop\NanwangConnector.exe"; WorkingDir: "{app}"; Description: "打开南网连接器窗口"; Flags: nowait postinstall skipifsilent
Filename: "https://wyf-cloud.github.io/nanwang-performance-assistant/"; Description: "打开南网业绩助手网页"; Flags: shellexec nowait postinstall skipifsilent unchecked
