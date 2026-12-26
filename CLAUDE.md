# Workamigo kit: instructions for Claude

When the user asks to set up Workamigo (in any words), publish the page for them. That's all. The page's own setup screens then check Claude Code and the connectors, ask their questions in one form, and create the routines. Don't create routines, folders or config files from the chat, and don't run shell commands.

Keep messages short and plain. They may not be technical.

1. **Get the file.** Use `workamigo.html` if they attached it or it's in the current folder. Otherwise ask them to download `workamigo.html` from the kit's GitHub page and drag it into this chat. Don't clone the repo.
2. **Check for an existing feed.** List their artifacts. If one titled "Workamigo" exists, ask whether to update it with this file or keep it as it is. Don't publish a second one.
3. **Publish.** Read `workamigo.html` in full, then publish it unchanged as a private artifact titled "Workamigo", with `icon: "chart"`, pinned, with these capabilities:

   ```json
   {"mcp": {"servers": [
      {"server": "Google Drive", "tools": ["search_files", "read_file_content", "create_file", "trash_file"]},
      {"server": "Gmail", "tools": ["list_labels"]},
      {"server": "Google Calendar", "tools": ["list_calendars"]}]},
    "desktop": {}}
   ```

   Gmail and Google Calendar are only checked by the setup screens when a routine needs them; a missing connector there doesn't stop the page.
4. **Finish** with the link and one line: "Open it, click Install as app, then follow the numbered steps in the app."

## Changing the page (for changes to this kit)

`workamigo.html` is built. Edit the files in `src/`, never `workamigo.html` directly, then:

1. Run `node build.mjs` (it writes `workamigo.html`; `node build.mjs --check` only compares and exits 1 if they differ).
2. Run the full test suite: `node tests/all.mjs`. It needs `npm ci --prefix app` once, Google Chrome (`tests/browser-check.mjs` uses the whole page in it, with stand-ins for Claude and the connectors), Python 3 and Claude Code. Never push or merge unless all of it passes, and merge only when the pull request's checks are green too. A change to how the page talks to Claude also gets one try on a real, switched-off routine.
3. Commit `src/`, `workamigo.html` and `app/page/` together. People download `workamigo.html` alone, so it stays in the repository root, whole and self-contained.

`src/index.html` is the page with one `<!-- include ... -->` line for each piece; `build.mjs` swaps each line for that file in `src/`. A new file in `src/js/` must be added there too (the build refuses an unused one). The script files share one scope (no import or export) and are joined in the order of their numbers, so each one may use what the earlier ones declare. Cut only between top-level statements: every file has to parse on its own. The checks in `tests/` cut their code out of the built page with `tests/piece.mjs`.

CSS, in `src/css/`: `01-base` (layout, lists, routine screens, motion), `02-screens` (setup screens, the window, the Resume tab), `03-jobs` (job rows and the picked job, updates, Apply, Applications), `04-setup` (the first screen, small windows).

JavaScript, in `src/js/`:

- `01-prompts.js`: the setup choices and the routines' prompt templates (copies of `starter-routines.md` and `feed-block.txt`).
- `02-basics.js`: icons, small helpers, time and schedule helpers, parsing of results, and the page's state.
- `03-access-chat.js`: talking to a run, desktop access to this computer, the chat with a run, the Claude check.
- `04-job-links.js`: checking that job links are still open, and letting Claude's cloud open job sites: no search starts before that is settled.
- `05-shortlist-steps.js`: the job shortlist's older steps (`SHORTLIST_OLD_STEPS` to `SHORTLIST_V9_STEPS`); upgrades of older routines need them.
- `06-upgrade-chrome.js`: upgrading older shortlists, then Chrome, the CV and making the resume PDF.
- `07-resume.js`: the Resume tab and file pickers.
- `08-runs.js`: finding and starting Claude, running a routine, sending to a run, matching runs to results.
- `09-job-picks.js`: a shortlist's jobs, ticking, removing, the plan sent to Claude.
- `10-answers-briefs.js`: saved answers, and the briefs Claude gets for preparing, filling and signing in.
- `11-claims-status.js`: one job on one computer, fill state, the open list, the status line, tidying old routines.
- `12-fill-apply.js`: Apply: filling forms, continuing after answers, marking applied.
- `13-ui-shell.js`: updates and chat drawing, redraw helpers, theme, dragging the menu's tabs, screens.
- `14-app-log.js`: the application log, outreach, and the copy of the log on other computers.
- `15-welcome-render.js`: welcome, streak, waiting list, logos, the main `render()`, the setup checklist.
- `16-wizard-logic.js`: the setup screens' logic: checks, folder, CV, creating the routines, the form fills itself.
- `17-wizard-screens.js`: drawing the setup screens and their buttons.
- `18-job-view.js`: job rows and the job pane, posting facts and translation, the list's menu, the box under the shortlist.
- `19-results-actions.js`: a routine's result, the manage panel, button actions, saving and removing routines.
- `20-load-boot.js`: connector errors, loading from Drive, start-up, the desktop app's icon and window.

