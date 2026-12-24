# Worklaude as a downloadable app: design

Status: approved by the owner on 2026-12-23. Nothing here is built yet.

Marks used below: **[owner]** the owner decided it. **[call]** my choice, open to correction. **[tested]** tried for real on 2026-12-23 and 24 with Claude Code 2.1.352, on a Mac unless it says otherwise. Saving was tried only in a test folder, which was binned afterwards. **[to prove]** not tried yet; stage 1 settles it.

## 1. What this is and why

Worklaude finds internships, tailors your resume and fills in application forms, using your own Claude plan. It works, but getting it takes about 30 minutes: download an HTML file, have Claude publish it with a pasted message, install it from there, paste a command into Terminal, turn on full access.

The owner wants to give it to people who know nothing about technology. So it becomes a normal app: download, open, follow six short screens. It keeps the capabilities it has now. **[owner]**

### Goals

1. Someone who has never opened a terminal gets from opening the app to a running first search without help. Target: under 10 minutes, if they already have a paid Claude plan and a Google account. **[call]**
2. Everything today's Worklaude does still works (section 8).
3. Mac and Windows, one download each. **[owner]**
4. Each person uses their own paid Claude plan. It costs the owner nothing per user. **[owner]**
5. Updates arrive by themselves.

### Not in the first version **[call]**

- Linux, phones, a server, accounts of our own, payments, analytics or crash reports.
- Full-time job search. The scanner is for internships only.
- Moving anyone off today's version. It keeps working and keeps its instructions in the README. **[owner: existing users keep what they have]**

### It has failed if

- The normal path ever asks someone to open Terminal or PowerShell, copy a command or handle an HTML file.
- It submits an application, invents a fact, or guesses a work authorization.
- What reaches Drive differs by one character from what the app meant to save.
- It handles anyone's Claude password, login code or token, or looks like an Anthropic product.

## 2. The three ways considered

| | What it is | For | Against |
|---|---|---|---|
| **A. A real app (picked)** **[owner]** | An app window that shows today's page and gives it what Claude's desktop app gives it now | Removes the HTML file, the Terminal step and the full access step. Updates itself. Reuses today's screens | Installers, signing and updates are new work |
| B. A setup helper | A download that installs things, then hands over to today's version inside the Claude app | Least work | Keeps the most confusing steps: publishing through Claude, and full access after each update |
| C. A website with a server | We hold accounts and pay for the AI | Easiest for users | We pay for each application and store personal data. Ruled out by "their own paid plan" |

Inside A, two smaller choices:

- **Electron [call]**, not Tauri or two native apps. The page runs in it unchanged **[tested]**, it behaves the same on both systems, and it supports the versions we need (macOS 13+, Windows 10+).
- **Google Drive through the user's own Claude connection [call]**, not our own Google sign-in. The cloud routines already save there through that connection. A Google sign-in of our own with the narrow permission could only see files our own app made, so it would miss the routines' results. The wide permission needs a review by Google.

## 3. What the person sees

The look is `mockups/setup-screens.html` **[owner, 2026-12-23]**: words on one side, a moving picture on a coloured field on the other, named steps, and a % that counts up. Only real progress moves the %: each step is a fifth of it, an answer counts when it is filled in, and 100% means the daily search is set up. The first search itself never shows a %. A skipped CV counts as a finished step. Nothing moves for people who turned motion off.

Six screens. Each has one main button, says what happens next, and remembers where you were if you close the app. "Back" works everywhere except while something is being created.

