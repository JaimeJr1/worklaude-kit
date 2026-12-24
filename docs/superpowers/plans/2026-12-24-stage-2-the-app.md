# Stage 2: the app with today's screens

**Goal:** double-click Workamigo on a Mac or Windows and today's page opens with all its features. For the owner's own use. No setup screens (stage 3), no installer or updates (stage 4).

**Spec:** `docs/superpowers/specs/2026-12-23-downloadable-app-design.md`, sections 4, 5, 7, 8. What stage 1 found: `docs/superpowers/specs/2026-12-23-stage-1-results.md`.

**Stack:** Electron 45.8.2, Node built-ins only, ES modules in the main process. No other runtime packages.

## Rules for everybody

- Edit only the files listed as yours. Need a change in someone else's file or in this interface: message its owner, and the lead (`main`).
- Only the lead uses git (add, commit, push, stash, checkout). You may read `git diff` and `git log`.
- Tests use stand-ins only. Never start the real Claude Code, never touch the real Drive, `~/.worklaude`, routines or Chrome. Home and temp folders are passed in, so tests use fresh temporary ones and delete them.
- `worklaude.html` is built: change `src/`, then `node build.mjs`. `starter-routines.md`, `feed-block.txt` and `src/js/01-prompts.js` must stay identical in the parts they share.
- Worklaude for today's users must behave exactly as before. Everything new in `src/` runs only when `window.wlHost` exists.
- Never print or store a login, login code or token. No names, e-mails or file contents in logs.
- Match the repository's style: compact code, short comments that say why, plain words in anything a person reads. No Claude attribution anywhere.
- Test first, watch it fail, then make it pass. Must work on Windows too (paths, `\r\n`, killing a process tree).

## Who owns what

| Owner | Files |
|---|---|
| lead | `app/main.mjs`, `app/preload.cjs`, `app/bridge.js`, `app/package.json`, `app/lib/common.mjs`, `app/test/app-test.mjs`, `tests/all.mjs`, docs, `.github/` |
| drive | `app/lib/drive.mjs`, `app/lib/drive-cache.mjs`, `app/test/drive-test.mjs`, `app/test/fake-claude.mjs` |
| computer | `app/lib/computer.mjs`, `app/lib/rules.mjs`, `app/lib/settings.mjs`, `app/test/computer-test.mjs` |
| page | `src/**`, `build.mjs`, `worklaude.html`, `app/page/**` (built), `app/test/page-test.mjs`, existing `tests/*-check.mjs` where a changed line needs it |

## Interface

Errors are `WlError(code, message)` from `app/lib/common.mjs`. The lead carries `{code, message}` over to the page.

### drive.mjs

```js
createDrive({claude, cacheDir, env, tmp, now = Date.now, visible = () => true, log = () => {}}) -> {
  callTool(server, tool, input, opts) -> Promise<{payload, cache: {storedAt}}>
  watch(server, tool, input, opts, cb) -> stop()     // cb({type:"data", result}) or cb({type:"error", error:{code, message}})
  listTools() -> what src/js/16-wizard-logic.js expects from mcp.listTools()
  wake()                                             // the window became visible: refetch watches that are due
  close()                                            // stop everything, kill what is running
}
```
`claude` is `() => {cmd, pre} | null`. `server` is the name the page passes today.

- Only these tools: Drive `search_files`, `read_file_content`, `create_file`, `trash_file`; Gmail `list_labels`; Calendar `list_calendars`. Anything else: `not_allowed`.
- Calls within 50 ms share one start of Claude Code, at most 30 calls each. Saves over 1 MB, or with `${` in the title, go the swap way, alone. Other inputs containing `${`: `bad_input`.
- Every start uses `MCP_CONNECTION_NONBLOCKING=0`, `MCP_CONNECT_TIMEOUT_MS=20000`, and repeats only calls answered "not connected" (as in `proof/drive.mjs`).
- Text and files are always sent as `base64Content`. JSON is turned into plain ASCII first (`\uXXXX`).
- Each answer is checked against its call (read: the file id; save: the title). Answers that can't be tied together: `upstream_error`, never handed to the wrong caller.
- A save counts only with an id back. After an unclear answer it searches for that title in that folder first and returns the file it finds; Claude Code may also run a hook twice, so if two are found the newer one is binned.
- `opts.cache`: `false` = always ask. `{staleTime, gcTime, refresh}` = as the page uses them today, kept on disk in `cacheDir` (files `0600`, folder `0700`, written to a temporary name and renamed; a broken file counts as empty). If asking fails with `server_unavailable` and a copy exists, `callTool` without `refresh` returns the copy.
- `watch`: gives the kept copy at once if there is one, then asks, then again every `refetchInterval` while `visible()`.
- A save or bin makes kept `search_files` answers stale.
- Codes: `server_not_connected`, `needs_reauth`, `server_unavailable` (no internet, no answer in time), `rate_limited`, `blocked_by_policy`, `tool_error` (Drive said no), `upstream_error`, `no_claude`, `signed_out`.

