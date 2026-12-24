# Stage 1, Prove the rest: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Find out, with real tests, whether the downloadable app can save to Drive exactly, sign in, fill in a form and run on Windows, before anything is built to last.

**Architecture:** Small Node scripts in `proof/` start the user's own Claude Code and compare what comes back. One throwaway Electron window proves that filling in a form works when an app starts it. The product of this stage is `docs/superpowers/specs/2026-12-23-stage-1-results.md`, not code: `proof/` is never merged into `main`.

**Tech Stack:** Node 22 (no packages except `electron` and `electron-builder` in `proof/window/`), Claude Code 2.1.352 or newer, GitHub Actions for Windows.

**Spec:** `docs/superpowers/specs/2026-12-23-downloadable-app-design.md`

## In plain words

| Test | What it touches | What the owner does |
|---|---|---|
| 1. Read safely | Reads Drive, changes nothing | Nothing |
| 2. Save exactly | Makes a folder "Workamigo test (delete me)" in Drive with 6 test files, then moves it to the trash | Nothing |
| 3. Sign in | A second, separate Claude Code sign-in on this Mac, signed out again after | Approves once in the browser |
| 4. Fill in a form | A practice form on this Mac. No company gets anything | Adds Claude's Chrome extension, if it isn't there |
| 5. Windows | A GitHub computer, then the owner's PC if there is one | OKs the push; later runs one file on the PC |
| 6. Ask Anthropic | Nothing | Reads the letter and sends it |

Tests 1 to 4 need nothing pushed. Test 5 pushes the branch `app-design` to the public repository, so it waits for its own yes.

## Global Constraints

