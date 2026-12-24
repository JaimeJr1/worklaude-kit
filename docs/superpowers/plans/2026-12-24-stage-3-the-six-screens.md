# Stage 3: the six setup screens

**Goal:** in the app, a person who has never used Claude Code goes from "Get started" to a running daily search in six screens.
**Spec:** `docs/superpowers/specs/2026-12-23-downloadable-app-design.md` (3, 4.1, 4.3, 5). **Look:** `docs/superpowers/specs/mockups/setup-screens.html` (approved by the owner: keep its words, pictures and motion).

## Rules for everybody

- Only in the app (`HOST` is set). Today's page (`worklaude.html`) must stay exactly as it is: files marked `app` in `src/index.html` go only into `app/page/`.
- Test first: see it fail, then make it pass. Tests must also hold on Windows (paths, `\r\n`, slower computers).
- Plain words for people who know nothing about computers: short sentences, no "CLI", "terminal", "token", "OAuth". The name on screen comes from `APP_NAME`.
- Text from a CV, a job ad, Claude or Drive goes through `esc()`. No inline handlers, no `<script>`, no address outside the app: the content policy forbids them.
- Compact code in the style of the file next to it. Comments only for what the code can't say. No new packages.
- Never read, print or keep Claude's stored login, a login code or a token. Nothing personal in code, tests, output or commits.
- No mention of AI or any tool as author in a commit. Commit to your own branch, never push.
- Don't run `tests/all.mjs`; run your own tests and `node build.mjs`. **Don't commit `worklaude.html` or `app/page/`** (restore them with `git checkout worklaude.html app/page` before committing): the lead builds them after joining.

## Who has which files (nobody else changes them)

| Part | Branch | Files |
|---|---|---|
| look | `s3-look` | new `src/js/21-six-look.js`, `src/css/05-six.css`, `tests/six-look-check.mjs` |
| door | `s3-door` | new `app/lib/setup.mjs`, `app/test/setup-test.mjs`; `app/main.mjs`, `app/bridge.js`, `app/lib/rules.mjs`, `app/lib/common.mjs`, `app/test/fake-claude.mjs` |
| apply | `s3-apply` | `src/js/06-upgrade-chrome.js`, `src/js/07-resume.js`, `src/js/12-fill-apply.js`, new `tests/apply-check.mjs`, `tests/resume-check.mjs` |
| flow (lead) | `app-design` | new `src/js/22-six-flow.js`, `tests/six-flow-check.mjs`; all other files |

## Connection 1: look <- flow

`sixDraw(box, v)` draws screen `v` in the element `box` (class `six` on it, covering the whole window). Called often, also with an equal `v`: it changes only what differs, never redraws a field somebody types in, and never restarts a picture that is still the same. It keeps no state about setup itself. `sixEnd(box)` empties it, removes the class and stops every timer.

```
v = {
  screen: "welcome" | "signin" | "drive" | "cv" | "answers" | "search",
  got: [0..1, x5],              // how much of Sign in, Drive, CV, Answers, Search is done; the % is their average
  title: "", sub: "",           // plain text; "" uses the mockup's words for that screen
  rows: [{st: "ok" | "wait" | "idle" | "err", title, text}],   // plain text
  drop: true | false,           // cv: show the drop area with a file input
  fields: [{id, label, value, ph, app: bool}],                 // answers: 4 of them, the last two side by side
  more: "" | html,              // answers: already safe html, shown in <details class="six-more"> under the fields
  moreTitle: "",                // its summary, plain text
  err: "",                      // plain text, role=alert, under the rows
  links: [{act, label}],        // small text buttons under the rows ("Sign in another way")
  quiet: null | {act, label},   // bottom left: Back, Skip for now
  main: null | {act, label, off: bool},                        // bottom right
  pic: "welcome" | "signin" | "drive" | "cv" | "answers" | "search" | "found",
  vals: ["", "", "", ""],       // what the answers picture shows
  party: false,                 // true once: confetti (only when it turns true)
}
```
Fixed hooks the flow listens to: every button has `data-six="<act>"`; a done step in the bar is `<button data-six="go" data-key="<0-4>">` (others disabled); a field is `<input id="six-<id>" data-six-f="<id>">` plus `data-six-app="1"` when `app`; the file input is `<input type="file" id="six-file" accept=".pdf,.docx,.txt,.md">` inside `<label class="six-drop">`, reachable with the keyboard. The % and "+20%" move only when `got` grows, and jump without motion for people who turned motion off. On a narrow window the picture goes on top, as in the mockup. Light and dark both.

## Connection 2: door -> flow (on `window.wlHost`)

| Call | Answer |
|---|---|
| `claudeState()` | `{installed, signedIn, email, plan, other}` from `claude auth status`. `signedIn` only for a claude.ai login; `other: true` when signed in some other way (an API key). Never throws |
| `installClaude()` | Runs Anthropic's own installer (`curl -fsSL https://claude.ai/install.sh \| bash` on a Mac, `irm https://claude.ai/install.ps1 \| iex` on Windows), hidden, at most 5 minutes. `true`, or throws `install_failed` / `offline`. Does nothing when Claude Code is there. One at a time |
| `signIn()` | Runs `claude auth login --claudeai`, which opens the browser. `"ok"`, `"timeout"` (5 minutes), `"stopped"` or `"failed"`. One at a time: a second call while one runs stops the first |
| `stopSignIn()` | Ends it, nothing left running. Also on quit and when the page goes away |
| `signInOther()` | Opens Claude Code's own sign-in in the system's terminal window (fixed content only). `true` or throws |
| `driveState()` | `"connected"`, `"missing"`, `"expired"` or `"unknown"` from `claude mcp list` (line `claude.ai Google Drive: <address> - ✔ Connected`), at most 20 s |
| `openConnectors()` | Opens exactly `https://claude.ai/settings/connectors` in the browser |
| `notify(kind, n)` | `"found"` only: "Your first internships are here", with the whole number n (0 to 99). Click brings the window up |

None takes a program, path, address or text from the page. With the tests' variables (`T.data`) no real installer, terminal, browser or notification: a stand-in is started (`WL_INSTALL`, a script run with node) and the rest is only noted in the log. `fake-claude.mjs` learns `auth login` (signs in after `mode.loginMs`, or never with `mode.login: "never"`), `mode.signedOut`, and `mcp list` (`mode.connectors: {"Google Drive": "connected" | "missing" | "expired"}`), and by default stays signed in with Drive connected, as now. While `mode.connectors["Google Drive"]` is `missing`, its Drive tools answer as they do for a person without the connection.

## Connection 3: apply -> flow

In the app only. `applySetup()` gives `null` when Apply can go, or `{rows: [...]}`. Nothing about Chrome or the resume copy shows until Apply is pressed the first time (`lsGet("applyAsked")`). Then one card, "Before the first form", shows the three steps together (Chrome; Claude's extension, signed in; your resume copy) with ticks, one main button for the first open one, and when all are done it says so and the press that started it goes on by itself. Two more things from the owner's test: a resume copy already approved in today's Worklaude, or on another computer, is used and not made again (also when only this computer's folder has it); and while a copy is made, the card and the Resume tab show what is happening with a moving bar and the time so far, not one line that stands still.

## Order

1. All four parts at once. 2. Lead joins them, builds, runs everything. 3. A separate agent tries to break it. 4. All tests, upload, both Windows kinds.