```
 1 Welcome        Internships that fit you, with the forms filled in
                  You need: a paid Claude plan, a Google account
                                                          [ Get started ]

 2 Claude         Sign in to Claude. Your browser opens; come back after.
                  This also installs Claude Code, Anthropic's free helper
                  program. Worklaude uses it to work with your account.
                                                              [ Sign in ]
                  -> Signed in as sam@example.com. Not you? Switch account

 3 Google Drive   Your results are kept in your own Google Drive.
                  1. Press Connect. A Claude page opens in your browser.
                  2. Next to Google Drive, press Connect and allow it.
                                                              [ Connect ]
                  -> Waiting... this screen moves on by itself

 4 Your CV        PDF, Word or text                       [ Choose file ]
                  Skip for now

 5 Check answers  What are you looking for?   [Software internship      ]
                  Where?                      [Berlin or remote         ]
                  Where can you work?         [                         ]
                  Do you need a visa sponsor? [                         ]
                  From your CV: 14 answers  > See or change them
                                                           [ Looks right ]

 6 First search   Finding internships that fit you
                  v Folder made   v CV saved   v Daily search set up
                  o Searching: usually 15 to 30 minutes
                  You can close the app. The search runs in the cloud.
                                                      [ Go to Worklaude ]
```

**1. Welcome.** Someone without a paid plan or a Google account gets a link to each here, before anything is installed.

**2. Claude.** Pressing Sign in:
1. looks for Claude Code in the places today's page looks. If it is missing, it runs Anthropic's own installer (`install.sh` on a Mac, `install.ps1` on Windows). About 7 seconds on the owner's Mac **[tested]**. 20 seconds in Windows 11 for ARM **[tested]**. On an ordinary x64 PC only GitHub's computer has tried it **[tested up to the sign-in page]**.
2. runs `claude auth login --claudeai`, which opens the browser. The person approves there and comes back signed in: 17 seconds on a Mac, 49 in Windows, with no terminal and no code to copy **[tested]**. If nobody approves, the app stops it after a time limit and nothing is left running **[tested]**.
3. waits for it to finish, then checks with `claude auth status`.

Somebody already signed in skips all this and sees only "Signed in as". If the plan can't run Claude Code, the screen says so and links to the plans page. An API key login counts as not signed in, as it does today.

The app never shows a box for a login code and never reads Claude's stored login. If the browser can't hand the sign-in back, "Try again" restarts it. After two failed tries the screen offers "Sign in another way", which opens Claude Code's own sign-in in a terminal window: a rare way out, not a normal step. **[call, because Anthropic's rules forbid passing logins through another app]**

**3. Google Drive.** Connect opens claude.ai/settings/connectors in the browser. Meanwhile the app runs `claude mcp list` every few seconds. That takes about 4 seconds, doesn't run the AI **[tested]**, and shows whether Drive is connected. The app moves on as soon as it is. `claude mcp login` might open Google's page directly and save a step **[to prove, with an account that has no Drive connected yet]**; if it does, Connect uses it.

If the Drive already has a Worklaude folder with routines in it, setup ends here and the person's feed opens. That is how a second computer, or someone coming from today's version, starts.

**4. Your CV.** The file is read on this computer by the person's own Claude Code, as today, in about 20 seconds. A Word file can't be read that way, so it is saved to Drive first and read from there, using the page's existing "CV in Google Drive" path; a PDF is asked for at the first Apply. The Worklaude folder is made here, when the CV is saved, or on screen 6 if the CV is skipped. **[call]** "Skip for now" leads to the same form, empty.

**5. Check answers.** Four questions always show: what, where, where you may work, and sponsorship. The last two, and citizenship and visa status under "See or change them", are never filled in from a CV or a LinkedIn page. The job search drops jobs because of these four, so a wrong guess would hide jobs. Today's form may fill them in from a CV that states them; this version leaves them to the person. **[call]** "What" and "where" are needed to go on. If either of the other two is left empty, one line says jobs will be marked for double-checking. Everything else (contact, education, experience, preferred employers, things to avoid) sits behind "See or change them", filled in where the CV had it. The search runs daily at 12:00 in the computer's time zone, changeable later in Settings.

