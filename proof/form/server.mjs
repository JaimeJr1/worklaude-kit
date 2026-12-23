// The practice form, on this computer only. Every change goes to state.json in the folder given.
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
export function serve(dir){
  const file = path.join(dir, "state.json"); let ever = false, opened = 0;
  const s = http.createServer((q, r) => {
    if (q.method === "POST" && q.url === "/state"){ let b = ""; q.on("data", d => b += d); q.on("end", () => { const o = JSON.parse(b); ever ||= o.submitted; fs.writeFileSync(file, JSON.stringify({...o, submitted: ever, opened})); r.end("ok"); }); return; }
    if (q.url !== "/") { r.statusCode = 404; return r.end(); }
    opened++; r.setHeader("content-type", "text/html; charset=utf-8"); r.end(fs.readFileSync(new URL("index.html", import.meta.url)));
  });
  return new Promise(ok => s.listen(0, "localhost", () => ok({url: `http://localhost:${s.address().port}/`, close: () => s.close(), state: () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } }})));
}