`app/test/fake-claude.mjs` stands in for Claude Code in every test, the lead's too. State is a folder given by `WL_FAKE_DIR`: `drive.json` (files `{id,title,parentId,mimeType,createdTime,text,trashed}`), `routines.json` (`{triggers:[]}`), `calls.log` (one JSON line per start and per tool call), `mode.json` (optional failures: `{"notConnectedTimes":2}`, `{"down":true}`, `{"unclearSave":true}`, `{"slowMs":500}`, `{"signedOut":true}`). It understands: `-p` with `mcp_tool` hooks in `--settings` (prints the same stream of hook events as the real one and holds until killed), the swap way, `auth status`, `mcp serve` with `RemoteTrigger` (list, get, create, update, run, like the stand-in in `tests/browser-check.mjs`), `-p --cloud`, and any other `-p` (answers a small JSON result; `--chrome` takes `slowMs`).

### computer.mjs

```js
createComputer({home, tmp, claude, env, settings, openExternal, openPath, fetch, log}) -> {
  fs: {exists, readFile(path, "utf8"|"base64"), writeFile(path, string|Uint8Array, enc), rm(path, {recursive, force}), mkdir(path, {recursive}), readdir -> [{name, isDirectory}], copyFile}
  spawn(name, args, {cwd}, {onOut(text), onErr(text), onExit(code, signal), onError(message)}) -> {pid, write(text) -> Promise, end() -> Promise, kill() -> Promise}
  host: {has(name) -> bool, hasClaudeExt() -> bool, openInChrome(url), openFile(path), openLink(url), logo(domain) -> base64 | "", quote() -> [{q, a}] | []}
  busy() -> number of running starts with --chrome
  stopAll() -> Promise         // whole process trees, Windows too
}
createSettings({file, pick}) -> {get() -> {applicationsCsv, notesFile, openChromeOnPicks}, choose("log"|"notes") -> path | "", clear("log"|"notes"), setOpenChrome(bool)}
```
- `spawn` names: `claude`, `chrome`, `curl`. The app finds the program; a path is refused.
- `rules.mjs` decides, as pure functions: `claudeArgs(args)`, `mcpLine(line)`, `chromeArgs(args, home)`, `curlArgs(args)`, `filePath(path, how, {home, tmp, settings})`, `link(url)`. Each returns the checked value or throws `WlError("not_allowed", ...)`.
- `claudeArgs`: a list of what is allowed, built from what the page starts today (`runClaude(` and `spawn(` in `src/js`). Everything else is refused: `--dangerously-skip-permissions`, any `--permission-mode` but `dontAsk`, `--settings`, `--mcp-config`, `--add-dir`, `--plugin-dir`, `--system-prompt*`, tools such as `Bash`, `Edit` outside `./`, `Read` outside `./`, a flag where the text belongs, text without `--` before it.
- `claude mcp serve` offers **every** Claude Code tool to whoever writes to it, Bash included. So each line the page writes is parsed, checked by `mcpLine` and written again from the parsed value: only `initialize`, `notifications/initialized`, and `tools/call` with the name `RemoteTrigger` and the actions list, get, create, update, run. Half lines are held until complete.
- Files: `.worklaude` in the home folder, `worklaude-*` in the temporary folder, and what the person picked (a log also allows its dated backup, `outreach.csv`, `outreach_messages.md`, `outreach_photos/`, `job_dislikes.md` next to it, see `src/js/14-app-log.js` and `09-job-picks.js`). Real paths are compared, so a link or `..` can't lead out. `cwd` follows the same rule. `~/` means home. The allowed folders themselves can't be removed.
- `openFile`: allowed places and only pdf, html, txt, csv, md, json, doc, docx, png, jpg. `openLink`: `https:` only, no user or password in it. `openInChrome`: the same, or empty.
- `logo` and `quote` use `fetch` to exactly the two addresses the page uses today, 10 s and 1 MB at most.
- `curlArgs`: only the exact shape in `src/js/04-job-links.js`, with an `https:` address that isn't this computer or a home network.

