# Test the app's parts on Windows

This checks whether the downloadable app can work on a Windows computer: a normal PC, or Windows 11 in a virtual machine on a Mac. It isn't the app itself. It takes about 25 minutes, longer in a virtual machine.

## Before you start

1. Open Chrome and leave it open. If you don't have it, get it at google.com/chrome.
2. Add Claude's extension from claude.ai/chrome and sign in to it with your Claude account.

## Start it

1. Press the Windows key, type `powershell`, and open **Windows PowerShell**. Not "ISE", and not as administrator.
2. Paste this line and press Enter:

   ```
   irm https://raw.githubusercontent.com/Workamigo/workamigo.github.io/main/proof/windows/try-me.ps1 | iex
   ```

If the files are already on that computer, as a folder or a zip of the repository, use this instead, with the real place in the first part. For a folder:

```
$env:WL_TRY_ME_SOURCE = 'Z:\design'; Get-Content -Raw "$env:WL_TRY_ME_SOURCE\proof\windows\try-me.ps1" | iex
```

For a zip, copy `try-me.ps1` next to it:

```
$env:WL_TRY_ME_SOURCE = 'C:\test\kit.zip'; Get-Content -Raw 'C:\test\try-me.ps1' | iex
```

## What you do

1. Read what it says and press Enter.
2. After a few minutes a Claude page opens. Press **Authorize**. If it shows a code, ignore it.
3. Wait about 15 minutes. You can do something else.
4. It asks whether Claude's extension is ready. Press Enter, then leave the mouse and Chrome alone. A small window opens and Claude fills in a practice form three times. It never presses Submit.
5. A table comes up at the end. Take a photo of it, or copy it. It has no names, e-mails or codes in it.

If Windows or Chrome asks you something, write down the exact words. Other people will see the same question.

## What stays and what goes

- **Stays:** Claude Code, if it wasn't there before.
- **Goes:** the test's sign-in, its folder in your user folder, and its Drive folder (to the trash).
- **Doesn't change:** a Claude sign-in that was already there, your "Worklaude" folder in Drive, and your routines.

To stop early, press Ctrl+C and wait. If you closed the window by mistake, start it again: it first cleans up what the earlier run left. The practice forms' tabs stay open in Chrome, and you can close them.
