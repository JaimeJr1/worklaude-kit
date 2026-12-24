; Is the app still open? The builder's own check starts PowerShell again and again: on some ARM computers that took over four
; minutes. This is its other way, for computers without PowerShell: it asks tasklist, by the program's name and this person's.
; Every program it starts is named with its full path in the Windows folder. A bare name is looked up in the folder the setup
; program was opened from first (Downloads), where something else could be waiting under that name.
; /S and the extra pair of quotes around the whole line belong together: without them cmd takes the first and the last quote away
; when a line starts with a quoted path, and the look-up never runs.
!include "getProcessInfo.nsh"
Var pid
Var IsPowerShellAvailable

!macro wlFindProcess _FILE _RETURN
  !ifdef INSTALL_MODE_PER_ALL_USERS
    nsExec::Exec `"$SYSDIR\cmd.exe" /D /S /C ""$SYSDIR\tasklist.exe" /FI "IMAGENAME eq ${_FILE}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${_FILE}\"""`
  !else
    nsExec::Exec `"$SYSDIR\cmd.exe" /D /S /C ""$SYSDIR\tasklist.exe" /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${_FILE}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${_FILE}\"""`
  !endif
  Pop ${_RETURN}
!macroend

!macro wlKillProcess _FILE _FORCE
  Push $0
  ${if} ${_FORCE} == 1
    StrCpy $0 "/F"
  ${else}
    StrCpy $0 ""
  ${endif}
  !ifdef INSTALL_MODE_PER_ALL_USERS
    nsExec::Exec `"$SYSDIR\taskkill.exe" $0 /IM "${_FILE}" /FI "PID ne $pid"`
  !else
    nsExec::Exec `"$SYSDIR\cmd.exe" /D /S /C ""$SYSDIR\taskkill.exe" $0 /IM "${_FILE}" /FI "PID ne $pid" /FI "USERNAME eq %USERNAME%""`
  !endif
  Pop $0
!macroend

; The builder's check with those two steps swapped for the ones above.
!macro customCheckAppRunning
  SetOutPath $SYSDIR ; before any look-up: the working folder is the Windows folder, never the folder the setup was opened from
  StrCpy $IsPowerShellAvailable 1
  ${GetProcessInfo} 0 $pid $1 $2 $3 $4
  ${if} $3 != "${APP_EXECUTABLE_FILENAME}"
    ${if} ${isUpdated}
      Sleep 300 ; let the app exit by itself
    ${endIf}

    !insertmacro wlFindProcess "${APP_EXECUTABLE_FILENAME}" $R0
    ${if} $R0 == 0
      ${if} ${isUpdated}
        Sleep 1000
        Goto doStopProcess
      ${endIf}
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK doStopProcess
      Quit

      doStopProcess:

      DetailPrint "$(appClosing)"

      !insertmacro wlKillProcess "${APP_EXECUTABLE_FILENAME}" 0
      Sleep 300 ; so that files are not "in use"

      StrCpy $R1 0 ; retry counter

      loop:
        IntOp $R1 $R1 + 1

        !insertmacro wlFindProcess "${APP_EXECUTABLE_FILENAME}" $R0
        ${if} $R0 == 0
          Sleep 1000 ; a chance to exit by itself
          !insertmacro wlKillProcess "${APP_EXECUTABLE_FILENAME}" 1
          !insertmacro wlFindProcess "${APP_EXECUTABLE_FILENAME}" $R0
          ${if} $R0 == 0
            DetailPrint `Waiting for "${PRODUCT_NAME}" to close.`
            Sleep 2000
          ${else}
            Goto not_running
          ${endIf}
        ${else}
          Goto not_running
        ${endIf}

        ; likely running with more rights than this setup: ask the person to close it
        ${if} $R1 > 1
          MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY loop
          Quit
        ${else}
          Goto loop
        ${endIf}
      not_running:
    ${endIf}
  ${endIf}
!macroend

; Said once when somebody removes the app (not when an update replaces it: an update deletes nothing).
; Removing it takes everything Workamigo saved about the person: the page's saved answers and chats, its settings and the
; copy of the last results (the app's data folder), and the folder the updater downloads into.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} $installMode == "all"
      SetShellVarContext current ; the app's data is always the person's own
    ${endIf}
    RMDir /r "$APPDATA\io.github.workamigo"
    RMDir /r "$LOCALAPPDATA\workamigo-updater"
    MessageBox MB_OK|MB_ICONINFORMATION "Everything Workamigo saved on this computer is now removed: your saved answers, your settings and the copy of your last results.$\r$\n$\r$\nThese stay, because they are yours: the Workamigo folder in your Google Drive, and the .worklaude folder on this computer with your CV and your applications. Delete them yourself if you want them gone.$\r$\n$\r$\nYour daily searches run in the cloud, in your Claude account. If you didn't switch them off in Workamigo's Settings first, they go on using your Claude plan. You can stop them on claude.ai, under Routines." /SD IDOK
  ${endIf}
!macroend
