; RoboChat NSIS 安装器钩子（由 tauri.conf.json bundle.windows.nsis.installerHooks 引用）
;
; 用途：在安装/卸载前后执行系统级前置处理，避免"装不上/装完打不开"的常见问题。
; 注意：currentUser 安装模式下这些命令以当前用户权限执行，不需要管理员。

; ---------------------------------------------------------------------------
; 安装前：结束正在运行的 RoboChat，避免文件占用导致升级失败
; ---------------------------------------------------------------------------
!macro NSIS_HOOK_PREINSTALL
  DetailPrint "正在检查并关闭已运行的 RoboChat ..."
  nsExec::Exec 'taskkill /f /im robochat-desktop.exe'
  Pop $0
  nsExec::Exec 'taskkill /f /im RoboChat.exe'
  Pop $0
  Sleep 600
!macroend

; ---------------------------------------------------------------------------
; 安装后：准备用户级目录（启动失败日志等），不涉及系统全局修改
; ---------------------------------------------------------------------------
!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "正在初始化用户数据目录 ..."
  ; 日志目录（%LOCALAPPDATA%\RoboChat）：由当前用户创建，保证普通权限可写
  CreateDirectory "$LOCALAPPDATA\RoboChat"
!macroend

; ---------------------------------------------------------------------------
; 卸载前：结束运行中的 RoboChat，避免卸载残留与文件占用
; ---------------------------------------------------------------------------
!macro NSIS_HOOK_PREUNINSTALL
  DetailPrint "正在关闭 RoboChat ..."
  nsExec::Exec 'taskkill /f /im robochat-desktop.exe'
  Pop $0
  nsExec::Exec 'taskkill /f /im RoboChat.exe'
  Pop $0
  Sleep 600
!macroend

; ---------------------------------------------------------------------------
; 卸载后：保留用户数据（聊天记录/配置），仅提示路径
;
; 说明：默认不删除 %LOCALAPPDATA%\RoboChat 与 WebView2 数据，避免误删用户数据；
;       需要彻底清理可手动删除，或使用安装包附带的重置参数。
; ---------------------------------------------------------------------------
!macro NSIS_HOOK_POSTUNINSTALL
  DetailPrint "RoboChat 已卸载（用户数据保留在 %LOCALAPPDATA%）"
!macroend
