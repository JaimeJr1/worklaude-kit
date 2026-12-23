// Calls the user's own Google Drive connection through their Claude Code, without the AI: each call is an "mcp_tool"
// hook on UserPromptSubmit, and a hook that only waits holds the run until every answer is in. Then the run is stopped.
// Proof for stage 1, not product code.
import {spawn} from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const win = process.platform === "win32";
export const SERVER = "claude.ai Google Drive";
export const lastRun = {};
export function claudeBin(){
  const home = os.homedir();
  const p = (win ? [home + "\\.local\\bin\\claude.exe"] : ["/opt/homebrew/bin/claude", home + "/.local/bin/claude", "/usr/local/bin/claude"]).find(x => fs.existsSync(x));
  if (!p) throw new Error("Claude Code isn't installed"); return p;
}
export function cleanEnv(env = process.env){
  const e = {...env}; for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]) delete e[k]; return e;
}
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
export function driveCalls(calls, {timeoutMs = 60000, env = process.env, killAfter = 0} = {}){
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wl-proof-")), file = path.join(dir, "settings.json");
  const hold = {type: "command", command: win ? "powershell -NoProfile -Command Start-Sleep 60" : "sleep 60"};
  fs.writeFileSync(file, JSON.stringify({hooks: {UserPromptSubmit: [{hooks: [hold, ...calls.map(c => ({type: "mcp_tool", server: SERVER, tool: c.tool, input: c.input}))]}]}}), {mode: 0o600});
  return new Promise((resolve, reject) => {
    const t = Date.now(), events = []; let buf = "", got = null, ai = false, why = "";
    const child = spawn(claudeBin(), ["-p", "--model", "haiku", "--output-format", "stream-json", "--verbose", "--include-hook-events", "--no-session-persistence", "--max-turns", "1", "--tools", "", "--settings", file, "--", "ok"], {cwd: dir, env: cleanEnv(env), stdio: ["ignore", "pipe", "pipe"], windowsHide: true});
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