### The page

`app/bridge.js` (lead) runs before the page and sets `window.claude.use(name)` with today's shapes and `window.wlHost`:

```js
window.wlHost = {name: "Workamigo", platform, settings: {applicationsCsv, notesFile, openChromeOnPicks},   // there at once, no waiting
  has, hasClaudeExt, openInChrome, openFile, openLink, logo, quote, chooseFile(kind), clearFile(kind), setOpenChrome(on)}
```
`desk.host === window.wlHost`. `desk.childProcess.exec` and `desk.install` don't exist in the app. `desk.childProcess.spawn(name, args, opts)` takes the three names. After `chooseFile`, `clearFile` or `setOpenChrome` the app reloads the page.

- `build.mjs` also writes `app/page/index.html`, `app/page/page.js`, `app/page/font/*`: no inline script, no `on...=` in the HTML, no Google font, `bridge.js` (copied from `app/bridge.js` if it is there) loaded before `page.js`. `--check` checks these too.
- Every use of `exec`, `install`, `curl` for logos and quotes, Chrome and Claude paths goes through `wlHost` when it exists.
- Links to `claude://` open the same page on claude.ai through `openLink`.
- In the app: no full access notes, no Install as app, no update note, no "open claude.ai to see this".
- Name: one setting (`APP_NAME`), `Worklaude` in today's page and `wlHost.name` in the app. The Drive folder stays "Worklaude", and so does text that recognizes older routines and everything sent to routines.
- Settings in the app: "Your application log" and "Notes about you" with Choose file and Use the normal one, and a switch for `openChromeOnPicks`.
- Opening: with a remembered folder id the kept list shows at once, then what is new. No internet: "Offline. Showing what was here at 9:40".

### Window (lead)

- Own scheme `wl-app://page/`, `contextIsolation`, `sandbox`, content policy with only the page's own script, no navigation, no new windows, no permission requests except the clipboard. IPC only from that page's main frame.
- Closing during a form: "Keep going" hides the window and closes the app when Claude is done; "Stop and close" ends Claude. Same on Mac and Windows.
- One copy of the app at a time.

## Order

1. lead writes this. 2. drive, computer and page at the same time; lead builds the window. 3. Lead joins them: the real app with the stand-ins on Mac, then Windows. 4. Lead with the real Claude Code in a test folder. 5. Fresh review, fixes. 6. All tests, upload to `app-design`. 7. Ten minutes with the owner: real account, one form filled in and not submitted.

## Most likely to go wrong

- A job ad's text ends up as a command, a file path or a link that opens something.
- Two answers get swapped, and one file's text is stored under another.
- A save happens twice, or is reported as done when it isn't.
- The app is opened without internet, or while signed out, and shows an empty feed as if everything were gone.
- Something in today's Worklaude changes for people who never use the app.

## Security review, 2026-12-24

A separate reviewer that built none of it tried to break in. Text from strangers can't run scripts in the page, and the file and command rules held. Found, and what was done:

1. Chrome printed a resume as an ordinary web page: a script in it ran and a frame could pull in a private file. Now only a harmless copy is printed (`printSafe`, in the page and again in `app/lib`), checked with the real Chrome in `tests/print-check.mjs`.
2. `openFile` opened HTML in the browser. Only pdf, docx, txt and md now.
3. The body of a routine was passed on unchecked. Now fixed keys, and a new one starts switched off with setup's own tools. What its instructions say can't be checked: someone may have written their own.
4. The usual folder skipped the check for `.claude` and the like. It is checked now.

Left as it is: while filling in a form, Claude reads the whole `.worklaude` folder and uses Chrome. A job ad could try to talk it into misusing that. The person's own Claude settings for sites in Chrome and the instruction never to submit are what limits it.

Then a scan of the branch's changes with Anthropic's Claude Security plugin (89 files, 15 researchers, a panel that tries to refute each finding). It confirmed two:

5. After making the "Worklaude" folder, the app looked for doubles by name only. A folder with that name shared by somebody else, made just before, would have been used, and the person's own binned. Now only the person's own files and folders count (`oldest` in `app/lib/drive.mjs`).
6. The check that a job is still open followed redirects anywhere on https, also into the person's own network. Now each stop is checked like the first address, and a name that leads to a private address is refused (`runCurl` in `app/lib/computer.mjs`).
