// Asks for the list of routines the way the page does (RemoteTrigger through `claude mcp serve`, no AI), and gives back
// only how many there are. It never changes one. node proof/windows/routines.mjs   with the sign-in of this computer.
import {spawn} from "node:child_process"; import os from "node:os"; import path from "node:path"; import {claudeBin, cleanEnv} from "../drive.mjs";
export function countRoutines(env = process.env){
  return new Promise((resolve, reject) => {
    const c = spawn(claudeBin(), ["mcp", "serve"], {cwd: os.tmpdir(), env: cleanEnv(env), stdio: ["pipe", "pipe", "ignore"], windowsHide: true}); let buf = "", done = false;
    const end = (f, v) => { if (done) return; done = true; clearTimeout(timer); c.kill(); f(v); }, no = w => end(reject, new Error(w)), timer = setTimeout(() => no("no answer after 60 seconds"), 60000);
    const send = m => c.stdin.write(JSON.stringify({jsonrpc: "2.0", ...m}) + "\n"); c.stdin.on("error", () => {}); c.on("error", () => no("Claude Code didn't start")); c.on("close", () => no("Claude Code stopped"));
    c.stdout.setEncoding("utf8"); c.stdout.on("data", d => {
      buf += d; let i;
      while ((i = buf.indexOf("\n")) >= 0){
        let m = null; try { m = JSON.parse(buf.slice(0, i)); } catch {} buf = buf.slice(i + 1); if (!m) continue;
        if (m.id === 1){ send({method: "notifications/initialized"}); send({id: 2, method: "tools/call", params: {name: "RemoteTrigger", arguments: {action: "list"}}}); }
        else if (m.id === 2){
          if (m.error) return no("RemoteTrigger refused the call");
          const text = ((m.result && m.result.content) || []).map(b => b && b.text || "").join(""); let o = null, data = null;
          try { o = JSON.parse(text.slice(0, text.lastIndexOf("}") + 1)); data = typeof o.json === "string" ? JSON.parse(o.json) : o.json; } catch {}
          if (!o || typeof o.status !== "number") return no("RemoteTrigger gave no status");
          if (o.status !== 200) return no("status " + o.status);
          return Array.isArray(data && data.data) ? end(resolve, {status: 200, count: data.data.length}) : no("status 200, but no list");
        }
      }
    });
    send({id: 1, method: "initialize", params: {protocolVersion: "2025-06-18", capabilities: {}, clientInfo: {name: "workamigo-proof", version: "1"}}});
  });
}
if (process.argv[1] && path.basename(process.argv[1]) === "routines.mjs"){ const r = await countRoutines(); console.log(`status ${r.status}, ${r.count} routines`); process.exit(0); }
