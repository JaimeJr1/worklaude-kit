; Is the app still open? The builder's own check starts PowerShell again and again: on some ARM computers that took over four
; minutes. This is its other way, for computers without PowerShell: it asks tasklist, by the program's name and this person's.
!include "getProcessInfo.nsh"
Var pid
Var IsPowerShellAvailable
!macro customCheckAppRunning
  StrCpy $IsPowerShellAvailable 1
  !insertmacro _CHECK_APP_RUNNING
!macroend

; Said once when somebody removes the app (not when an update replaces it).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$APPDATA\io.github.workamigo\drive-files" ; the copy of the last results, which can hold personal answers
    MessageBox MB_OK|MB_ICONINFORMATION "Your daily searches run in the cloud. If you didn't switch them off in Workamigo's Settings first, they go on using your Claude plan. You can also stop them on claude.ai, under Routines.$\r$\n$\r$\nYour CV and results stay in your Google Drive and in the .worklaude folder on this computer." /SD IDOK
  ${endIf}
!macroend