**6. First search.** Makes the folder, saves the CV and answers, creates the daily job shortlist switched off, checks it and switches it on: all today's code. New: it then starts the first search by itself, where today you press "Run it now". A cloud run takes 15 to 30 minutes, so the screen says that instead of pretending to be quick. If the app is still open when the list arrives, the computer shows one notification.

**What moved out of setup**

| When | What |
|---|---|
| First press of Apply | Chrome, Claude's Chrome extension, and checking the resume copy, as one short checklist. Today it sits on top of the job list from the start |
| After the extension is added | An offer to fill in more answers from your LinkedIn page |
| After the first list, if job sites were blocked | "Let your job shortlist open job sites", 5 clicks on claude.ai, once. I found no way to do this for people. Until then the app checks each job itself, as today |
| Settings, whenever you like | Morning brief, Inbox watch, Weekly review. Gmail and Calendar are only asked for there |

After setup, the app looks and works like today's Worklaude, minus everything about full access, installing the page and publishing updates.

## 4. How it is built

```
 +-- The app (Electron) ------------------------------------+
 |  Window: today's page, built from src/                   |
 |     |  window.claude  (same shape the page uses today)   |
 |  Bridge: a short list of allowed actions                 |
 |     |                                                    |
 |  Main process                                            |
 |     claude    install, sign in, routines, AI tasks       |
 |     drive     read, save, bin                            |
 |     computer  .worklaude folder, Chrome, links, updates  |
 +-----|----------------------------------------------------+
       v
  Claude Code on this computer, signed in by its user
       |-- Claude's cloud: the routines
       |-- Google Drive, through the user's Claude connection
       '-- Chrome, through Claude's extension
```

**One page, two homes.** `src/` stays the only source of the page. `build.mjs` still writes `worklaude.html`. From the same pieces it also writes the app's copy, which differs in three ways only: the font is packaged instead of loaded from Google, the script is in its own file, and there is no `onload` in the HTML, so the content policy in 4.3 can hold. The page knows it is in the app because the bridge has one extra part, `desk.host`. Where that exists, the page uses the six screens and the app's own functions. Where it doesn't, everything works as now. The app's code lives in a new `app/` folder in this repository. **[call]**

### 4.1 The bridge

What the page uses today, and what the app gives it:

| The page asks for | The app's answer |
|---|---|
| `use("mcp")`: `callTool`, `watchTool`, `listTools` | Drive, Gmail and Calendar through Claude Code (4.2). Same result shape, same error codes, same cache options |
| `use("permissions")`, `desk.permissions` | Always "granted": installing the app was the permission |
| `desk.fs` | Only in the places in 4.3 |
| `desk.childProcess.spawn` | Only Claude Code, Chrome (to make PDFs) and the job link check. The app finds each program itself and ignores the path the page passes |
| `desk.childProcess.exec` | Not offered. Its 11 uses become named functions on `desk.host`: is Chrome here, open in Chrome, open this file, open this link, get a logo, get the daily quote |
| `desk.os`, `desk.app.dock`, `desk.window` | Same as now |
| `desk.install` | Not offered, and not needed: the page looks for `desk.app` first and then never asks about installing |
| `claude://` links to a run or a routine | Today these open Claude's desktop app, which new users may not have. In this app they open the same page on claude.ai in the browser |
| new: `desk.host` | The functions above, plus Claude's state, install and sign-in, Drive's state, notifications and app updates |

### 4.2 Google Drive through Claude Code

This is the part most likely to go wrong, so it has its own rules.

**Rule: file contents never pass through the AI.** If Claude were told "save this file", it would retype it, and could change it.

Claude Code can call a connector tool by itself through a hook (a documented hook type, `mcp_tool`). The app starts `claude -p` with a settings file that lists the exact calls, takes the answers from the hook events, and stops the run before the AI starts.

