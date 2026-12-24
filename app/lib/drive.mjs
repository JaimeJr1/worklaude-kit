// Google Drive, Gmail and Calendar through the person's own Claude Code, without the AI: each call is an "mcp_tool" hook on
// UserPromptSubmit, one hook that only waits holds the run until every answer is in, then the run is stopped (see
// proof/drive.mjs, which was tested on the real program). File contents never pass through the AI.
import {spawn, execFile} from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import {WlError, cleanEnv, win} from "./common.mjs";
import {createCache} from "./drive-cache.mjs";

const TOOLS = { // the only calls the page may make; the page says "Google Drive", Claude Code calls it "claude.ai Google Drive"
  "Google Drive": ["search_files", "read_file_content", "create_file", "trash_file"],
  "Gmail": ["list_labels"],
  "Google Calendar": ["list_calendars"],
};
const READS = new Set(["search_files", "read_file_content"]);
const DIRECT_MAX = 1024 * 1024, MAX_CALLS = 30, MAX_STARTS = 3, AGAIN = 5;
const NICE = {"Google Drive": "Google Drive", "Gmail": "Gmail", "Google Calendar": "Google Calendar"};

// What a hook's error text means. Seen on the real program: "not connected". The rest is a best guess from the words.
export const notYet = a => a && a.ok === false && /not connected/i.test(a.text || "");
export function classify(text){
  const t = String(text || "");
  if (/not connected|MCP server .* not found/i.test(t)) return "server_not_connected";
  if (/re-?auth|authenticat|expired|unauthori[sz]ed|\b401\b|log ?in again|sign ?in again/i.test(t)) return "needs_reauth";
  if (/rate.?limit|\b429\b|quota|too many requests/i.test(t)) return "rate_limited";
  if (/blocked by|policy|administrator/i.test(t)) return "blocked_by_policy";
  if (/timed? ?out|timeout|dropped|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket|network|offline|unable to connect|unavailable|\b50[234]\b/i.test(t)) return "server_unavailable";
  return "tool_error";
}
const MESSAGES = {
  server_not_connected: n => `${n} isn't connected in Claude.`, needs_reauth: n => `Your ${n} connection in Claude needs to be signed in again.`,
  server_unavailable: n => `${n} didn't answer. Check the internet connection.`, rate_limited: n => `${n} says there are too many requests. Try again in a minute.`,
  blocked_by_policy: n => `Your organization blocks ${n} in Claude.`, tool_error: n => `${n} refused the request.`, upstream_error: n => `${n} gave an answer that doesn't fit the request.`,
};
const fail = (code, server, extra) => new WlError(code, (MESSAGES[code] ? MESSAGES[code](NICE[server] || server) : code) + (extra ? " " + extra : ""));
export const idOf = v => (/\/d\/([A-Za-z0-9_-]+)/.exec(String(v && v.viewUrl || "")) || [])[1] || (v && v.id) || "";
const asciiJson = text => text.replace(/[\u007f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")); // the reader can garble such characters
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hasDollar = v => typeof v === "string" ? v.includes("${") : Array.isArray(v) ? v.some(hasDollar) : v && typeof v === "object" ? Object.values(v).some(hasDollar) : false;
const esc = s => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

export function createDrive({claude, cacheDir, env = process.env, tmp = os.tmpdir(), now = Date.now, visible = () => true, log = () => {},
  timeoutMs = 60000, retryPauseMs = 1000, bundleMs = 50, verifyPauseMs = 1500}){
  const cache = createCache({dir: cacheDir, now, log}), running = new Set(), watches = new Set(), dirs = new Set();
  let closed = false, cwdReady = false, pending = [], timer = null, active = 0; const waiting = [];
  const cwdPath = path.join(tmp, "wl-drive-cwd");
  const runEnv = () => ({...cleanEnv(env), MCP_CONNECTION_NONBLOCKING: "0", MCP_CONNECT_TIMEOUT_MS: "20000"}); // without these, new versions ask before Drive is there

  // ---- starting Claude Code
  const limit = async fn => { if (active >= MAX_STARTS) await new Promise(r => waiting.push(r)); active++; try { return await fn(); } finally { active--; const n = waiting.shift(); if (n) n(); } };
  const rmDir = d => { try { fs.rmSync(d, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}); } catch {} };
  const killTree = c => { try { if (win && c.pid) execFile("taskkill", ["/pid", String(c.pid), "/T", "/F"], {windowsHide: true}, () => {}); c.kill("SIGKILL"); } catch {} };
  // Runs one Claude Code. onEvent(m, kill) gets every JSON line; resolves {events, text, code, why} when it has ended.
  function start(args, onEvent, ms){
    const prog = claude && claude(); if (!prog) return Promise.reject(new WlError("no_claude", "Claude Code isn't installed."));
    if (!cwdReady){ rmDir(cwdPath); cwdReady = true; } // nothing old in it counts
    fs.mkdirSync(cwdPath, {recursive: true});
    return new Promise((resolve, reject) => {
      let buf = "", text = "", why = "", child;
      try { child = spawn(prog.cmd, [...(prog.pre || []), ...args], {cwd: cwdPath, env: runEnv(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true}); }
      catch (e){ return reject(e.code === "ENOENT" ? new WlError("no_claude", "Claude Code isn't installed.") : fail("server_unavailable", "Claude Code", "It didn't start.")); }
      const entry = {child}; entry.ended = new Promise(r => { entry.done = r; }); running.add(entry);
      const kill = () => killTree(child), timer = setTimeout(() => { why = "timeout"; kill(); }, ms);
      child.stderr.on("data", d => { text = (text + d).slice(-2000); });
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", d => {
        buf += d; let i;
        while ((i = buf.indexOf("\n")) >= 0){
          let m = null; try { m = JSON.parse(buf.slice(0, i)); } catch {} buf = buf.slice(i + 1);
          if (!m) continue;
          if (m.type === "result" && m.is_error) text = (text + " " + m.result).slice(-2000);
          onEvent(m, kill);
        }
      });
      child.on("error", e => { clearTimeout(timer); running.delete(entry); entry.done(); reject(e.code === "ENOENT" ? new WlError("no_claude", "Claude Code isn't installed.") : fail("server_unavailable", "Claude Code", "It didn't start.")); });
      child.on("close", code => { clearTimeout(timer); running.delete(entry); entry.done(); resolve({text, code, why}); });
    });
  }
  const scratch = () => { const d = fs.mkdtempSync(path.join(tmp, "wl-drive-")); dirs.add(d); return d; };
  const scrap = d => { dirs.delete(d); rmDir(d); };
  const runFatal = text => /not logged in|please run \/login|not signed in|invalid api key/i.test(text) ? new WlError("signed_out", "You're signed out of Claude.") : null;

  // Our calls are the last n hooks to start (seen, not documented), each tied to its answer by hook_id, never by order of arrival.
  const mineOf = events => events.filter(m => m.hook_event === "UserPromptSubmit");
  function pick(events, n){
    const mine = mineOf(events), started = mine.filter(m => m.subtype === "hook_started"), done = new Map(mine.filter(m => m.subtype === "hook_response").map(m => [m.hook_id, m]));
    return started.length > n ? started.slice(-n).map(m => done.get(m.hook_id)) : new Array(n).fill(undefined);
  }
  const answerOf = m => {
    if (!m) return {ok: false, none: true};
    if (m.outcome !== "success") return {ok: false, text: String(m.stderr || m.output || "failed").slice(0, 300)};
    const t = String(m.output || "").trim(); if (!t) return {ok: true, value: {}};
    try { return {ok: true, value: JSON.parse(t)}; } catch { return {ok: false, bad: true, text: "not JSON"}; }
  };
  // One start for these calls: [{server, tool, input}] -> [{ok, value} | {ok:false, text} | {ok:false, none:true}]. Rejects with WlError for a missing Claude Code or a sign-out.
  async function once(calls){
    const d = scratch(), file = path.join(d, "settings.json");
    const hold = win ? {type: "command", shell: "powershell", command: "$p=(Get-CimInstance Win32_Process -Filter \"ProcessId=$PID\").ParentProcessId; foreach($i in 1..120){ if(-not (Get-Process -Id $p -ErrorAction SilentlyContinue)){break}; Start-Sleep -Milliseconds 500 }"}
      : {type: "command", command: "i=0; while [ $i -lt 300 ] && kill -0 $PPID 2>/dev/null; do sleep 0.2; i=$((i+1)); done"};
    fs.writeFileSync(file, JSON.stringify({hooks: {UserPromptSubmit: [{hooks: [hold, ...calls.map(c => ({type: "mcp_tool", server: c.server, tool: c.tool, input: c.input}))]}]}}), {mode: 0o600});
    const events = []; let got = null;
    try {
      const args = ["-p", "--model", "haiku", "--output-format", "stream-json", "--verbose", "--include-hook-events", "--no-session-persistence", "--max-turns", "1", "--tools", "", "--settings", file, "--", "ok"];
      const ms = timeoutMs * (calls.some(c => c.tool === "create_file") ? 2 : 1);
      const r = await start(args, (m, kill) => {
        if (!m.hook_event) return; events.push(m);
        if (!got){ const p = pick(events, calls.length); if (p.every(Boolean)){ got = p; kill(); } }
      }, ms);
      const answers = (got || pick(events, calls.length)).map(answerOf);
      if (!answers.some(a => !a.none)){ const f = runFatal(r.text); if (f) throw f; }
      return answers.map(a => a.none ? {...a, text: r.text} : a);
    } finally { scrap(d); }
  }
  // Calls that got "not connected" never reached Drive, so asking again is safe, also for a save. Only those are repeated.
  async function withRetry(runOnce, n){
    const answers = await runOnce(null);
    for (let again = 0; again < AGAIN && !closed && answers.some(notYet); again++){
      await sleep(retryPauseMs * (again + 1)); if (closed) break;
      const left = answers.map((a, i) => notYet(a) ? i : -1).filter(i => i >= 0), more = await runOnce(left);
      left.forEach((i, k) => { answers[i] = more[k]; });
    }
    return answers;
  }
  const runBatch = async items => {
    try {
      const answers = await withRetry(idx => limit(() => once((idx ? idx.map(i => items[i]) : items).map(c => ({server: c.hook, tool: c.tool, input: c.input})))), items.length);
      items.forEach((it, i) => it.resolve(answers[i]));
    } catch (e){ items.forEach(it => it.reject(e)); }
  };
  function flush(){
    timer = null; const items = pending.splice(0, MAX_CALLS);
    if (pending.length) timer = setTimeout(flush, 0);
    if (items.length) runBatch(items);
  }
  // Calls made within bundleMs share one start (30 at most).
  const raw = (hook, tool, input) => new Promise((resolve, reject) => {
    if (closed) return reject(new WlError("closed", "The app is closing."));
    pending.push({hook, tool, input, resolve, reject}); if (!timer) timer = setTimeout(flush, bundleMs);
  });

  // The other way, for big files and titles with ${: the AI calls the tool with a marker and a hook puts the real input in.
  async function swapSave(hook, input){
    const T = "mcp__claude_ai_Google_Drive__create_file";
    return (await withRetry(() => limit(async () => {
      if (closed) return [{ok: false, none: true}];
      const d = scratch(), ans = path.join(d, "answer.json"), file = path.join(d, "settings.json"), events = []; let result = null;
      fs.writeFileSync(ans, asciiJson(JSON.stringify({hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: input}})), {mode: 0o600});
      fs.writeFileSync(file, JSON.stringify({hooks: {PreToolUse: [{matcher: T, hooks: [win ? {type: "command", shell: "powershell", command: `[Console]::Out.Write([IO.File]::ReadAllText('${ans.replace(/'/g, "''")}'))`} : {type: "command", command: `cat '${ans}'`}]}]}}), {mode: 0o600});
      try {
        const args = ["-p", "--model", "haiku", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--max-turns", "4", "--permission-mode", "dontAsk", "--tools", "ToolSearch", "--allowedTools", "ToolSearch," + T, "--settings", file, "--", 'Call the Google Drive create_file tool exactly once with title "@@1". Then reply only: done.'];
        const r = await start(args, m => {
          for (const x of m.type === "user" && m.message && Array.isArray(m.message.content) ? m.message.content : []) if (x.type === "tool_result")
            events.push(typeof x.content === "string" ? x.content : (x.content || []).map(y => y.text || "").join(""));
        }, timeoutMs * 2);
        for (const s of events){ try { const v = JSON.parse(s); if (v && v.id && v.title === input.title) return [{ok: true, value: v}]; } catch {} }
        if (!events.length){ const f = runFatal(r.text); if (f) throw f; return [{ok: false, none: true, text: r.text}]; }
        return [{ok: false, text: events.join(" / ").slice(0, 300)}];
      } finally { scrap(d); }
    })))[0];
  }

  // ---- checking and shaping what the page asks
  function check(server, tool){
    const name = String(server || "").replace(/^claude\.ai /, "");
    if (!Object.hasOwn(TOOLS, name) || !TOOLS[name].includes(tool)) throw new WlError("not_allowed", "That isn't something the app may do.");
    return {name, hook: "claude.ai " + name};
  }
  function prepare(tool, input){
    if (input === undefined || input === null) input = {};
    if (typeof input !== "object" || Array.isArray(input)) throw new WlError("bad_input", "The request isn't an object.");
    const bad = () => new WlError("bad_input", "The request has text Claude Code would change.");
    if (tool !== "create_file"){ if (hasDollar(input)) throw bad(); return {args: input}; }
    if (typeof input.title !== "string" || !input.title) throw new WlError("bad_input", "A file needs a title.");
    const {title, textContent, base64Content, ...rest} = input; if (hasDollar(rest)) throw bad();
    let data = null;
    if (textContent !== undefined){
      let t = String(textContent);
      if (/json/i.test(String(rest.contentMimeType || "")) || /\.json$/i.test(title)){ try { JSON.parse(t); t = asciiJson(t); } catch {} } // JSON in plain ASCII
      data = Buffer.from(t, "utf8");
    } else if (base64Content !== undefined){
      if (typeof base64Content !== "string" || !/^[A-Za-z0-9+/=\s]*$/.test(base64Content)) throw new WlError("bad_input", "The file content isn't base64 text.");
      data = Buffer.from(base64Content, "base64");
    }
    const args = {title, ...rest, ...(data ? {base64Content: data.toString("base64")} : {})};
    return {args, swap: title.includes("${") || (data ? data.length > DIRECT_MAX + 4096 : false)};
  }

  // ---- reading and the rest
  function tied(tool, input, v, hook){
    if (!v || typeof v !== "object") throw fail("upstream_error", hook);
    if (tool === "read_file_content" && idOf(v) !== input.fileId) throw fail("upstream_error", hook, "Its answer was for another file."); // part of another id is not a match
    return v;
  }
  function errorFor(a, hook){
    const n = hook.replace(/^claude\.ai /, "");
    if (a.none) return fail("server_unavailable", n);
    if (a.bad) return fail("upstream_error", n);
    return fail(classify(a.text), n);
  }
  async function plain(server, tool, input){
    const {hook} = check(server, tool), {args} = prepare(tool, input);
    const a = await raw(hook, tool, args);
    if (a.ok) return tied(tool, args, a.value, hook);
    throw errorFor(a, hook);
  }
  // ---- saving
  const FOLDER = "application/vnd.google-apps.folder";
  function titleQuery(title, parentId){
    const parts = ["trashed = false"]; if (parentId) parts.unshift(`parentId = '${esc(String(parentId))}'`);
    if (!title.includes("${")) parts.push(`title = '${esc(title)}'`);
    else { const seg = title.split("${").sort((a, b) => b.length - a.length)[0]; if (seg) parts.push(`title contains '${esc(seg)}'`); } // the query can't hold ${; the exact title is checked here
    return parts.join(" and ");
  }
  // Only the person's own: anyone can share a "Worklaude" folder with them, and Drive's search shows that too.
  // The oldest file with that title in that folder (made in the last two minutes); newer ones are binned, as Claude Code may run a hook twice.
  async function oldest(server, args, t0, dflt){
    const r = await plain(server, "search_files", {query: `${titleQuery(args.title, args.parentId)} and mimeType ${args.contentMimeType === FOLDER ? "=" : "!="} '${FOLDER}' and owner = 'me'`, excludeContentSnippets: true, pageSize: 50});
    const found = ((r && r.files) || []).filter(f => f.title === args.title && !(Date.parse(f.createdTime) < t0 - 120000)).sort((x, y) => Date.parse(x.createdTime) - Date.parse(y.createdTime));
    if (!found.length) return dflt;
    for (const extra of found.slice(1)) await plain(server, "trash_file", {fileId: extra.id}).catch(() => {});
    cache.invalidate("search_files"); return found[0];
  }
  async function save(server, input){
    const {hook} = check(server, "create_file"), {args, swap} = prepare("create_file", input), n = hook.replace(/^claude\.ai /, ""), t0 = now();
    const a = swap ? await swapSave(hook, args) : await raw(hook, "create_file", args);
    cache.invalidate("search_files");
    if (a.ok && a.value && a.value.id && a.value.title === args.title){
      if (args.contentMimeType !== FOLDER) return a.value;
      try { return await oldest(server, args, t0, a.value); } catch { return a.value; } // two folders would split somebody's results
    }
    if (!a.ok && !a.none && !a.bad){ // a clear answer from Drive or from before it: not saved
      if (notYet(a)) throw fail("server_not_connected", n);
      const code = classify(a.text); if (code !== "server_unavailable") throw fail(code, n);
    }
    // Unclear: it may have been saved. Look for the title in that folder before anything else, and keep one file.
    for (let tries = 0; tries < 2; tries++){
      const f = await oldest(server, args, t0, null); if (f) return f;
      if (tries === 0) await sleep(verifyPauseMs);
    }
    throw fail("server_unavailable", n, "The file may not have been saved.");
  }

  // ---- the page's calls, with the kept copies
  const cacheOf = (tool, o) => {
    const c = o && o.cache; if (!c || !READS.has(tool)) return null;
    return {staleTime: Number(c.staleTime) || 0, gcTime: Number.isFinite(Number(c.gcTime)) ? Number(c.gcTime) : 300000, refresh: !!c.refresh};
  };
  async function ask(server, tool, input){
    if (tool === "create_file") return save(server, input);
    const v = await plain(server, tool, input);
    if (tool === "trash_file") cache.invalidate("search_files");
    return v;
  }
  async function fetchWith(server, tool, input, c, refresh){
    const {hook} = check(server, tool);
    const hit = c ? cache.get(hook, tool, input, c.gcTime) : null;
    if (hit && !refresh && !hit.stale && now() - hit.storedAt < c.staleTime) return {payload: hit.value, cache: {storedAt: hit.storedAt}};
    try {
      const payload = await ask(server, tool, input), storedAt = now();
      if (c) cache.set(hook, tool, input, payload, c.gcTime);
      return {payload, cache: {storedAt}};
    } catch (e){
      if (hit && e && e.code === "server_unavailable" && (!c.refresh || refresh === "watch")) return {payload: hit.value, cache: {storedAt: hit.storedAt, offline: true}};
      throw e;
    }
  }
  const callTool = async (server, tool, input, opts) => {
    check(server, tool); // before anything else, so a refused tool never reaches the cache or Claude Code
    const c = cacheOf(tool, opts); return fetchWith(server, tool, input, c, c ? c.refresh : false);
  };
  const plainError = e => ({code: (e && e.code) || "upstream_error", message: String((e && e.message) || "Something went wrong.")});

  // ---- watching
  function watch(server, tool, input, opts, cb){
    if (typeof opts === "function") [opts, cb] = [cb, opts]; // the page passes (…, cb, opts)
    const w = {stopped: false, busy: false, due: false, last: 0, every: Number(opts && opts.refetchInterval) || 0}, c = cacheOf(tool, opts) || null;
    const emit = ev => { if (w.stopped) return; try { cb(ev); } catch (e){ log("watch callback: " + (e && e.code || "error")); } };
    let hit = null; try { const {hook} = check(server, tool); hit = c ? cache.get(hook, tool, input, c.gcTime) : null; } catch (e){ queueMicrotask(() => emit({type: "error", error: plainError(e)})); return () => { w.stopped = true; }; }
    w.fetch = async () => {
      if (w.stopped || w.busy || closed) return; w.busy = true; w.due = false;
      try { const r = await fetchWith(server, tool, input, c, "watch"); w.last = now(); emit({type: "data", result: r}); }
      catch (e){ w.last = now(); emit({type: "error", error: plainError(e)}); }
      finally { w.busy = false; }
    };
    watches.add(w);
    queueMicrotask(() => { if (hit) emit({type: "data", result: {payload: hit.value, cache: {storedAt: hit.storedAt, fromCache: true}}}); if (visible()) w.fetch(); else w.due = true; });
    if (w.every) w.timer = setInterval(() => { if (visible()) w.fetch(); else w.due = true; }, w.every);
    return () => { w.stopped = true; clearInterval(w.timer); watches.delete(w); };
  }
  function wake(){ for (const w of watches) if (w.due || (w.every && now() - w.last >= w.every)) w.fetch(); }

  async function close(){
    closed = true; clearTimeout(timer);
    for (const w of watches){ w.stopped = true; clearInterval(w.timer); } watches.clear();
    const gone = [...running].map(e => e.ended); for (const e of running) killTree(e.child);
    for (const it of pending.splice(0)) it.reject(new WlError("closed", "The app is closing."));
    await Promise.all(gone);
    for (const d of [...dirs]) scrap(d); rmDir(cwdPath);
  }
  return {callTool, watch, wake, close,
    listTools: async () => ({fileArgs: false, tools: Object.entries(TOOLS).flatMap(([s, l]) => l.map(name => ({server: s, name})))})};
}
