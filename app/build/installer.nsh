; Said once when somebody removes the app (not when an update replaces it).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_OK|MB_ICONINFORMATION "Your daily searches run in the cloud. If you didn't switch them off in Workamigo's Settings first, they go on using your Claude plan. You can also stop them on claude.ai, under Routines.$\r$\n$\r$\nYour CV and results stay in your Google Drive and in the .worklaude folder on this computer." /SD IDOK
  ${endIf}
!macroend