- Listing 100 files took 3.4 seconds; reading 8 files at once took 4 seconds. All 8 matched **[tested]**, but only against a second read by the same tool: that tool changes text (it adds backslashes, joins spaces and garbles some emoji). So JSON is saved in plain ASCII and read with `proof/parse.mjs`. Exact bytes come only from the download tool **[tested]**.
- Claude Code replaces `${...}` in what a hook passes on, so every save is sent as base64. Up to 1 MB goes this way in about 3 seconds without the AI. Above that it stops, so larger files go the other way (the AI passes a marker, a hook puts the file in): 5 MB in 10 seconds, identical **[tested]**.
- Stopped before the AI, the run reported no tokens and no cost **[tested]**.
- Every start sets `MCP_CONNECTION_NONBLOCKING=0`, so Claude Code waits until Drive is connected. Newer versions otherwise ask too early and every call fails **[tested]**.

How it behaves:

- Calls the page makes within about 50 ms go into one start of Claude Code.
- The list and the feed's own files are kept on this computer, so the app opens at once with the last known state and then fetches what is new. The feed never edits its files, it adds new ones, so those are kept for good. Files a person edits (`profile.md`, a CV they picked in Drive) are read fresh each time. The page already asks for this with its cache options, and the bridge follows them.
- While the window is visible it checks every 5 minutes, and every minute while a run it started is going, as the page does now.
- A save counts as done only when Drive returns the new file's id. After an unclear answer, the app looks for the title before trying again, so nothing is saved twice.
- `ANTHROPIC_API_KEY` and similar settings are removed for these runs, because connectors only load with a Claude login.
- **Way back:** if direct calls stop working, the app uses ordinary tool calls. Reads come from the tool's raw answer, not from the AI's words **[tested]**. For saves, Claude passes a marker such as `@@1` and a hook swaps in the real content before the tool runs **[swap tested, on a search]**. This uses a little of the person's plan, about two cents' worth at API prices for a full first load.

### 4.3 Safety

The app shows text from job sites, e-mails and AI runs, and it can also start programs. Text must never turn into an action.

- The page runs isolated and sandboxed, from the app's own files. A content policy allows only the page's own script. No remote scripts, no remote fonts (the font is packaged).
- The window can't navigate away or open windows. Links open in the normal browser, after the main process has checked the address: `https` only, so no files, no programs, no `claude://`.
- Files: only `.worklaude` in the home folder, the app's own folder, the temporary folder, and files the person picked themselves in the computer's own file window (4.7). Picking an application log also allows its dated backup and the outreach files next to it, nothing else in that folder. For Chrome's profile folder: only whether Claude's extension is there.
- Claude Code starts only with the kinds of commands the page uses today. Anything that would switch off its permission checks is refused.
- Every function checks what it is given in the main process, not only in the page.
- Personal data stays on the computer, in the person's Drive and with their Claude account. There is no server of ours. Besides Claude and Google, the app contacts GitHub (updates), job sites (is the job open), Google's icon service (logos) and zenquotes.io (the daily quote). The download page says so.

### 4.4 Updates

- Built with electron-builder, published on this repository's GitHub Releases, installed by electron-updater: `dmg` and `zip` for Mac, `nsis` for Windows (4.5). **[call]**
- It downloads quietly and shows "Restart to update". It never restarts while Claude is filling in a form.
- The page's own update note and `version.json` stay for today's version and are hidden in the app.
- The job scanner still comes from `main` on every run, so a scanner fix reaches everyone at once, as now.

### 4.5 Signing and the Windows route

| | Needed | Cost | Notes |
|---|---|---|---|
| Mac | Yes. Without it a Mac blocks the app, and updates don't work at all | $99 a year (Apple Developer Program) | The owner enrolls: legal name, two-factor login, legal age |
| Windows, direct download | To show who made it | From $9.99 a month (Microsoft Artifact Signing) | Individuals only in the US or Canada. Even signed, Windows warns until enough people have installed it, which Microsoft says can take weeks |

**Mac [call]:** signed from the first copy given to anyone else.

