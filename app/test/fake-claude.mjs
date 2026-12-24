// A stand-in for Claude Code, for every test of the app. Never talks to the network.
// Start it as {cmd: process.execPath, pre: [thisFile]}. State lives in the folder named by WL_FAKE_DIR:
//   drive.json    [{id,title,parentId,mimeType,createdTime,text,b64,trashed}]
//   routines.json {triggers:[]}
//   calls.log     one JSON line per start ({kind:"start",pid,args,env}) and per tool call ({kind:"call",server,tool,input,ok,...})
//   mode.json     optional failures, read at every start (see MODES below)
// What is guessed rather than seen: the exact fields of hook events beyond those proof/drive.mjs reads (type, subtype,
// hook_event, hook_id, outcome, output, stderr), the wording of real errors, and what Claude Code puts where it
// replaces "${...}" (here: nothing). Everything else follows what proof/ saw on the real program.
//
// MODES (mode.json):
//   notConnectedTimes: n   the next n tool calls (counted over all starts, saved back) get "MCP server ... not connected"
//   down: true             no internet: the run prints an API error and stops before any hook answers
//   signedOut: true        "Not logged in", also for `auth status`
//   unclearSave: true      create_file is done, but the answer is a "connection dropped" error
//   unclearSave: "notSaved"  the same error, and nothing was saved
//   unclearSave: "lost"    create_file is done, and the run stops with no answer at all
//   doubleSave: true       create_file runs twice (Claude Code may repeat a hook), the first answer comes back
//   slowMs: n              every answer takes n ms more (also --chrome runs)
//   shuffle: true          hook answers come in the opposite order
//   mixUp: true            read_file_content answers with the file of the previous call in the same start
//   errors: {tool: text}   that tool fails with that text
//   stay: true             doesn't end when its parent dies (like the real one on a Mac); ends by itself after 60 s
//   rawReader: true        read_file_content returns the text as saved (default: changed like the real reader)
//   ownHook: true          the person's own hook runs first (started and answered), as in the real stream
//   authMethod: "api_key"  `auth status` says signed in, but not with a claude.ai login
//   login: "never"         `auth login` never ends (it also starts a child, logged as {kind:"child",pid}); "fail": it ends with 1
//   loginMs: n             `auth login` signs in after n ms (default 100): from then on `auth status` says signed in
//   plan: "free"           the plan `auth status` tells; listMs, trigMs, tailorMs, fillMs: how long that takes; runFail: starting a run fails
//   fill: {key: answer}    what reading a CV gives ("bad": it fails)
//   connectors: {"Google Drive": "connected" | "missing" | "expired"}   what `mcp list` shows; default: all connected.
//                          missing: no line, and the tool calls answer "not found"; expired: "Needs authentication", "not connected"
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";

const dir = process.env.WL_FAKE_DIR; if (!dir){ console.error("WL_FAKE_DIR is not set"); process.exit(2); }
const argv = process.argv.slice(2), has = f => argv.includes(f), arg = f => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { return d; } };
const wr = (f, v) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
const nap = ms => new Promise(r => setTimeout(r, ms));
const out = o => process.stdout.write(JSON.stringify(o) + "\n");
const log = o => fs.appendFileSync(path.join(dir, "calls.log"), JSON.stringify({t: Date.now(), ...o}) + "\n");
const mode = rd("mode.json", {});
const SERVERS = ["claude.ai Google Drive", "claude.ai Gmail", "claude.ai Google Calendar"];
const win = process.platform === "win32";

log({kind: "start", pid: process.pid, args: argv.map(a => a.length > 300 ? a.slice(0, 300) + "…" : a),
  env: {nonblocking: process.env.MCP_CONNECTION_NONBLOCKING, timeout: process.env.MCP_CONNECT_TIMEOUT_MS, apiKey: !!process.env.ANTHROPIC_API_KEY, authToken: !!process.env.ANTHROPIC_AUTH_TOKEN, oauth: !!process.env.CLAUDE_CODE_OAUTH_TOKEN}});
// A run must never outlive its parent, and a forgotten one must end by itself.
// With mode "stay": true it doesn't follow its parent (the real one keeps running on a Mac), but still ends after 60 s.
const parent = process.ppid; if (!mode.stay) setInterval(() => { try { process.kill(parent, 0); } catch { process.exit(0); } }, 300).unref?.();
setTimeout(() => process.exit(3), mode.stay ? 60000 : 120000).unref?.();

