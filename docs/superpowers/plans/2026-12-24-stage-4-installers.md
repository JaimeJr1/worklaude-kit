# Stage 4: installers, updates and the download page

**Goal:** one file for a Mac and one for Windows that somebody downloads, opens and uses, that updates itself, and a page to get them from. Nothing public until the owner says so.

**Spec:** `docs/superpowers/specs/2026-12-23-downloadable-app-design.md`, 4.2 and 4.4 to 4.8. **Built with:** electron-builder 26.x (exact version pinned), electron-updater 6.x, Electron 45.8.2.

## Decided here

1. **Where the files live:** the releases of a repository in the `Workamigo` organization, not this one. The address is built into every copy, so it can't change later. The app, the installer's names and the page never mention this repository's owner.
2. **One Mac file** (`Workamigo.dmg`, for Apple and Intel chips) plus the `zip` that updates use. A browser can't tell the chips apart reliably. **One Windows file** (`Workamigo-Setup.exe`, x64 and ARM), installed for this person only, without administrator rights.
3. **Signing is a switch, not a rebuild.** Everything is built and tested without paying. With the keys in GitHub's secrets, the same build comes out signed and notarized. Without them:
   - Mac: first opening needs Settings, Privacy & Security, Open Anyway, and a password. No automatic updates: the app says that a new version is there and opens the download page. Someone with an unsigned copy installs the signed one by hand once.
   - Windows: the blue SmartScreen window. Updates work, checked by the fingerprint in the release (`verifyUpdateCodeSignature: false`), so whoever controls the GitHub account controls the updates: two-step login is required there.
   - Windows with Smart App Control on: an app that is unsigned and unknown can be refused, with no way round it for one app. New to the spec: 4.5 only knew the blue window.
4. **Drive folder:** new people get "Workamigo". The page looks for "Workamigo", then "Worklaude", then "Routine feed", in this order, and never makes a second one. The words that recognize older routines stay as they are.
5. **Locked app (fuses):** no running as plain Node, no `NODE_OPTIONS`, no `--inspect`, only its own packed file, checked for changes.

## Rules for everybody

- `T` (the test settings from the environment) stays empty in a packaged app. So a packaged app is tested as it is: on GitHub's empty Mac and Windows computers, never on the owner's own account folder.
- Never restart, update or quit while Claude fills in a form (`computer.busy()`).
- The page can't choose an address, a version or a file: the door gets `host.updateState()` and `host.updateNow()`, both without arguments. An update's notes are text from outside and are shown as plain text or not at all.
- No secrets in the repository or in a log. The build that has the signing keys never runs for a pull request.
- Test first; full suite before every upload; no real push to a public page or release.

## Parts, side by side

| Part | Who | Files | Done when |
|---|---|---|---|
| **A. Build** | lead | `app/package.json`, `app/builder.config.mjs`, `app/main.mjs`, `.github/workflows/release.yml` | both installers come out of GitHub; the fuses are read back from the built app; every file inside is on a list (no tests, no fake Claude) |
| **B. Updates** | teammate `updates` (Sonnet) | `app/lib/updates.mjs`, `app/test/update-test.mjs`, `src/js/23-app-update.js` (app only) | downloads quietly; "Restart to update"; waits for a running form; offline, damaged file, older version and full disk each leave the app working; unsigned Mac: "a new version is there" |
| **C. Page** | teammate `page` (Sonnet) | `site/**`, `tests/site-check.mjs` | picks the visitor's computer; phones get "open this on your computer"; what you need, what it can see, how to open it the first time (pictures), how to remove it (routines off first); works without scripts; no trackers |
| **D. Name and leftovers** | lead | folder name in `src/js/`, Settings: "Before you remove Workamigo", uninstaller | order of folders tested with all eight combinations; uninstalling leaves the person's CV and Drive alone and says so |

**Connections:** `updates.mjs` exports `createUpdates({feed, busy, canInstall, log})` → `{state(), check(), installNow(), stop()}`; `state()` is `{status: "none"|"downloading"|"ready"|"manual"|"failed", version}`. The page's download buttons point at `releases/latest/download/Workamigo.dmg` and `…/Workamigo-Setup.exe`: names never carry a version.

Then: join → two fresh agents attack it (updates and installer; page) → fix → full suite.

## Tried for real

1. GitHub's empty Mac and Windows (x64 and ARM): download mark on, install, open, first screen shows, close, install the next version over it, uninstall, nothing left running.
2. An update from 0.9.0 to 0.9.1 from a local server, on both systems, also while a form is being filled.
3. The Windows computer inside the owner's Mac, thrown away afterwards: the real installer, then the six screens with the **real** Claude Code install and the owner's real sign-in (one press of Authorize), up to the Drive screen. It stops there, so nothing is added to the account. This closes the gap left by stage 3.
4. The Mac installer opened once by the owner, with Open Anyway, to see what a stranger sees.

## Not in this stage

Paying for signing, making the repository or page public, merging into `main`, giving anybody a copy, Linux, the Microsoft Store, Spanish.

## Review focus

- A PC with Smart App Control on. - An update that arrives while the laptop sleeps or a form is being filled. - A person who has both "Worklaude" and "Workamigo" folders. - The app opened straight from the dmg without dragging it to Applications (updates can't work there: say it, offer to move). - Removing the app while the daily routine still runs in the cloud.