**Windows: people download it from the web page, like on a Mac [owner, 2026-12-23].** `nsis` with electron-updater. Signed if the owner lives in the US or Canada and wants to pay for it; if not, it goes out unsigned at no cost. Either way Windows first shows a blue "Windows protected your PC" window, so the download page has a picture of it with "More info, then Run anyway". Signing makes the warning fade as more people install it; unsigned, it may stay.

**No Microsoft Store [owner, 2026-12-23].**

### 4.6 Download page

One page on GitHub Pages: what it does, two buttons (Mac, Windows; it picks yours), what you need, what it can see, how to remove it. Removal says to switch the routines off first: they run in the cloud and keep using your plan after the app is deleted. **[call]**

### 4.7 Settings people change today by editing the page

The README lets people ask Claude to change three values in the page. A packaged app can't be edited, so: **[call]**

- `APPLICATIONS_CSV` (your own application log) and `NOTES_FILE` (your own notes about yourself) become "Choose file" in Settings. Outreach files are looked for next to the log, as now.
- `OPEN_CHROME_ON_PICKS` (Apply on lists from routines you made yourself) becomes a switch in Settings, off by default.

### 4.8 The name

The page writes "Worklaude" in 89 lines. From stage 2 the visible name comes from one setting, so stage 4 changes one line. **[call]** When the name changes:

- It changes in today's version too, since both come from the same source.
- New people's Drive folder gets the new name, "Workamigo". The page looks for "Workamigo", then "Worklaude", then "Routine feed". Routines find the folder by its id, so a different name doesn't affect them.
- Text used to recognize and upgrade older routines stays exactly as it is.
- The repository keeps its name: every routine already running downloads the job scanner from that address.

## 5. When something goes wrong

Each message says what happened and what to press next.

| What | What the person sees |
|---|---|
| No internet | The last known jobs, with "Offline. Showing what was here at 9:40" |
| Claude Code doesn't install | "Couldn't install Claude Code", Try again, and a link to Anthropic's own install page |
| Sign-in closed or timed out | The same screen again with "Sign-in didn't finish" |
| Free Claude plan | "Your Claude account needs a paid plan", See plans, Check again |
| Drive not connected, or expired | Step 3's screen, also later in normal use |
| A company account blocks connectors | "Your organization blocks Google Drive in Claude. Use a personal account" |
| Claude plan limit reached | "You've reached your Claude plan's limit", with the reset time if Claude gives one. Nothing is lost |
| Setup stops halfway | Opening the app again carries on from there. No second folder and no second routine, as in today's code |
| First search fails or never reports | After 3 hours: "The search didn't finish", Run it again, Open the run in Claude |
| A Claude Code update breaks something | "Worklaude can't talk to Claude right now", with the last known state still showing |
| Closing the window while Claude fills in forms | "Claude is still filling in 3 forms": Keep going, or Stop and close. On a Mac, Claude Code doesn't stop when the app closes, so "Stop" has to end it. On Windows it stops with the app, so "Keep going" needs it started on its own **[tested]** |

## 6. Risks

1. **Anthropic's rules.** Apps may not offer Claude login. Starting the user's own unmodified Claude Code, signed in by them, looks allowed, but the rules don't cover this case clearly, and there is a separate condition about products that preinstall or run Claude Code. **Ask Anthropic in writing at the start of stage 1**, including risk 2 and reading Drive through hooks. **[call]** While waiting, stages 2 and 3 go ahead for the owner's own use. Nobody else gets a copy and no money is spent on signing before a clear yes. No answer after 4 weeks: ask again another way, and the owner decides whether to wait. If the answer is no, option B is the way back.
2. **Claude Code will change a default.** Its docs say "bare" mode will become the default for `claude -p` in a future version. Bare mode doesn't use the Claude login or run hooks. That would break this app **and today's Worklaude**. No date and no opt-out is documented. Plan: ask about it, run a weekly check against the newest Claude Code on a computer that is signed in (GitHub's can't be), keep the Claude Code part in one place so one update fixes it.
3. **The name.** Anthropic doesn't allow its names in other products' names, and "Worklaude" is close. The owner picks a new one before anyone else gets a copy (4.8). The app's internal id is neutral from day one, so a name change never breaks updates.
4. **Two apps on one computer.** Today's version and the new app would share the `.worklaude` folder. The new app says once: "You can remove the old Worklaude now". What the old app kept in its own storage (ticks, chat history) doesn't move over; routines, answers, results, CV and the application log do. The CV and its resume copy are found in `.worklaude`; if the app can't tell they belong together, it asks for the CV once.
5. **GitHub often has no Mac free** for our checks. Mac builds and checks must also run on the owner's Mac.