## The downloadable app (for changes to this kit)

`app/` is Workamigo, the same page in a window of its own (Electron), for Mac and Windows. People download it from workamigo.github.io (`site/`); `release.yml` makes the files as a draft release, started by hand from `main`. The design is in `docs/superpowers/specs/2026-12-23-downloadable-app-design.md`, the parts and their interface in `docs/superpowers/plans/2026-12-24-stage-2-the-app.md`.

- `node build.mjs` also writes `app/page/` from the same `src/`. Commit it too. Never edit it.
- `const HOST = window.wlHost || null` in `01-prompts.js` is only there in the app. Without it the page must behave exactly as before. `APP_NAME` is the name people read. The app had another name once: `OLD_NAME` (in `01-prompts.js`, `app/lib/common.mjs` and the scanner) is the only place that may hold it, and it is used only to find folders and routines made back then. Never write it anywhere else: `tests/name-check.mjs` looks.
- The page shows text written by strangers, so `app/lib/rules.mjs` decides what the page may start, open, read or write: lists of what is allowed. When the page needs something new, add exactly that, with a test that the next thing over is refused.
- `app/lib/reach.mjs` holds the only script Claude may run in a job site's page: it puts an ordinary upload box next to one hidden in a shadow root (SmartRecruiters), where `file_upload` can't see it. Claude doesn't choose the text: a hook swaps it in, in a short run of its own (`--reach-upload <tab>` in `rules.mjs`). Keep `browser_batch` refused in that run, since a script inside a batch goes past the hook, and keep `javascript_tool` in `CHROME_NEVER` for every other run. When it doesn't work, the job waits for the person (`wait: "file"`), who drags the file out of the app.
- To try it: `npm ci --prefix app`, then `npm start --prefix app`. It uses your real Claude and Drive. `node app/test/app-test.mjs` uses stand-ins.
- The installers: `npm run dist --prefix app` makes this computer's, from the list of files in `app/builder.config.mjs`. Never open the packaged app on your own computer to test it: it takes no test settings, so it uses your real account. GitHub installs and tries it on empty computers (`app/test/installer-test.mjs`).

## The job scanner (for changes to this kit)

`scanner/find_jobs.py` is what the job shortlist routine runs first: step 3 of its instructions downloads the file from this repository's `main` branch on every run, so a push here changes what everyone's routine runs. When you change it:

- Keep it one file, standard library only, working on macOS, Windows and Linux (Python 3.8 or newer).
- No personal settings in the file. Everything about a person comes from their settings file (`scanner-settings.json` or `--settings`), in their own words.
- Someone who needs no sponsorship must never have a job dropped for "no sponsorship". Someone who never said keeps those jobs, marked to double-check.
- Keep it polite: a plain User-Agent that says it's a script, back off when a site answers 403 or 429, public pages only, never sign in, never try to get past a bot check. Workday refuses scripts at random: those jobs are listed as not checked, for a person to open.
- It reads a site's robots.txt before it opens postings there (`visit`, `robots_ok`; RFC 9309) and leaves what that closes for the person to open. Use `visit`, not `fetch`, for any address on a job site. `ROBOTS_EXEMPT` holds only documented public APIs and the lists' host.
- Searches over many employers at once (`SEARCHES`: Workable, Amazon, TikTok) have a cap on requests, a pause between pages, and stop at the first refusal. Only short role words from the person's settings are ever sent to one.
- `ALLOWABLE` holds the only hosts the "SITES TO ALLOW" line may name. The page holds the same lists (`SITES_BY`, `SITES_ONE`, `SITES_NEVER` in `04-job-links.js`) and checks again: change both together. Results hold text written by strangers, so a host outside them is never suggested.
- It only finds jobs. It never fills in or submits an application.
- Internships only (co-ops and student placements count). Full-time search is a separate piece of work, not a setting here.
- Any field. What a person is looking for comes from their settings: the roles they typed, `role_include`, `role_exclude`, `role_focus` and `companies`. Never put one person's field in the file. The ready-made kinds of work (`FAM`) only add title words for common fields; a field with no entry there still works through the typed words.
- Lists are per kind of work and place (`sources_for`). Name the authors of a CC BY list in the scanner's opening comment and in the README. Add a list only after fetching it and reading its rows: it must exist, parse, and link straight to employers' job pages (not to a site that copies job ads). From a small or new list, use only links to known job-board sites (`SMALL_LISTS`), and say how many other links were left out.
- When little fits, say so with the numbers (`coverage_lines`, the "THIN COVERAGE" line). Never print a short or empty batch without the reason, and never fill it with other kinds of jobs.
- Run `node tests/all.mjs` before every push (`python3 tests/test_scanner.py` is the scanner's part of it). The routine's steps live in `starter-routines.md` and in `STARTER_PROMPTS` in the page; the test fails if the two differ.