class Fail extends Error {}
const files = () => rd("drive.json", []);
const view = f => `https://drive.google.com/file/d/${f.id}/view`;
const listed = f => ({id: f.id, title: f.title, mimeType: f.mimeType, parentId: f.parentId, createdTime: f.createdTime, viewUrl: view(f)});
function search(q){
  const parts = String(q || "").split(" and ").map(p => p.trim());
  return files().filter(f => parts.every(p => {
    let m;
    if (p === "trashed = false") return !f.trashed;
    if (p === "trashed = true") return !!f.trashed;
    if (p === "owner = 'me'") return !f.shared; // shared: somebody else's, shown to this person
    if ((m = /^title = '((?:[^'\\]|\\.)*)'$/.exec(p))) return f.title === m[1].replace(/\\(.)/g, "$1");
    if ((m = /^title contains '((?:[^'\\]|\\.)*)'$/.exec(p))) return f.title.includes(m[1].replace(/\\(.)/g, "$1"));
    if ((m = /^parentId = '(.*)'$/.exec(p))) return f.parentId === m[1];
    if ((m = /^mimeType (!?=) '(.*)'$/.exec(p))) return (f.mimeType === m[2]) === (m[1] === "=");
    throw new Fail("Invalid query: " + p);
  }));
}
function create(a){
  if (!a || typeof a.title !== "string") throw new Fail("title is required");
  const all = files(), f = {id: "f" + crypto.randomBytes(6).toString("hex"), title: a.title, parentId: a.parentId, mimeType: a.contentMimeType || "text/plain", createdTime: new Date(Math.max(Date.now(), ...all.map(x => Date.parse(x.createdTime) + 1 || 0))).toISOString()}; // strictly rising, so "newer" is clear
  if (a.base64Content !== undefined){ const b = Buffer.from(String(a.base64Content), "base64"); f.b64 = b.toString("base64"); f.text = b.toString("utf8"); }
  else if (a.textContent !== undefined) f.text = String(a.textContent);
  else f.text = "";
  all.push(f); wr("drive.json", all); return listed(f);
}
// The real text reader (seen on Drive, 2026-12-24): doubles each backslash, puts one before < > * _ ` ~ and joins runs of spaces.
// $ { } [ ] " : , are left alone. Not exact for every character; rawReader: true switches it off.
const reader = t => String(t).replace(/[\\`*_~<>]/g, "\\$&").replace(/ {2,}/g, " ");
const connector = server => ((mode.connectors || {})[server.replace(/^claude\.ai /, "")]) || "connected";
function tool(server, name, input){
  if (!SERVERS.includes(server) || connector(server) === "missing") throw new Fail(`MCP server '${server}' not found`);
  if (connector(server) === "expired") throw new Fail(`MCP server '${server}' not connected`);
  if (mode.errors && mode.errors[name]) throw new Fail(mode.errors[name]);
  const m = rd("mode.json", {});
  if (m.notConnectedTimes > 0){ m.notConnectedTimes--; wr("mode.json", m); throw new Fail(`MCP server '${server}' not connected`); }
  if (server === "claude.ai Gmail") { if (name === "list_labels") return {labels: []}; }
  if (server === "claude.ai Google Calendar") { if (name === "list_calendars") return {calendars: []}; }
  if (name === "search_files" && input.orderBy && !/^(modifiedTime|viewedByMeTime)( (asc|desc))?$/.test(input.orderBy)) throw new Fail("Unsupported orderBy: " + input.orderBy); // as the real one
  if (name === "search_files") return {files: search(input.query).slice(0, input.pageSize || 50).reverse().map(listed)}; // newest first
  if (name === "read_file_content"){
    const f = files().find(x => x.id === input.fileId); if (!f) throw new Fail("File not found: " + input.fileId);
    return {viewUrl: view(f), fileContent: mode.rawReader ? f.text : reader(f.text)};
  }
  if (name === "create_file"){ const r = create(input); if (mode.doubleSave) create(input); return r; }
  if (name === "trash_file"){ const all = files(), f = all.find(x => x.id === input.fileId); if (!f) throw new Fail("File not found"); f.trashed = true; wr("drive.json", all); return {id: f.id, trashed: true}; }
  throw new Fail(`Unknown tool ${name}`);
}
// Claude Code replaces ${...} in what a hook passes on (seen on the real program; what it becomes is not known here).
const unplace = v => typeof v === "string" ? v.replace(/\$\{[^}]*\}/g, "") : Array.isArray(v) ? v.map(unplace) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unplace(x)])) : v;
const done = (code = 0) => process.exit(code);
const holdForever = () => setInterval(() => {}, 1000);

async function main(){
  if (argv[0] === "auth" && argv[1] === "status"){
    console.log(JSON.stringify(mode.signedOut ? {loggedIn: false} : {loggedIn: true, authMethod: mode.authMethod || "claude.ai", email: mode.email || "test@example.com", subscriptionType: mode.plan || "pro"})); return done();
  }
  if (argv[0] === "auth" && argv[1] === "login"){ // prints a made-up page address and code: the app must never keep them
    console.log("Opening browser to sign in… https://claude.ai/oauth/authorize?code=SECRET-LOGIN-CODE-123");
    if (mode.login === "never"){
      const c = (await import("node:child_process")).spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {stdio: "ignore"});
      log({kind: "child", pid: c.pid}); return holdForever();
    }
    await nap(mode.loginMs ?? 100);
    if (mode.login === "fail") return done(1);
    const m = rd("mode.json", {}); delete m.signedOut; wr("mode.json", m); return done();
  }
  if (argv[0] === "--version"){ console.log(mode.broken ? "" : "2.1.0 (Claude Code)"); return done(mode.broken ? 1 : 0); }
  if (argv[0] === "mcp" && argv[1] === "list"){ await nap(mode.listMs || 0);
    console.log("Checking MCP server health...\n");
    for (const s of SERVERS){
      const c = connector(s); if (c === "missing") continue;
      console.log(`${s}: https://example.invalid/mcp - ${c === "expired" ? "⚠ Needs authentication" : "✔ Connected"}`);
    }
    console.log("plugin:other:thing: npx other - ✔ Connected"); return done();
  }
  if (argv[0] === "mcp" && argv[1] === "serve") return serve();
  if (!has("-p")){ console.error("fake-claude: only -p, auth status and mcp serve"); return done(2); }
  if (mode.signedOut){ out({type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login"}); return done(1); }
  if (mode.down){ out({type: "result", subtype: "error_during_execution", is_error: true, result: "API Error: Unable to connect to API (ENOTFOUND)"}); return done(1); }
  { const q = argv.at(-1); if (/^Fill in a job application profile/.test(q)){ log({kind: "fill", keys: [...q.matchAll(/^(\w+): /gm)].map(m => m[1])}); await nap(mode.fillMs || 0); if (mode.fill === "bad"){ out({type:"result", result:"no"}); return done(1); } console.log(JSON.stringify({type: "result", result: JSON.stringify({answers: mode.fill || {}})})); return done(); }
    if (/^Do a quick web search on what job/.test(q)){ await nap(mode.tailorMs || 0); console.log(JSON.stringify({type: "result", result: JSON.stringify({questions: [{q: "Nursing licence?", hint: "RN"}]})})); return done(); } }
  const settings = arg("--settings") ? (() => { try { return JSON.parse(fs.readFileSync(arg("--settings"), "utf8")); } catch { return {}; } })() : {};
  out({type: "system", subtype: "init", session_id: crypto.randomUUID(), tools: []});
  const hooks = ((settings.hooks || {}).UserPromptSubmit || []).flatMap(g => g.hooks || []);
  if (hooks.length) return runHooks(hooks);
  const swap = ((settings.hooks || {}).PreToolUse || []).flatMap(g => g.hooks || [])[0];
  if (swap) return runSwap(swap);
  if (has("--chrome")) await nap(mode.slowMs || 0);
  out({type: "result", subtype: "success", is_error: false, ok: true, result: "ok"});
  if (!has("--output-format")) console.log("ok");
  done();
}
async function runHooks(hooks){
  const ev = (subtype, id, extra = {}) => out({type: "system", subtype, hook_event: "UserPromptSubmit", hook_id: id, hook_name: "UserPromptSubmit", session_id: "fake", ...extra});
  if (mode.ownHook){ const id = crypto.randomUUID(); ev("hook_started", id); ev("hook_response", id, {output: "", stdout: "", stderr: "", exit_code: 0, outcome: "success"}); }
  const ids = hooks.map(() => crypto.randomUUID());
  hooks.forEach((h, i) => ev("hook_started", ids[i])); // a command hook (the holding one) never answers
  const calls = hooks.map((h, i) => ({h, id: ids[i]})).filter(x => x.h.type === "mcp_tool");
  if (calls.some(c => typeof (c.h.input || {}).base64Content === "string" && Buffer.from(c.h.input.base64Content, "base64").length > 1024 * 1024 + 8192)){ console.error("input too large"); return done(1); } // the real one stops above about 1 MB
  const results = []; let last = null;
  for (const {h, id} of calls){
    const input = unplace(h.input || {}); let ok = true, value, err = "";
    try {
      if (mode.unclearSave && h.tool === "create_file"){
        if (mode.unclearSave !== "notSaved") tool(h.server, h.tool, input);
        if (mode.unclearSave === "lost"){ log({kind: "call", server: h.server, tool: h.tool, input, ok: false, lost: true}); return done(1); }
        throw new Fail("MCP error -32001: connection dropped, request timed out");
      }
      if (mode.mixUp && h.tool === "read_file_content" && last){ value = last; }
      else value = tool(h.server, h.tool, input);
      if (h.tool === "read_file_content") last = value;
    } catch (e){ ok = false; err = e instanceof Fail ? e.message : String(e && e.message || e); }
    log({kind: "call", server: h.server, tool: h.tool, input, ok, ...(ok ? {} : {error: err})});
    results.push({id, ok, value, err});
  }
  await nap(mode.slowMs || 0);
  for (const r of mode.shuffle ? results.reverse() : results)
    ev("hook_response", r.id, r.ok ? {output: JSON.stringify(r.value), stdout: JSON.stringify(r.value), stderr: "", exit_code: 0, outcome: "success"} : {output: "", stdout: "", stderr: r.err, exit_code: 1, outcome: "error"});
  holdForever(); // the holding hook keeps the run until the app kills it
}
async function runSwap(h){
  // the hook's command prints the real input; read the same file it would
  const cmd = String(h.command || ""), p = (/cat '(.+)'$/.exec(cmd) || /ReadAllText\('(.+)'\)/.exec(cmd) || [])[1];
  let input; try { input = JSON.parse(fs.readFileSync(win ? p.replace(/''/g, "'") : p, "utf8")).hookSpecificOutput.updatedInput; } catch { out({type: "result", is_error: true, result: "hook failed"}); return done(1); }
  out({type: "assistant", message: {role: "assistant", content: [{type: "tool_use", id: "tu1", name: "mcp__claude_ai_Google_Drive__create_file", input: {title: "@@1"}}]}});
  let r, ok = true;
  try {
    if (mode.unclearSave === "notSaved") throw new Fail("MCP error -32001: connection dropped");
    r = tool("claude.ai Google Drive", "create_file", input);
    if (mode.unclearSave === true || mode.unclearSave === "true") throw new Fail("MCP error -32001: connection dropped");
    if (mode.unclearSave === "lost") return done(1);
  } catch (e){ ok = false; r = e.message; }
  log({kind: "call", server: "claude.ai Google Drive", tool: "create_file", swap: true, input: {...input, base64Content: input.base64Content ? input.base64Content.length + " chars" : undefined}, ok});
  await nap(mode.slowMs || 0);
  out({type: "user", message: {role: "user", content: [{type: "tool_result", tool_use_id: "tu1", is_error: !ok, content: typeof r === "string" ? r : JSON.stringify(r)}]}});
  out({type: "result", subtype: "success", is_error: false, result: "done"}); done();
}
function serve(){
  let buf = ""; process.stdin.setEncoding("utf8");
  const reply = (id, result) => out({jsonrpc: "2.0", id, result});
  process.stdin.on("data", d => {
    buf += d; let i;
    while ((i = buf.indexOf("\n")) >= 0){
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.method === "initialize") reply(m.id, {protocolVersion: "2025-06-18", capabilities: {tools: {}}, serverInfo: {name: "claude/tengu", version: "fake"}});
      else if (m.method === "tools/call"){ const ans = {content: [{type: "text", text: JSON.stringify(trigger(m.params && m.params.arguments || {}))}]}; setTimeout(() => reply(m.id, ans), mode.trigMs || 0); }
    }
  });
  process.stdin.on("end", () => done()); holdForever();
}
function trigger(a){
  const db = rd("routines.json", {triggers: []}); let t = db.triggers.find(x => x.id === a.trigger_id);
  const j = (status, v) => ({status, json: JSON.stringify(v)});
  if (mode.signedOut) return j(401, {error: {message: "not signed in"}});
  if (a.action === "list") return j(200, {data: db.triggers.map(x => ({...x, derived_state: {prompt: ((((x.job_config||{}).ccr||{}).events||[])[0]||{data:{message:{}}}).data.message.content}}))});
  if (a.action === "create"){
    if (a.body && a.body.enabled) return j(400, {error: {message: "a routine must be created switched off"}}); // as the stand-in in tests/browser-check.mjs
    db.triggers.push(t = {id: "trig_" + crypto.randomBytes(5).toString("hex"), created_at: new Date().toISOString(), mcp_connections: ["Google_Drive", "Gmail", "Google_Calendar", "Slack"].map(name => ({name, connector_uuid: "00000000-0000-4000-8000-" + name.length.toString().padStart(12, "0"), url: "https://example.com/mcp/" + name.toLowerCase(), permitted_tools: []})), ...a.body}); wr("routines.json", db); return j(200, {trigger: t}); }
  if (!t) return j(404, {error: {message: "not found"}});
  if (a.action === "update"){ Object.assign(t, a.body); wr("routines.json", db); }
  if (a.action === "run" && mode.runFail) return j(500, {error: {message: "server <b>busy</b>"}});
  if (a.action === "list_runs") return j(200, {data: (rd("runs.json", [])).filter(r => r.id === t.id)});
  if (a.action === "run") wr("runs.json", rd("runs.json", []).concat({id: t.id, created_at: new Date().toISOString(), url: "https://claude.ai/code/session_" + "a".repeat(20)}));
  if (a.action === "run") log({kind: "run", id: t.id});
  return j(200, {trigger: t});
}
main();
