# Stage 1 results: prove the rest

Tried on 23 and 24 December 2026: on the owner's Mac with Claude Code 2.1.352, and in Windows 11 for ARM in a virtual machine on that Mac with 2.1.357. The tests are in `proof/` and are thrown away after stage 1.

**Go for stage 2, on Mac and Windows.** An ordinary (x64) Windows PC still needs one run before launch.

| What had to be shown | Result | What shows it |
|---|---|---|
| Read Google Drive without the AI | Passed | 100 files listed in 3.4 s, 8 files read in 4 s |
| Save to Drive without the AI | Passed, with a limit | Up to 1 MB in about 3 s, identical when downloaded |
| Save large files | Passed another way | 5 MB in 10 s, identical. The AI passes a marker, never the content |
| Sign in without Terminal | Passed | 17 s, Drive connected at once, the owner's own sign-in unchanged |
| Nobody approves the sign-in | Passed | Ends at its 60 s limit, nothing left running. No page was shown in this run, so closing the browser tab by hand wasn't tried |
| Fill in a form from an app window | Passed | 30 s, every field right, PDF attached, not submitted |
| The same from a packaged app | Passed | 31 s, same result. The owner saw no questions from the Mac or Chrome |
| Close the app during a form | Works as feared | Claude Code went on and finished about 5 s later. The app has to stop it itself |
| Install Claude Code on Windows | Passed on GitHub's Windows computer | Installed, found and started from a window, up to the sign-in page, with no black window |
| Install and sign in on Windows, by a person | Passed | Installed in 20 s, signed in 49 s later without a terminal |
| A new sign-in can reach the routines | Passed | The list came back right after signing in |
| Read and save in Drive on Windows | Passed after a fix | 30 files in 2.3 s; saves up to 5 MB read back identical |
| Fill in the form on Windows | Passed | 25 s, and 27 s from a packaged app. Not submitted |
| Close the app during a form on Windows | Different from the Mac | Claude Code stops together with the app |
| An ordinary x64 Windows PC | Partly | GitHub's computer: install, up to the sign-in page. Drive and forms not tried there |
| `claude mcp login` for Google Drive | Open | Needs an account without Drive connected |
| First routine on an account that never had one | Open | Needs a new person |

## What changed in the design

- Saves are sent as base64, and files over 1 MB go the other way.
- JSON is saved in plain ASCII and read with `proof/parse.mjs`, because the reading tool changes some characters.
- The app doesn't pass `PSModulePath` on to the Windows installer. When it comes from PowerShell 7, the installer fails.
- "Stop and close" has to end Claude Code itself on a Mac. On Windows, "Keep going" needs Claude Code started so that it outlives the app.
- Every start that uses Drive sets `MCP_CONNECTION_NONBLOCKING=0`. Without it, 2.1.357 ran the Drive calls after 0.2 s, before Drive was connected, and all of them failed. With it, 17 of 17 worked, in about 2 s each. A call that still gets "not connected" is asked again.
- Since 2.1.354 Claude Code may repeat a hook's call when a connection drops, so a save could happen twice. The app should look for the title after a save that wasn't clean.

## Limits of these tests

- One Mac, one virtual Windows machine, one account and one short practice form. Real job forms are longer and differ from each other.
- In Windows, the Drive tests passed with a sign-in that was already there. Drive was connected for the new sign-in too, but reading and saving weren't repeated with it after the fix.
- Claude Code changes often: the Drive problem appeared between two versions five numbers apart. The app needs a check like this against each new version.
- The packaged test app was started on the Mac that built it. A downloaded app that isn't signed gets a warning from the Mac, and that wasn't tried.