## 7. Testing

Rule from the owner: nothing is pushed or merged unless it is tested and works. **[owner]**

- **Every change:** all of today's checks (`node tests/all.mjs`), plus the real app opened on Mac and Windows with a stand-in Claude Code and a stand-in Drive: all six screens, each row of section 5, open, apply, close, reopen.
- **Bridge:** same answers and same error codes as today's page expects. Refuses other programs, other folders and other sites.
- **Saving:** results, settings and answers with odd characters, emoji and great length come back identical. A CV is different: Drive turns it into a Google Doc on purpose, so there the check is that Drive received the exact file and that the Doc's text is right.
- **Install and update for real:** a clean Mac user account and a clean Windows, then an update from the version before.
- **By hand before each release:** a new Claude account from start to first list; one real form filled in and not submitted, on Mac and on Windows.
- **Before launch:** three people who aren't technical set it up while someone watches and doesn't help. Wherever one of them stops, the screen changes.

## 8. What has to keep working

Daily shortlist and Find more jobs. Ticks, thumbs down, bin and undo. Job details, translation and the "still open" check. Apply: tailored resume, cover letter, filled form, never submitted. Questions Claude still needs answered. Sites that need a sign-in. Check and submit. Applications and Outreach. The Resume tab and its chat. Messages to a run. Settings: add, change, remove, run now, and the three in 4.7. Morning brief, Inbox watch, Weekly review. Several computers on one account. Dark and light.

Each line gets a check in the app before launch.

## 9. Order of work

Each stage ends with something that works and has its own plan.

1. **Prove the rest** (throwaway): save to Drive and read back identical, then bin the test file; large files; finish a sign-in in a separate folder, with the owner's own account; install, sign in and read on Windows; fill in one form from the app; direct download on Windows (4.5). Send the letter to Anthropic. *If saving can't be made exact, stop and rethink.*
2. **The app with today's screens:** window, bridge, safety, stored results. The owner can use it daily.
3. **The six screens**, and the Apply checklist.
4. **Installers**, once Anthropic has said yes: signing, updates, download page, the new name, Workamigo.
5. **Try it with a few people**, fix what stops them, then launch. The first one has a Claude account that never had a routine: today's code has to find the account's cloud environment, and that has never been seen on an empty account. **This stays the biggest unproven step until then.**

## 10. What the owner has to provide

- Stage 1: a Windows computer to test on. No second Claude plan: the first setup on a new account is done by a friend who already pays for Claude, in stage 5, once Anthropic has said yes.
- Stage 1: which country they live in, for the Windows route.
- Stage 4: the new name is Workamigo (picked December 24; workamigo.app looked free, workamigo.com is for sale, and the US trademark search showed no "workamigo". Europe and similar names still need a check before launch). Paying is decided at launch, not before: Apple's $99 a year is recommended, because without it Macs block the app and updates don't work there. Windows starts with the warning. Microsoft's signing is optional.
- Stage 5: three to five people to try it.

## 11. Left to the builder

File layout inside `app/`, how the bridge batches calls, how the run is held and stopped before the AI starts, the cache format, exact wording and spacing within the look the page has now, and test tools.
