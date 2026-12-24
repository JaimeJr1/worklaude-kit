// Calls the user's own Google Drive connection through their Claude Code, without the AI: each call is an "mcp_tool"
// hook on UserPromptSubmit, and a hook that only waits holds the run until every answer is in. Then the run is stopped.
// Proof for stage 1, not product code.
import {spawn} from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {asciiJson} from "./parse.mjs";
const win = process.platform === "win32";
export const SERVER = "claude.ai Google Drive";
export const lastRun = {};
const CWD = () => { const d = path.join(os.tmpdir(), "wl-proof-cwd"); fs.mkdirSync(d, {recursive: true}); return d; }; // always the same one: Claude Code keeps a folder for each place it runs in
export function claudeBin(){
  const home = os.homedir();
  const p = (win ? [home + "\\.local\\bin\\claude.exe"] : ["/opt/homebrew/bin/claude", home + "/.local/bin/claude", "/usr/local/bin/claude"]).find(x => fs.existsSync(x));
  if (!p) throw new Error("Claude Code isn't installed"); return p;
}
export function cleanEnv(env = process.env){
  const e = {...env}; for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]) delete e[k];
  if (win) for (const k of Object.keys(e)) if (/^psmodulepath$/i.test(k)) delete e[k]; // left by PowerShell 7, it hides commands from the Windows PowerShell our hooks use
  return e;
}
// For every run that uses Drive: start only when the connections are up. Without this, Claude Code 2.1.357 ran the hooks
// after 0.2 s, before Drive was there, every single time (2.1.352 on a Mac didn't).
export const driveEnv = env => ({...cleanEnv(env), MCP_CONNECTION_NONBLOCKING: "0", MCP_CONNECT_TIMEOUT_MS: "20000"});
// Our calls are the last n hooks to start, in the order listed (seen, not documented, so callers check what they got).
// Null while one of them hasn't answered.
export function ourAnswers(events, n){
  const mine = events.filter(m => m.hook_event === "UserPromptSubmit"), done = new Map(mine.filter(m => m.subtype === "hook_response").map(m => [m.hook_id, m]));
  const out = mine.filter(m => m.subtype === "hook_started").slice(-n).map(m => done.get(m.hook_id));
  return out.length === n && out.every(Boolean) ? out : null;
}
export const idOf = v => (/\/d\/([A-Za-z0-9_-]+)/.exec(String(v && v.viewUrl || "")) || [])[1] || (v && v.id) || "";
export function tieAnswers(ids, answers){
  const map = new Map();
  for (let i = 0; i < ids.length; i++){
    const a = answers[i];
    if (!a || !a.ok) return {error: a ? a.error : "no answer"};
    if (idOf(a.value) !== ids[i]) return {error: "mixed answers"};
    map.set(ids[i], Buffer.from(String(a.value.fileContent ?? ""), "utf8"));
  }
  return {map};
}
// Claude Code can run our hooks before Drive has connected, most of all right after a new sign-in. Such a call never
// reached Drive, so asking again is safe, also for a save. Only the calls that got that answer are repeated.
export const notYet = a => !a.ok && /not connected/i.test(a.error);
export async function driveCalls(calls, opts = {}, once = callOnce, pause = 1000){
  const t = Date.now(), r = await once(calls, opts), answers = [...r.answers]; let ai = r.aiStarted, again = 0;
  for (; again < 5 && answers.some(notYet); again++){
    await new Promise(ok => setTimeout(ok, pause * (again + 1)));
    const left = answers.map((a, i) => notYet(a) ? i : -1).filter(i => i >= 0), more = await once(left.map(i => calls[i]), opts);
    left.forEach((i, k) => { answers[i] = more.answers[k]; }); ai ||= more.aiStarted;
  }
  const ms = Date.now() - t; Object.assign(lastRun, {ms, aiStarted: ai, again}); return {answers, ms, aiStarted: ai, again};
}
function callOnce(calls, {timeoutMs = 60000, env = process.env, killAfter = 0} = {}){
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wl-proof-")), file = path.join(dir, "settings.json");
  const hold = win ? {type: "command", shell: "powershell", command: "$p=(Get-CimInstance Win32_Process -Filter \"ProcessId=$PID\").ParentProcessId; foreach($i in 1..120){ if(-not (Get-Process -Id $p -ErrorAction SilentlyContinue)){break}; Start-Sleep -Milliseconds 500 }"} : {type: "command", command: "i=0; while [ $i -lt 300 ] && kill -0 $PPID 2>/dev/null; do sleep 0.2; i=$((i+1)); done"};
  fs.writeFileSync(file, JSON.stringify({hooks: {UserPromptSubmit: [{hooks: [hold, ...calls.map(c => ({type: "mcp_tool", server: SERVER, tool: c.tool, input: c.input}))]}]}}), {mode: 0o600});
  return new Promise((resolve, reject) => {
    const t = Date.now(), events = []; let buf = "", got = null, ai = false, why = "";
    const child = spawn(claudeBin(), ["-p", "--model", "haiku", "--output-format", "stream-json", "--verbose", "--include-hook-events", "--no-session-persistence", "--max-turns", "1", "--tools", "", "--settings", file, "--", "ok"], {cwd: CWD(), env: driveEnv(env), stdio: ["ignore", "pipe", "pipe"], windowsHide: true});
    const timer = setTimeout(() => { why = `no answer after ${timeoutMs} ms`; child.kill("SIGKILL"); }, timeoutMs);
    if (killAfter) setTimeout(() => { why = "cut short"; child.kill("SIGKILL"); }, killAfter);
    child.stderr.on("data", () => {});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", d => {
      buf += d; let i;
      while ((i = buf.indexOf("\n")) >= 0){
        let m = null; try { m = JSON.parse(buf.slice(0, i)); } catch {} buf = buf.slice(i + 1);
        if (!m) continue;
        if (m.type === "assistant") ai = true;
        if (m.hook_event) events.push(m);
        if (!got && events.filter(e => e.subtype === "hook_started" && e.hook_event === "UserPromptSubmit").length > calls.length && (got = ourAnswers(events, calls.length))) child.kill("SIGKILL");
      }
    });
    child.on("error", reject);
    child.on("close", code => {
      clearTimeout(timer); fs.rmSync(dir, {recursive: true, force: true});
      Object.assign(lastRun, {ms: Date.now() - t, aiStarted: ai});
      if (!got) return reject(new Error(why || `Claude Code stopped (${code})`));
      const answers = got.map(m => {
        if (m.outcome !== "success") return {ok: false, error: String(m.stderr || m.output || "failed").slice(0, 200)};
        const text = String(m.output || "").trim(); if (!text) return {ok: true, value: {}};
        try { return {ok: true, value: JSON.parse(text)}; } catch { return {ok: false, error: "not JSON, " + text.length + " characters"}; }
      });
      resolve({answers, ms: lastRun.ms, aiStarted: ai});
    });
  });
}
export async function readFiles(ids){
  const r = await driveCalls(ids.map(fileId => ({tool: "read_file_content", input: {fileId}}))), t = tieAnswers(ids, r.answers);
  if (t.error) throw new Error(t.error); return t.map;
}
// Always base64: Claude Code replaces ${...} in what a hook passes on, and base64 can't contain it.
const createInput = ({title, parentId, mime, data, convert = false}) => ({title, parentId, contentMimeType: mime, ...(convert ? {} : {disableConversionToGoogleType: true}), base64Content: data.toString("base64")});

