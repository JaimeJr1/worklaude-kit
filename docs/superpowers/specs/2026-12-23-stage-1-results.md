# Stage 1 results: prove the rest

Tried on 23 and 24 December 2026 with Claude Code 2.1.352, on the owner's Mac unless it says otherwise. The tests are in `proof/` and are thrown away after stage 1.

**So far: the Mac is a go. Windows is open until it has run on a real PC.**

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
| Sign-in, Drive, saving and forms on Windows | Open | Needs the owner's PC |
| A new sign-in can reach the routines | Open | Will be checked with the PC sign-in |
| `claude mcp login` for Google Drive | Open | Needs an account without Drive connected |
| First routine on an account that never had one | Open | Needs a new person |

## What changed in the design

- Saves are sent as base64, and files over 1 MB go the other way.
- JSON is saved in plain ASCII and read with `proof/parse.mjs`, because the reading tool changes some characters.
- The app doesn't pass `PSModulePath` on to the Windows installer. When it comes from PowerShell 7, the installer fails.
- "Stop and close" has to end Claude Code itself.

## Limits of these tests

- One Mac, one account and one short practice form. Real job forms are longer and differ from each other.
- The packaged test app was started on the Mac that built it. A downloaded app that isn't signed gets a warning from the Mac, and that wasn't tried.
