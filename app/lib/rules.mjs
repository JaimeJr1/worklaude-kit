// What the page may ask the computer to do. Pure checks: each takes what the page gave and returns the CHECKED value
// (callers use that, never the original) or throws WlError("not_allowed"). Lists of what is allowed, never of what is
// forbidden; anything not on a list is refused. Messages never repeat what was given (it may be a stranger's text).
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import {WlError, dataDir} from "./common.mjs";

const no = m => { throw new WlError("not_allowed", m || "That isn't allowed."); };
const str = v => typeof v === "string";
const CTRL = /[\u0000-\u001f\u007f]/;

// ---- claude -------------------------------------------------------------------------------------------------------
const SID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/; // never starts with - (would read as a flag)
const oneOf = (...l) => v => l.includes(v);
const EDIT = /^Edit\(\.\/[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*\)$/; // one exact file inside the run's folder, never a folder
// Claude in Chrome's tools, one by one. The whole server name, and the five that read the page's scripts, console, network or make files, are never allowed.
const CHROME = "mcp__claude-in-chrome__";
const CHROME_OK = ["tabs_context_mcp", "tabs_create_mcp", "tabs_close_mcp", "navigate", "computer", "find", "read_page", "get_page_text", "form_input", "file_upload", "browser_batch", "list_connected_browsers", "select_browser", "switch_browser"];
const CHROME_NO = ["javascript_tool", "upload_image", "gif_creator", "read_console_messages", "read_network_requests"];
const BUILTIN = new Set(["Read", "Edit", "Write", "WebSearch", "Skill"]);
const allowOk = t => t === "Read(./**)" || t === "WebSearch" || t === "Skill" || EDIT.test(t) || (t.startsWith(CHROME) && CHROME_OK.includes(t.slice(CHROME.length)));
const DENY_TOOLS = new Set(["Bash", "NotebookEdit", "WebFetch", "WebSearch", "RemoteTrigger", "Skill", "Task", "Agent", "PowerShell", "Read", "Write", "Edit", "Glob", "Grep", "mcp__claude-in-chrome",
  ...CHROME_OK.concat(CHROME_NO).map(n => CHROME + n)]);
const list = (ok, max) => v => { const l = v.split(","); return l.length <= max && l.every(ok); };
// --tools: which built-in tools exist at all. Skill and WebSearch only alone: never next to file access.
const toolsOk = v => { const l = v.split(","); return l.length <= 3 && new Set(l).size === l.length && l.every(x => BUILTIN.has(x)) && (l.length === 1 || !l.some(x => x === "Skill" || x === "WebSearch")); };
const FLAGS = new Map([ // flag -> null (no value) or a check of the value that follows it as its own argument
  ["--chrome", null], ["--verbose", null], ["--strict-mcp-config", null],
  ["--resume", v => SID.test(v)], ["--cloud", v => SID.test(v)],
  ["--model", oneOf("sonnet", "haiku")], ["--output-format", oneOf("json", "stream-json")],
  ["--max-turns", v => /^[1-9]\d?$/.test(v)], ["--permission-mode", oneOf("dontAsk")],
  ["--tools", toolsOk],
  ["--allowedTools", list(allowOk, 30)],
  ["--disallowedTools", list(t => DENY_TOOLS.has(t), 40)],
  ["--reach-upload", v => /^[1-9]\d{0,11}$/.test(v)], // the app's own, never Claude Code's: the tab whose hidden upload box the one fixed script of reach.mjs may reach (computer.mjs swaps it for --settings)
]);
// The run that may use that script: it may read its job's folder (file_upload only takes files the run can read, tried 2026-12-26), change nothing, and use only these tools of Chrome. A page of strangers' text is open
// in it, so the page has no say in the list. browser_batch stays out: a script inside a batch goes past the lock.
const REACH_OK = ["tabs_context_mcp", "find", "read_page", "file_upload", "list_connected_browsers", "select_browser"];
const LITERALS = ["--tools=", "--setting-sources="]; // the only flags that carry their value in the same word
// Shapes: `auth status`, `mcp serve`, or `-p <flags> -- <one text>`. Flags once each, values exact, no --flag=value
// (the exceptions are the two literals above), and the text is always the single argument after `--`.
// A -p run is an allowlist: none of the person's settings (--setting-sources=), only the tools it names, and it never asks for permission.
// A cloud run only talks to the cloud and keeps the person's user settings, as it needs the login.
export function claudeArgs(args){
  if (!Array.isArray(args) || args.length > 40 || args.some(a => !str(a) || a.includes("\0"))) no("Claude Code can't be started like that.");
  if (args.length === 2 && args[0] === "auth" && args[1] === "status") return ["auth", "status"];
  if (args.length === 2 && args[0] === "mcp" && args[1] === "serve") return ["mcp", "serve"];
  if (args[0] !== "-p") no("Claude Code can't be started like that.");
  const flags = [], seen = new Set(), val = new Map(); let i = 1;
  for (; i < args.length && args[i] !== "--"; i++){
    const a = args[i];
    if (seen.has(a)) no("An option was given twice.");
    if (LITERALS.includes(a)){ seen.add(a); flags.push(a); continue; }
    const check = FLAGS.get(a);
    if (check === undefined) no("That option isn't allowed.");
    seen.add(a); flags.push(a);
    if (check){ const v = args[++i]; if (!str(v) || !check(v)) no("That option's value isn't allowed."); val.set(a, v); flags.push(v); }
  }
  if (args[i] !== "--" || args.length !== i + 2) no("The message has to follow -- as one piece of text.");
  const text = args[i + 1];
  if (seen.has("--cloud")){ // nothing here but the cloud session, its answer format and its size
    if (flags.some(f => LITERALS.includes(f)) || ["--reach-upload", "--tools", "--allowedTools", "--disallowedTools", "--chrome", "--resume", "--permission-mode", "--strict-mcp-config"].some(f => seen.has(f))) no("That option isn't allowed.");
    return ["-p", "--setting-sources", "user", ...flags, "--", text];
  }
  if (seen.has("--reach-upload")){ // always the same start: it carries on the run that filled the form, with the lists below
    if (!seen.has("--resume") || [...seen].some(f => !["--reach-upload", "--resume", "--chrome", "--output-format", "--tools=", "--setting-sources=", "--strict-mcp-config", "--permission-mode"].includes(f))) no("That option isn't allowed.");
    return ["-p", "--setting-sources=", "--resume", val.get("--resume"), "--chrome", "--output-format", "json", "--strict-mcp-config", "--permission-mode", "dontAsk", "--max-turns", "20", "--tools", "Read", "--reach-upload", val.get("--reach-upload"),
      "--allowedTools", ["Read(./**)", ...REACH_OK.map(n => CHROME + n)].join(","), "--disallowedTools", ["Bash", "PowerShell", ...CHROME_OK.concat(CHROME_NO).filter(n => n !== "javascript_tool" && !REACH_OK.includes(n)).map(n => CHROME + n)].join(","), "--", text];
  }
  if (seen.has("--tools=") === seen.has("--tools")) no("Say which tools the run has."); // exactly one of the two
  const tools = seen.has("--tools") ? val.get("--tools").split(",") : [];
  if (seen.has("--allowedTools")){
    for (const t of val.get("--allowedTools").split(",")){
      if (t.startsWith(CHROME)){ if (!seen.has("--chrome")) no("That tool needs Chrome."); }
      else if (!tools.includes(t.startsWith("Edit(") ? "Edit" : t.startsWith("Read(") ? "Read" : t)) no("That tool isn't one the run has.");
    }
  }
  const out = ["-p", "--setting-sources=", ...flags.filter(f => f !== "--setting-sources=")];
  if (!seen.has("--strict-mcp-config")) out.push("--strict-mcp-config");
  if (!seen.has("--permission-mode")) out.push("--permission-mode", "dontAsk");
  if (!seen.has("--tools=")){ // the person's own settings may allow Bash and PowerShell everywhere: switch them off here
    const at = out.indexOf("--disallowedTools");
    if (at < 0) out.push("--disallowedTools", "Bash,PowerShell");
    else { const have = out[at + 1].split(","); out[at + 1] = [...have, ...["Bash", "PowerShell"].filter(t => !have.includes(t))].join(","); }
  }
  return [...out, "--", text];
}

// ---- the lines written to `claude mcp serve` -----------------------------------------------------------------------
// That server offers every Claude Code tool to whoever writes to it, so each line is parsed strictly (duplicate keys
// and anything but one object are refused), checked against what the page sends today, and written again from the
// parsed value.
const LIT = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y, STR = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
function parseStrict(s){
  let i = 0;
  const bad = () => no("That message isn't allowed.");
  const ws = () => { while (i < s.length && " \t\n\r".includes(s[i])) i++; };
  const value = d => {
    if (d > 20) bad();
    ws(); const c = s[i];
    if (c === "{"){
      i++; const o = Object.create(null); ws();
      if (s[i] === "}"){ i++; return o; }
      for (;;){
        ws(); if (s[i] !== '"') bad();
        const k = string(); if (k === "__proto__" || k in o) bad();
        ws(); if (s[i++] !== ":") bad();
        o[k] = value(d + 1); ws();
        if (s[i] === ","){ i++; continue; }
        if (s[i++] === "}") return o;
        bad();
      }
    }
    if (c === "["){
      i++; const a = []; ws();
      if (s[i] === "]"){ i++; return a; }
      for (;;){ a.push(value(d + 1)); ws(); if (s[i] === ","){ i++; continue; } if (s[i++] === "]") return a; bad(); }
    }
    if (c === '"') return string();
    LIT.lastIndex = i; const m = LIT.exec(s);
    if (!m) bad();
    i += m[0].length; return JSON.parse(m[0]);
  };
  const string = () => {
    STR.lastIndex = i; const m = STR.exec(s);
    if (!m) bad();
    i += m[0].length; return JSON.parse(m[0]);
  };
  const v = value(0); ws(); if (i !== s.length) bad(); return v;
}
const plain = v => v !== null && typeof v === "object" && !Array.isArray(v);
const only = (o, keys) => plain(o) && Object.keys(o).every(k => keys.includes(k));
const ACTIONS = ["list", "get", "create", "update", "run", "list_runs"]; // list_runs: src/js/08-runs.js sends {action, trigger_id}
const TRIG = /^trig_[A-Za-z0-9]{1,64}$/;
const NAME = /^[A-Za-z0-9._ -]{1,64}$/;
// What the page sends about a routine: these keys and no others, and a new one is off, in the cloud, with the tools setup gives it.
const ROUTINE_TOOLS = new Set(["Bash", "Read", "Write", "Edit", "Glob", "Grep", "WebSearch", "WebFetch"]); // src/js/16-wizard-logic.js
const CONN_KEYS = ["connector_uuid", "name", "permitted_tools", "tool_policy_overrides", "clear_tool_policy_overrides", "transport_type", "url"];
const CONN_NAMES = ["googledrive", "gmail", "googlecalendar"];
const TOOL_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,99}$/;
// Strings at most 500 characters, lists at most 60 items, nothing nested deeper than 4 levels.
function small(v, d = 0){
  if (str(v)) return v.length <= 500;
  if (v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return true;
  if (d >= 4) return false;
  if (Array.isArray(v)) return v.length <= 60 && v.every(x => small(x, d + 1));
  return plain(v) && Object.keys(v).length <= 60 && Object.entries(v).every(([k, x]) => k.length <= 500 && small(x, d + 1));
}
// Which connectors the daily search may use: Drive, Gmail and Calendar, each once, with a public https address.
function connections(a){
  if (!Array.isArray(a) || a.length < 1 || a.length > 3) return false;
  const names = new Set();
  for (const c of a){
    if (!only(c, CONN_KEYS) || !["connector_uuid", "name", "url"].every(k => str(c[k]) && c[k])) return false;
    if (!Object.values(c).every(v => small(v))) return false;
    try { parseHttps(c.url, false); } catch { return false; }
    const n = c.name.replace(/[^\p{L}]/gu, "").toLowerCase();
    if (!CONN_NAMES.includes(n) || names.has(n)) return false;
    names.add(n);
  }
  return true;
}
function routineBody(b, act){
  if (!only(b, ["name", "cron_expression", "enabled", "job_config", "mcp_connections"]) || !Object.keys(b).length) return false;
  if ("name" in b && !(str(b.name) && b.name.length <= 200)) return false;
  if ("cron_expression" in b && !(str(b.cron_expression) && b.cron_expression.length <= 200)) return false;
  if ("enabled" in b && typeof b.enabled !== "boolean") return false;
  if ("job_config" in b && !(only(b.job_config, ["ccr"]) && plain(b.job_config.ccr))) return false;
  if (act === "update"){ // an older shortlist's steps: the rest goes back as Claude gave it
    if ("mcp_connections" in b && !connections(b.mcp_connections)) return false;
    const sc = b.job_config && b.job_config.ccr.session_context;
    if (plain(sc) && "disallowed_tools" in sc && !(Array.isArray(sc.disallowed_tools) && sc.disallowed_tools.length <= 120 && sc.disallowed_tools.every(t => str(t) && TOOL_NAME.test(t)))) return false;
    return true;
  }
  if ("mcp_connections" in b) return false; // a new routine never gets connectors
  const c = b.job_config && b.job_config.ccr, s = c && c.session_context, ev = c && c.events;
  return b.enabled === false && !!c && only(c, ["environment_id", "session_context", "events"]) && only(s, ["model", "allowed_tools"])
    && Array.isArray(s.allowed_tools) && s.allowed_tools.every(t => ROUTINE_TOOLS.has(t)) && Array.isArray(ev) && ev.length === 1;
}
export function mcpLine(line){
  if (!str(line) || line.length > 2e6 || CTRL.test(line.replace(/[\t\r\n]/g, ""))) no("That message isn't allowed.");
  let m; try { m = parseStrict(line); } catch { no("That message isn't allowed."); }
  if (!only(m, ["jsonrpc", "id", "method", "params"]) || m.jsonrpc !== "2.0") no("That message isn't allowed.");
  const idOk = Number.isSafeInteger(m.id) && m.id >= 0;
  if (m.method === "notifications/initialized"){
    if ("id" in m || (m.params !== undefined && !(only(m.params, []) ))) no("That message isn't allowed.");
    return JSON.stringify({jsonrpc: "2.0", method: "notifications/initialized"});
  }
  if (!idOk) no("That message isn't allowed.");
  if (m.method === "initialize"){
    const p = m.params;
    if (!only(p, ["protocolVersion", "capabilities", "clientInfo"]) || !/^\d{4}-\d{2}-\d{2}$/.test(p.protocolVersion) || !only(p.capabilities, [])
      || !only(p.clientInfo, ["name", "version"]) || !NAME.test(p.clientInfo.name) || !NAME.test(p.clientInfo.version)) no("That message isn't allowed.");
    return JSON.stringify({jsonrpc: "2.0", id: m.id, method: "initialize", params: {protocolVersion: p.protocolVersion, capabilities: {}, clientInfo: {name: p.clientInfo.name, version: p.clientInfo.version}}});
  }
  if (m.method === "tools/call"){
    const p = m.params;
    if (!only(p, ["name", "arguments"]) || p.name !== "RemoteTrigger" || !only(p.arguments, ["action", "trigger_id", "body"])) no("That message isn't allowed.");
    const a = p.arguments, act = a.action, needId = ["get", "update", "run", "list_runs"].includes(act), needBody = act === "create" || act === "update";
    if (!ACTIONS.includes(act)) no("That message isn't allowed.");
    if (needId !== ("trigger_id" in a) || (needId && !(str(a.trigger_id) && TRIG.test(a.trigger_id)))) no("That message isn't allowed.");
    if (needBody !== ("body" in a) || (needBody && !plain(a.body))) no("That message isn't allowed.");
    if (needBody && !routineBody(a.body, act)) no("That message isn't allowed.");
    const arguments_ = {action: act}; if (needId) arguments_.trigger_id = a.trigger_id; if (needBody) arguments_.body = a.body;
    return JSON.stringify({jsonrpc: "2.0", id: m.id, method: "tools/call", params: {name: "RemoteTrigger", arguments: arguments_}});
  }
  return no("That message isn't allowed.");
}

// ---- addresses ----------------------------------------------------------------------------------------------------
// A public web address on the default port, no login in it, and a real DNS name: no IP in any spelling (the URL
// parser turns 2130706433 or 0x7f.1 into dotted form, which has a numeric last label), no single-word or home-network name.
function parseHttps(raw, strict){
  if (!str(raw) || !raw || raw.length > 4096 || /[\s\u0000-\u001f\u007f\\]/.test(raw) || (strict && /["'<>`^{|}]/.test(raw))) no("That address isn't allowed.");
  if (!/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(raw)) no("That address isn't allowed."); // https only; "@" before the first "/" would be a login
  let u; try { u = new URL(raw); } catch { no("That address isn't allowed."); }
  const h = u.hostname;
  if (u.protocol !== "https:" || u.username || u.password || u.port || !h || h.length > 253) no("That address isn't allowed.");
  const labels = h.split(".");
  if (labels.length < 2 || !labels.every(l => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) || !/[a-z]/.test(labels.at(-1)) || /\d+\.\d+\.\d+\.\d+/.test(h)
    || /(^|\.)(localhost|local|localdomain|internal|lan|home|corp|intranet|private|arpa|onion)$/.test(h)) no("That address isn't allowed.");
  return u;
}
export const link = raw => parseHttps(raw, true).href;
export const chromeLink = raw => raw === "" ? "" : link(raw);
export const logoDomain = d => (str(d) && d.length <= 253 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) ? d : no("That isn't a domain.");

export const APP_NAME = "Workamigo"; // the name people read, as in main.mjs
// The two notifications the page may ask for, each with a fixed text and a whole number: "found" (0 to 99) and "needs" (1 to 99:
// a job needs the person). Nothing the page sends ever becomes text; exactly two arguments, nothing else.
export function notifyArgs(kind, n, ...extra){
  const whole = typeof n === "number" && Number.isInteger(n) && !Object.is(n, -0) && n <= 99;
  if (extra.length || !whole || !(kind === "found" ? n >= 0 : kind === "needs" ? n >= 1 : false)) no("That notification isn't allowed.");
  if (kind === "needs") return {title: n === 1 ? "1 job needs you" : n + " jobs need you", body: "Open " + APP_NAME + " to see " + (n === 1 ? "it." : "them.")};
  return {title: "Your first internships are here", body: n === 0 ? "Open the app to see them." : n === 1 ? "1 internship fits you. Open the app to see it." : n + " internships fit you. Open the app to see them."};
}

// The only curl the page runs (src/js/04-job-links.js): one https address, one request. curl follows no redirect (the page
// asks again for each one, so every stop comes through here), and -g keeps [ ] { } in the address from becoming many requests.
const CURL_FIXED = ["-g", "-s", "-m", "15", "--proto", "=https", "-A", "Mozilla/5.0", "-w", "\\n%{http_code} %{redirect_url}"];
export function curlArgs(args){
  if (!Array.isArray(args) || args.length !== CURL_FIXED.length + 1 || CURL_FIXED.some((x, i) => args[i] !== x)) no("That check isn't allowed.");
  const raw = args[CURL_FIXED.length];
  if (!str(raw) || raw.length > 2000) no("That check isn't allowed.");
  return [...CURL_FIXED, parseHttps(raw, false).href];
}
// An address in somebody's home or office network, or this computer itself. Anything that isn't plainly public counts as one.
const PRIVATE = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) PRIVATE.addSubnet(a, n, "ipv4");
for (const [a, n] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8]]) PRIVATE.addSubnet(a, n, "ipv6");
export function publicAddress(ip){
  const s = String(ip).split("%")[0], kind = net.isIP(s); if (!kind) return false;
  if (kind === 4) return !PRIVATE.check(s, "ipv4");
  const inside = /^(?:::ffff:|64:ff9b::)(.+)$/i.exec(s); // an IPv4 address written as IPv6
  if (inside){
    let v4 = inside[1]; const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(v4);
    if (hex){ const [a, b] = [parseInt(hex[1], 16), parseInt(hex[2], 16)]; v4 = [a >> 8, a & 255, b >> 8, b & 255].join("."); }
    return net.isIP(v4) === 4 && !PRIVATE.check(v4, "ipv4");
  }
  return !PRIVATE.check(s, "ipv6");
}

// ---- files --------------------------------------------------------------------------------------------------------
const win = () => process.platform === "win32";
const fold = p => win() ? p.toLowerCase() : p;
const within = (p, base) => fold(p) === fold(base) || fold(p).startsWith(fold(base.endsWith(path.sep) ? base : base + path.sep));
// The real location: links followed for the part that exists, the rest added on. A link that leads nowhere is refused.
function real(p){
  let cur = p; const rest = [];
  for (;;){
    try { const r = fs.realpathSync.native(cur); return rest.length ? path.join(r, ...rest.reverse()) : r; }
    catch (e){
      if (e && e.code !== "ENOENT") no("That place isn't allowed.");
      let there = false; try { fs.lstatSync(cur); there = true; } catch {}
      if (there) no("That place isn't allowed."); // a link with nothing at its end
      const up = path.dirname(cur); if (up === cur) no("That place isn't allowed.");
      rest.push(path.basename(cur)); cur = up;
    }
  }
}
const OPEN_EXT = new Set(["pdf", "docx", "txt", "md"]); // a CV or a letter; never html: a browser would run what is in it
const RUNNABLE = new Set(["app", "command", "exe", "bat", "cmd", "com", "lnk", "scr", "msi", "js", "jse", "vbs", "vbe", "wsf", "ps1", "sh", "jar", "url", "pif", "reg", "dll", "py", "dmg", "pkg", "appref-ms", "scpt", "workflow", "action", "terminal"]);
const HOWS = new Set(["read", "write", "list", "exists", "mkdir", "rm", "open", "cwd"]);
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
// how: read | write | list | exists | mkdir | rm | open | cwd. Returns the real path to use.
export function filePath(p, how, {home, tmp, settings} = {}){
  if (!HOWS.has(how) || !str(p) || !p || p.length > 4096 || CTRL.test(p)) no("That place isn't allowed.");
  let x = p;
  if (x[0] === "~"){ if (!/^~[\\/]/.test(x) || !home) no("That place isn't allowed."); x = home + path.sep + x.slice(2); }
  if (/^[\\/]{2}/.test(x) || (!win() && x.includes("\\")) || x.split(/[\\/]/).includes("..")) no("That place isn't allowed."); // network paths, links up the tree
  if (win() && (/:/.test(x.replace(/^[A-Za-z]:/, "")) || x.split(/[\\/]/).some(s => /[ .]$/.test(s) || RESERVED.test(s)))) no("That place isn't allowed.");
  if (!path.isAbsolute(x)) no("That place isn't allowed.");
  const r = real(path.resolve(x)), name = path.basename(r);
  const homeBase = home ? real(path.join(home, dataDir(home))) : "";
  let ok = false, canRm = true, canWrite = true;
  let inside = ""; // the allowed folder this path is in, when it is one of the two
  if (homeBase && within(r, homeBase)){ ok = true; inside = homeBase; if (fold(r) === fold(homeBase)) canRm = false; }
  if (!ok && tmp){
    const tb = real(tmp);
    if (fold(r) !== fold(tb) && within(r, tb) && fold(r.slice(tb.length + 1)).split(path.sep)[0].startsWith("workamigo-")){ ok = true; inside = path.join(tb, r.slice(tb.length + 1).split(path.sep)[0]); }
  }
  if (!ok && settings){ // what the person picked, and its neighbours
    const s = settings.get() || {}; const own = f => { // a picked path, expanded and real
      if (!str(f) || !f) return null;
      let y = f; if (y[0] === "~"){ if (!/^~[\\/]/.test(y) || !home) return null; y = home + path.sep + y.slice(2); }
      return path.isAbsolute(y) && !CTRL.test(y) && !y.split(/[\\/]/).includes("..") ? path.resolve(y) : null;
    };
    const log = own(s.applicationsCsv), notes = own(s.notesFile);
    if (notes && fold(r) === fold(real(notes))) { ok = true; canWrite = false; canRm = false; }
    if (!ok && log){
      const dir = real(path.dirname(log)), base = path.basename(log), at = n => path.join(dir, n);
      const exact = [real(log), at("outreach.csv"), at("outreach_messages.md"), at("job_dislikes.md")];
      const backup = /\.csv$/i.test(base) ? new RegExp("^" + base.slice(0, -4).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\.backup-\\d{4}-\\d{2}-\\d{2}-feed\\.csv$") : null;
      const photos = at("outreach_photos");
      if (exact.some(e => fold(e) === fold(r)) || (backup && fold(path.dirname(r)) === fold(dir) && backup.test(name))){ ok = true; canRm = false; }
      else if (fold(r) === fold(photos)){ if (!["list", "exists", "mkdir"].includes(how)) no("That place isn't allowed."); ok = true; }
      else if (fold(path.dirname(r)) === fold(photos) && /^[^\\/]+\.jpe?g$/i.test(name) && !/^\./.test(name)) ok = true;
      else if (fold(r) === fold(dir)){ if (how !== "mkdir") no("That place isn't allowed."); ok = true; } // the log's own folder: only made if it is gone
    }
  }
  if (!ok) no("That place isn't allowed.");
  if (inside && (how === "write" || how === "mkdir" || how === "rm")){ // Claude Code reads settings, hooks and instructions from such names in its folder
    for (const part of r.slice(inside.length).split(/[\\/]/).filter(Boolean)){
      const l = part.toLowerCase();
      if (l.startsWith(".") || ["claude.md", "claude.local.md", "agents.md"].includes(l) || (win() && /~\d/.test(part))) no("That name isn't allowed.");
    }
  }
  if (how === "rm" && !canRm) no("That can't be removed.");
  if ((how === "write" || how === "mkdir" || how === "rm") && !canWrite) no("That place can't be changed.");
  if (how === "open"){
    const parts = name.split("."), ext = parts.length > 1 ? parts.at(-1).toLowerCase() : "";
    let st; try { st = fs.statSync(r); } catch { no("That file isn't allowed."); }
    if (!st.isFile() || !parts[0] || !OPEN_EXT.has(ext) || /[ .]$/.test(name) || parts.slice(1).some(s => RUNNABLE.has(s.toLowerCase()))) no("That file isn't allowed.");
  }
  if (how === "cwd"){
    let st; try { st = fs.statSync(r); } catch { no("That place isn't allowed."); } if (!st.isDirectory()) no("That place isn't allowed.");
    for (let d = r; inside && within(d, inside); d = path.dirname(d)){ // Claude Code would obey these files, so it doesn't start beside them
      let names = []; try { names = fs.readdirSync(d); } catch {}
      const bad = names.find(n => [".claude", ".mcp.json", "claude.md", "claude.local.md", "agents.md"].includes(n.toLowerCase()));
      if (bad) throw new WlError("unsafe_folder", `Claude Code can't start in a folder that holds "${bad}". Remove it, then try again.`);
      if (fold(d) === fold(inside)) break;
    }
  }
  return r;
}

// The resume the person drags out of the window into a form: one existing PDF, directly inside one job's folder,
// <data folder>/packets/<job>/<file>.pdf. No link anywhere on the way (the person's own, a stranger's text may have named it).
export function dragArgs(p, {home} = {}){
  if (!str(p) || !home || !path.isAbsolute(p)) no("That file can't be dragged.");
  const r = filePath(p, "open", {home}), base = real(path.join(home, dataDir(home))); // the same checks as opening: data folder, no .., no UNC, no streams
  const parts = fold(r).startsWith(fold(base + path.sep)) ? r.slice(base.length + 1).split(path.sep) : [];
  if (parts.length !== 3 || fold(parts[0]) !== "packets" || path.extname(r).toLowerCase() !== ".pdf") no("That file can't be dragged.");
  const given = path.resolve(p);
  try { for (const d of [given, path.dirname(given), path.dirname(path.dirname(given))]) if (fs.lstatSync(d).isSymbolicLink()) no("That file can't be dragged."); } catch (e){ if (e instanceof WlError) throw e; no("That file can't be dragged."); }
  const st = fs.lstatSync(r); if (!st.isFile() || st.nlink > 1) no("That file can't be dragged.");
  const five = Buffer.alloc(5), fd = fs.openSync(r, "r"); try { fs.readSync(fd, five, 0, 5, 0); } finally { fs.closeSync(fd); }
  if (five.toString("latin1") !== "%PDF-") no("That file can't be dragged."); // the notes copied to a name ending in .pdf
  return r;
}

// What Chrome prints, made harmless: the first lines switch off scripts, frames, pictures from elsewhere and every
// address, whatever the rest says. Same as printSafe in src/js/06-upgrade-chrome.js; here it holds even if the page is not to be trusted.
const PRINT_HEAD = `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">\n`;
export const printSafe = html => PRINT_HEAD + String(html).replace(/^\uFEFF/, "").replace(/http-equiv/gi, "data-off").replace(/<link/gi, "<x-link");

// ---- Chrome: only the PDF print the page runs (toPdf in src/js/06-upgrade-chrome.js) --------------------------------
export function chromeArgs(args, home){
  const ctx = {home};
  if (!home || !Array.isArray(args) || args.length !== 8 || args.some(a => !str(a) || a.includes("\0"))) no("Chrome can't be started like that.");
  ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check"].forEach((f, i) => { if (args[i] !== f) no("Chrome can't be started like that."); });
  const [pre1, pre2, pre3] = ["--user-data-dir=", "--print-to-pdf=", "file://"];
  if (!args[4].startsWith(pre1) || args[5] !== "--no-pdf-header-footer" || !args[6].startsWith(pre2) || !args[7].startsWith(pre3)) no("Chrome can't be started like that.");
  const profile = real(path.join(home, dataDir(home), "chrome-pdf")), given = args[4].slice(pre1.length);
  if (!path.isAbsolute(given) || given.split(/[\\/]/).includes("..") || fold(real(path.resolve(given))) !== fold(profile)) no("Chrome can't be started like that.");
  const pdf = filePath(args[6].slice(pre2.length), "write", ctx);
  if (!/\.pdf$/i.test(pdf)) no("Chrome can't be started like that.");
  let u = args[7].slice(pre3.length);
  if (/[?#]/.test(u)) no("Chrome can't be started like that.");
  try { u = decodeURI(u); } catch { no("Chrome can't be started like that."); }
  if (/^\/[A-Za-z]:\//.test(u)) u = u.slice(1);
  const html = filePath(u, "read", ctx);
  if (!/\.html$/i.test(html)) no("Chrome can't be started like that.");
  const f = html.replace(/\\/g, "/");
  return [...args.slice(0, 4), pre1 + profile, "--no-pdf-header-footer", pre2 + pdf, "file://" + (f.startsWith("/") ? "" : "/") + encodeURI(f)];
}
