; 多智能体AI工作台 NSIS 自定义卸载（v0.6）
; 解决三处残留：
;  1) 安装目录空壳：卸载末尾先 SetOutPath $TEMP 脱离目录，再 RMDir /r $INSTDIR
;  2) electron-updater 更新缓存 %LOCALAPPDATA%\multi-agent-ai-workbench-updater（约 78MB installer.exe）
;  3) 用户数据 %APPDATA%\multi-agent-ai-workbench（登录分区/配置/密钥）：
;     卸载页给勾选，默认不勾、不删，避免重装丢登录态；用户勾了才删。

!include "nsDialogs.nsh"
!include "LogicLib.nsh"

Var WbDeleteAppData
Var WbDeleteCheckbox

!macro customUnInstallPage
  UninstPage custom un.wbUninstallOptionsPage un.wbUninstallOptionsLeave
!macroend

Function un.wbUninstallOptionsPage
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 36u "卸载将清理安装目录与更新缓存（约 78MB）。用户数据包含各账号登录态、配置与 API 密钥，默认保留，重装可直接恢复。"
  Pop $1
  ${NSD_CreateCheckbox} 0 44u 100% 14u "同时删除用户数据（登录态 / 配置 / 密钥，不可恢复）"
  Pop $WbDeleteCheckbox
  ${NSD_Uncheck} $WbDeleteCheckbox
  nsDialogs::Show
FunctionEnd

Function un.wbUninstallOptionsLeave
  ${NSD_GetState} $WbDeleteCheckbox $WbDeleteAppData
FunctionEnd

!macro customUnInstall
  ; 2) 更新缓存：NSIS 默认流程不碰它，显式删除
  RMDir /r "$LOCALAPPDATA\multi-agent-ai-workbench-updater"
  ; 3) 用户数据：仅当卸载页勾选时删除（默认保留）
  ${If} $WbDeleteAppData == ${BST_CHECKED}
    RMDir /r "$APPDATA\multi-agent-ai-workbench"
    RMDir /r "$APPDATA\多智能体AI工作台"
  ${EndIf}
  ; 1) 安装目录空壳：先脱离当前目录再递归删（普通 RMDir 会因 cwd 占用失败）
  SetOutPath "$TEMP"
  RMDir /r "$INSTDIR"
!macroend

; electron-builder 模板引用 customUnInstallCheck 语言串，缺失会 warning 6020 转 error 中止打包
!pragma warning disable 6020
LangString customUnInstallCheck 1033 "Uninstall options"
LangString customUnInstallCheckRunning 1033 "Uninstalling..."
LangString customUnInstallCheck 2052 "卸载选项"
LangString customUnInstallCheckRunning 2052 "正在卸载..."