- File contents never pass through the AI.
- Never read, print or store Claude's login, a login code or a token.
- Never write to, change or bin anything in the owner's real "Workamigo" folder, and never touch their routines.
- Test files go only in "Workamigo test (delete me)", which is binned even when a test fails.
- Never submit a form anywhere.
- No file contents, file ids, names or e-mail addresses in output, commits or the results file. Print counts, sizes, times and pass or fail.
- `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `CLAUDE_CODE_OAUTH_TOKEN` are removed from the environment of every Claude Code start.
- Commits carry no Claude attribution.

## Known before starting (2026-12-23, Mac)

- `mcp_tool` hooks on `UserPromptSubmit` call Drive without the AI. A second hook that just waits (`sleep`) holds the run; killing it once every answer is in means the AI never starts (4 of 4 runs, about 2.6 s for 10 reads).
- Events carry a `hook_id` but not which call it was. The user's own hooks show up among them. In 4 of 4 runs our calls **started** in the order listed, after all other hooks, and **answered** in any order. That order isn't documented.
- Connectors only load with default setting sources: with `--setting-sources ""` or `project` there were none.

## Review Focus

1. A saved text that contains `${prompt}` or `${cwd}`: it must arrive as typed, not replaced by Claude Code. (Task 2)
2. Two answers swapped between files read together: must be noticed, never shown. (Task 1)
3. The computer sleeps or the app closes in the middle of a save: one file or none, never two. (Task 2)
4. Somebody who has their own Claude Code hooks: their output is never taken for a Drive answer. (Task 1)
5. A CV over 700 KB, today's limit: it arrives whole, or the person is told. (Task 2)

---

### Task 1: Read from Drive without mixing anything up

**Files:** Create `proof/drive.mjs`, `proof/read-test.mjs`

**Interfaces:**
- Produces: `driveCalls(calls, {timeoutMs = 60000, env = process.env} = {}) => Promise<{answers, ms, aiStarted}>`, where `calls` is `{tool, input}[]` and `answers[i]` is `{ok: true, value: object}` or `{ok: false, error: string}` for `calls[i]`.
- Produces: `readFiles(ids) => Promise<Map<id, Buffer>>`, which throws `Error("mixed answers")` if an answer can't be tied to its file.

- [ ] **Step 1: Look at what `download_file_content` answers.** One call on one file in the feed folder. Print only the names of the fields. If they include the file's id or title, `readFiles` uses this tool and checks that field on every answer. If not, `readFiles` reads one file per start, at most 4 starts at once, and the results file says so.
- [ ] **Step 2: Write `read-test.mjs`** with these checks:

```js
const files = await newest(30);                       // from one search_files call
const one = new Map(); for (const f of files) one.set(f.id, (await readFiles([f.id])).get(f.id));
const all = await readFiles(files.map(f => f.id));
for (const f of files) assert.ok(all.get(f.id).equals(one.get(f.id)));
assert.equal(tieAnswers([{id: "a"}, {id: "b"}], ["b", "a"]).error, "mixed answers");   // pure function in drive.mjs
assert.equal(ourAnswers(eventsWithForeignHooks, 2).length, 2);                         // foreign output that is JSON is left out
assert.equal((await driveCalls([{tool: "search_files", input: {query: "not a query ("}}])).answers[0].ok, false);
assert.equal(lastRun.aiStarted, false);
```

- [ ] **Step 3: Run it.** `node proof/read-test.mjs`. Expected: FAIL, `drive.mjs` has no such exports.
- [ ] **Step 4: Implement `proof/drive.mjs`.** The settings go in a temporary file passed with `--settings`, never on the command line (Windows allows 32,767 characters). The waiting hook is `sleep 60` on a Mac and `powershell -NoProfile -Command Start-Sleep 60` on Windows. `aiStarted` is true if any `assistant` event arrived.
- [ ] **Step 5: Run it 5 times.** Expected each time: PASS, `aiStarted: false`. Write down the times.
- [ ] **Step 6: Commit.** `git commit -m "Proof: read Drive files without mixing answers up"`

### Task 2: Save to Drive exactly

**Files:** Create `proof/save-test.mjs`; modify `proof/drive.mjs`

**Interfaces:**
- Consumes: `driveCalls`, `readFiles` from Task 1.
- Produces: `saveFile({title, parentId, mime, data: Buffer, convert = false}) => Promise<{id}>`; `saveBySwap(...)`, same shape, through a marker and a `PreToolUse` hook.

- [ ] **Step 1: Write `save-test.mjs`.** It makes the test folder, and in `finally` bins it and checks that a search no longer lists it. The files:

```js
const cases = {
  "tricky.json":  JSON.stringify({a: 'quotes " and \\ and \n\r\n\t', b: "ñ é 漢字 🧑‍🚀 \u2028", c: "@@1 <<x>> {{y}}", d: "null"}),
  "dollar.txt":   "${prompt} ${cwd} ${session_id} $HOME `date` $(date) %PATH%",
  "long.json":    JSON.stringify({text: "0123456789abcdef".repeat(12800)}),   // 200 KB
  "edges.txt":    "\n  starts and ends with spaces  \n\n",
  "cv.pdf":       makePdf(300 * 1024),
  "big-cv.pdf":   makePdf(5 * 1024 * 1024),
};
for (const [title, data] of Object.entries(cases)) assert.ok((await readBack(title)).equals(Buffer.from(data)), title);
```

- [ ] **Step 2: Run it.** `node proof/save-test.mjs`. Expected: FAIL, no `saveFile`.
- [ ] **Step 3: Implement `saveFile`.** Text goes in `textContent`, everything else in `base64Content`, with `disableConversionToGoogleType: true` unless `convert`. It resolves only when the answer has an `id`.
- [ ] **Step 4: Run it.** Expected: PASS for all six. If `dollar.txt` fails, Claude Code fills in `${...}`: then saves use `saveBySwap`. If only `big-cv.pdf` fails, find the largest size that works to the nearest 500 KB and write it down.
- [ ] **Step 5: Run the same six through `saveBySwap`.** Expected: PASS. This is the way back in design 4.2. Write down its time.
- [ ] **Step 6: Convert a CV.** Save a one-page PDF and a Word file made in the test, with the sentence `Built a drone for a class, 2026`, and `convert: true`. Expected: `read_file_content` returns text with that sentence, for both.
- [ ] **Step 7: Cut a save short.** Start `saveFile` and kill it after 500, 1000, 1500, 2000 and 2500 ms, each with its own title. Then search for the title, and save only if it isn't there. Expected: exactly one file per title. Drive's search can lag, so if a second copy appears, record how long the search needs to show a new file.
- [ ] **Step 8: Commit.** `git commit -m "Proof: save files to Drive exactly"`

**Stop here if neither way saves exactly.** Tell the owner and go back to the design.

### Task 3: Finish a sign-in without Terminal

**Files:** Create `proof/sign-in-test.mjs`

**Interfaces:**
- Produces: `signIn({configDir, onUrl}) => Promise<{signedIn: boolean, plan: string, ms}>`, `driveConnected({configDir}) => Promise<boolean>` (from `claude mcp list`).

- [ ] **Step 1: Write the test.** It uses a new, empty `CLAUDE_CONFIG_DIR` in the temporary folder, runs `claude auth login --claudeai` with no terminal attached, and waits up to 5 minutes. It checks: the browser opened, `auth status` there says `loggedIn: true` with `authMethod: "claude.ai"`, `driveConnected` is true, and a `RemoteTrigger` `list` answers. The code box is never used.
- [ ] **Step 2: Note the owner's own sign-in.** Run `claude auth status` without `CLAUDE_CONFIG_DIR` and keep only `loggedIn` and `loginExpiresAt`.
- [ ] **Step 3: Run it with the owner there.** Expected: PASS after they approve in the browser.
- [ ] **Step 4: Close the browser page without approving,** in a second run with a 60-second limit. Expected: `signedIn: false`, no program left running.
- [ ] **Step 5: Clean up.** `claude auth logout` in the test folder, delete the folder, and compare with Step 2. Expected: the owner's own sign-in is unchanged.
- [ ] **Step 6: Commit.** `git commit -m "Proof: sign in without a terminal"`

### Task 4: Fill in a form from an app window

**Files:** Create `proof/window/main.js`, `proof/window/package.json`, `proof/form/index.html`, `proof/form/server.mjs`

**Interfaces:**
- Produces: a window with one button that starts `claude -p --chrome` with the same arguments as `claudeRun` in `src/js/10-answers-briefs.js:226`.

- [ ] **Step 1: Make the practice form.** Name, e-mail, a drop-down, a yes/no choice, a long answer, a file for the resume, and Submit. The server listens on `127.0.0.1`, writes every field change to `state.json`, and sets `submitted: true` if Submit is ever pressed.
- [ ] **Step 2: Check Claude's Chrome extension.** If it isn't there, the owner adds it and signs in (2 minutes).
- [ ] **Step 3: Press the button in the window,** with made-up answers for "Sam Lee" and a made-up one-page PDF. Expected in `state.json`: all fields right, the PDF attached, `submitted: false`, and the tab still open.
- [ ] **Step 4: Package it unsigned** (`electron-builder --mac dir`) and press the button again. Expected: the same. Write down every question the Mac asks, word for word: people will see those too.
- [ ] **Step 5: Close the window during a run.** Write down whether Claude Code keeps running, for the "Keep going, or Stop and close" choice.
- [ ] **Step 6: Commit.** `git commit -m "Proof: fill in a form from an app window"`

### Task 5: Windows

**Files:** Create `.github/workflows/proof-windows.yml` (on `workflow_dispatch` and pushes to `app-design` that change `proof/**`), `proof/windows/try-me.ps1`

- [ ] **Step 1: Ask the owner before pushing.**
- [ ] **Step 2: On GitHub's Windows computer,** from an Electron window's main process: install Claude Code with `irm https://claude.ai/install.ps1 | iex`, find `claude.exe` in `%USERPROFILE%\.local\bin`, start a sign-in and stop once it prints an address starting `https://claude.ai/oauth/`. Expected: all three, with no visible console window.
- [ ] **Step 3: Try the Store shape.** Build the same window as `appx` with electron-builder, sign it with a certificate made in the run, install it there and repeat Step 2 from inside it. Expected: `claude.exe` lands in the same folder and starts. Write down where it landed if not.
- [ ] **Step 4: Read Microsoft's current pages** on Store registration for one person: cost, countries, and rules about apps that download and start other programs. Quote them in the results.
- [ ] **Step 5: On the owner's PC, if they have one:** `try-me.ps1` runs Tasks 1 to 4 there. Without a PC this stays open, and stage 5 can't start on Windows until someone has done it.
- [ ] **Step 6: Commit.** `git commit -m "Proof: install and sign-in on Windows"`

### Task 6: The letter to Anthropic

**Files:** Create `proof/letter-to-anthropic.md`

- [ ] **Step 1: Find the right address** on Anthropic's own pages. The legal page says to contact sales about sign-in methods.
- [ ] **Step 2: Write it,** one page, in the owner's voice, with four yes-or-no questions: (1) May a free app that anyone can download start the user's own, unmodified Claude Code, which they signed in to through Anthropic's page? (2) May it run Anthropic's installer when the user presses a button? (3) Is it fine to call the user's Google Drive connection through `mcp_tool` hooks and stop before the model runs? (4) When `--bare` becomes the default for `-p`, how does such an app keep using the user's sign-in?
- [ ] **Step 3: Give it to the owner to send.** Never send it for them.

### Task 7: Results, and go or no-go

**Files:** Create `docs/superpowers/specs/2026-12-23-stage-1-results.md`; modify the design where a result changes it

- [ ] **Step 1: Write the results.** One row per **[to prove]** in the design: passed, failed or still open, with the number that shows it.
- [ ] **Step 2: Update the design.** Turn each **[to prove]** into **[tested]** or change what the design does.
- [ ] **Step 3: Check nothing is left behind.** No test folder outside Drive's trash, no temporary sign-in, no program running, the owner's own sign-in and routines unchanged.
- [ ] **Step 4: Commit and tell the owner:** go or no-go for stage 2, in five lines.

**Still open after this stage, on purpose:** the first routine on a Claude account that never had one, and connecting Drive on a new account. Both need a new person, and nobody else gets a copy before Anthropic says yes.