export const DIRECT_MAX = 1024 * 1024; // more than this and Claude Code stops: use the other way
export async function saveFile(f){
  if (f.data.length > DIRECT_MAX + 4096 || /\$\{/.test(f.title)) return saveBySwap(f);
  const {answers: [a]} = await driveCalls([{tool: "create_file", input: createInput(f)}], {killAfter: f.killAfter, timeoutMs: 120000});
  if (!a.ok) throw new Error(a.error);
  if (!a.value.id || a.value.title !== f.title) throw new Error("no file came back"); return {id: a.value.id};
}
// The way back: the AI calls the tool with a marker, and a hook puts the real content in before the tool runs.
export function saveBySwap(f){
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wl-proof-")), T = "mcp__claude_ai_Google_Drive__create_file", ans = path.join(dir, "answer.json"), file = path.join(dir, "settings.json");
  fs.writeFileSync(ans, asciiJson({hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: createInput(f)}}), {mode: 0o600});
  fs.writeFileSync(file, JSON.stringify({hooks: {PreToolUse: [{matcher: T, hooks: [win ? {type: "command", shell: "powershell", command: `[Console]::Out.Write([IO.File]::ReadAllText('${ans.replace(/'/g, "''")}'))`} : {type: "command", command: `cat '${ans}'`}]}]}}), {mode: 0o600});
  return new Promise((resolve, reject) => {
    const t = Date.now(); let out = "";
    const child = spawn(claudeBin(), ["-p", "--model", "haiku", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--max-turns", "4", "--permission-mode", "dontAsk", "--tools", "ToolSearch", "--allowedTools", "ToolSearch," + T, "--settings", file, "--", 'Call the Google Drive create_file tool exactly once with title "@@1". Then reply only: done.'], {cwd: CWD(), env: driveEnv(), stdio: ["ignore", "pipe", "ignore"], windowsHide: true});
    const timer = setTimeout(() => child.kill("SIGKILL"), 120000);
    child.stdout.setEncoding("utf8"); child.stdout.on("data", d => out += d); child.on("error", reject);
    child.on("close", () => {
      clearTimeout(timer); fs.rmSync(dir, {recursive: true, force: true}); Object.assign(lastRun, {ms: Date.now() - t, aiStarted: true});
      const said = [];
      for (const l of out.split("\n")){ let m; try { m = JSON.parse(l); } catch { continue; }
        for (const x of m.type === "user" && Array.isArray(m.message.content) ? m.message.content : []) if (x.type === "tool_result"){ const s = typeof x.content === "string" ? x.content : (x.content || []).map(y => y.text || "").join(""); try { const v = JSON.parse(s); if (v.id && v.title === f.title) return resolve({id: v.id}); } catch {} if (s) said.push(s.slice(0, 120)); } }
      reject(new Error("not saved: " + said.join(" / ")));
    });
  });
}
// The exact bytes: Drive's download, called the ordinary way. Claude Code puts the file on this computer and says where.
export function readExact(id){
  const T = "mcp__claude_ai_Google_Drive__download_file_content", root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects") + path.sep;
  return new Promise((resolve, reject) => {
    let buf = "", bytes = null, said = "";
    const child = spawn(claudeBin(), ["-p", "--model", "haiku", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--max-turns", "4", "--permission-mode", "dontAsk", "--tools", "ToolSearch", "--allowedTools", "ToolSearch," + T, "--", `Call the Google Drive download_file_content tool exactly once with fileId ${id}. Then reply only: done.`], {cwd: CWD(), env: driveEnv(), stdio: ["ignore", "pipe", "ignore"], windowsHide: true});
    const timer = setTimeout(() => child.kill("SIGKILL"), 120000);
    child.on("error", reject); child.stdout.setEncoding("utf8");
    child.stdout.on("data", d => {
      buf += d; let i;
      while ((i = buf.indexOf("\n")) >= 0){
        let m = null; try { m = JSON.parse(buf.slice(0, i)); } catch {} buf = buf.slice(i + 1);
        if (bytes || !m || m.type !== "user" || !Array.isArray(m.message.content)) continue;
        const text = m.message.content.filter(x => x.type === "tool_result").map(x => typeof x.content === "string" ? x.content : (x.content || []).map(y => y.text || "").join("\n")).join("\n");
        const at = /saved to (.+?[\\/]tool-results[\\/][^\s"]+)/.exec(text); said += text.slice(0, 160);
        if (at && text.includes(id) && path.resolve(at[1]).startsWith(root)) try { bytes = fs.readFileSync(at[1]); child.kill("SIGTERM"); } catch (e){ said += e.code; } // read now: Claude Code removes it when the run ends
      }
    });
    child.on("close", () => { clearTimeout(timer); bytes ? resolve(bytes) : reject(new Error("no download: " + said.slice(0, 200))); });
  });
}
