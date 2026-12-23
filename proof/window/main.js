// One window, one button: starts Claude Code with Chrome the way today's page does for Apply. PROOF_DIR has brief.md.
const {app, BrowserWindow, ipcMain} = require("electron"), {spawn} = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const DIR = process.env.PROOF_DIR || fs.readFileSync(path.join(os.tmpdir(), "wl-proof-dir"), "utf8").trim(), out = path.join(DIR, "run.json");
const bin = [os.homedir() + "/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"].find(p => fs.existsSync(p));
const env = {...process.env}; for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]) delete env[k];
function fill(){
  const t = Date.now(), c = spawn(bin, ["-p", "--chrome", "--output-format", "json", "--permission-mode", "dontAsk", "--allowedTools", "mcp__claude-in-chrome,Read(./**)",
    "--disallowedTools", "Bash,NotebookEdit,WebFetch,WebSearch,RemoteTrigger,Skill,Task,Agent", "--", "Read brief.md in the current folder and do exactly what it says."], {cwd: DIR, env, stdio: ["ignore", "pipe", "pipe"]});
  let o = "", e = ""; c.stdout.on("data", d => o += d); c.stderr.on("data", d => e += d); fs.writeFileSync(path.join(DIR, "pid"), String(c.pid));
  c.on("close", code => { let r = {}; try { r = JSON.parse(o); } catch {} fs.writeFileSync(out, JSON.stringify({code, ms: Date.now() - t, result: String(r.result || o).slice(-1500), denied: (r.permission_denials || []).map(d => d.tool_name), err: e.slice(0, 300), packaged: app.isPackaged})); if (process.env.PROOF_AUTO || app.isPackaged) app.quit(); });
}
app.whenReady().then(async () => {
  const w = new BrowserWindow({width: 520, height: 260, webPreferences: {contextIsolation: true, sandbox: true}});
  await w.loadURL("data:text/html,<title>Proof</title><body style='font:18px system-ui;padding:40px'><button id=b style='font:inherit;padding:14px 22px'>Fill in the practice form</button><p id=s></p><script>b.onclick=()=>{s.textContent='Claude is filling it in...';document.title='go'}</script>");
  w.on("page-title-updated", (_e, title) => { if (title === "go") fill(); });
  await w.webContents.executeJavaScript("b.click()"); // pressed by the test
});
app.on("window-all-closed", () => app.quit());
