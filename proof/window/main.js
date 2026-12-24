// One window, one button: starts Claude Code with Chrome the way today's page does for Apply. PROOF_DIR has brief.md.
const {app, BrowserWindow, ipcMain} = require("electron"), {spawn} = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const DIR = process.env.PROOF_DIR || fs.readFileSync(path.join(os.tmpdir(), "wl-proof-dir"), "utf8").trim(), out = path.join(DIR, "run.json");
const bin = [os.homedir() + "/.local/bin/claude.exe", os.homedir() + "/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"].find(p => fs.existsSync(p));
const env = {...process.env}; for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]) delete env[k];
for (const k of Object.keys(env)) if (/^psmodulepath$/i.test(k)) delete env[k]; // left by PowerShell 7, it hides Get-FileHash from Windows PowerShell, and the installer fails
function fill(){
  const t = Date.now(), c = spawn(bin, ["-p", "--chrome", "--output-format", "json", "--permission-mode", "dontAsk", "--allowedTools", "mcp__claude-in-chrome,Read(./**)",
    "--disallowedTools", "Bash,NotebookEdit,WebFetch,WebSearch,RemoteTrigger,Skill,Task,Agent", "--", "Read brief.md in the current folder and do exactly what it says."], {cwd: DIR, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true});
  let o = "", e = ""; c.stdout.on("data", d => o += d); c.stderr.on("data", d => e += d); fs.writeFileSync(path.join(DIR, "pid"), String(c.pid));
  c.on("close", code => { let r = {}; try { r = JSON.parse(o); } catch {} fs.writeFileSync(out, JSON.stringify({code, ms: Date.now() - t, result: String(r.result || o).slice(-1500), denied: (r.permission_denials || []).map(d => d.tool_name), err: e.slice(0, 300), packaged: app.isPackaged})); if (process.env.PROOF_AUTO || app.isPackaged) app.quit(); });
}
// PROOF_CHECK (GitHub's Windows computer): install Claude Code, find it, start a sign-in and stop at the address. Writes check.json.
async function check(){
  const r = {packaged: app.isPackaged, store: !!process.windowsStore, before: !!bin}, sh = (c, a, ms, stop) => new Promise(ok => { let o = ""; const p = spawn(c, a, {env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"]}), end = x => { clearTimeout(t); ok(x); }, t = setTimeout(() => { p.kill(); end(o); }, ms); const see = d => { o += d; if (stop && stop.test(o)){ p.kill(); end(o); } }; p.stdout.on("data", see); p.stderr.on("data", see); p.on("error", e => end("error " + e.code)); p.on("close", () => end(o)); });
  if (!bin || process.env.PROOF_INSTALL) r.install = (await sh("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"], 3e5)).slice(-300);
  const exe = path.join(os.homedir(), ".local", "bin", "claude.exe"); r.exe = fs.existsSync(exe); r.version = (await sh(exe, ["--version"], 3e4)).trim().slice(0, 60);
  const said = await sh(exe, ["auth", "login", "--claudeai"], 6e4, /https:\/\/claude\.(ai|com)\/\S*oauth\S*/); r.signin = (/https:\/\/claude\.(ai|com)\/\S*oauth/.exec(said) || [""])[0]; // the address only up to "oauth": never the rest
  if (!r.signin) r.said = said.replace(/https?:\S+/g, "<address>").slice(0, 300);
  fs.writeFileSync(path.join(DIR, "check.json"), JSON.stringify(r)); app.quit();
}
if (process.env.PROOF_USERDATA) app.setPath("userData", process.env.PROOF_USERDATA); // the Windows test keeps everything in one folder, deleted at the end
app.whenReady().then(async () => {
  if (process.env.PROOF_CHECK || fs.existsSync(path.join(DIR, "check"))) return check();
  const w = new BrowserWindow({width: 520, height: 260, webPreferences: {contextIsolation: true, sandbox: true}});
  await w.loadURL("data:text/html,<title>Proof</title><body style='font:18px system-ui;padding:40px'><button id=b style='font:inherit;padding:14px 22px'>Fill in the practice form</button><p id=s></p><script>b.onclick=()=>{s.textContent='Claude is filling it in...';document.title='go'}</script>");
  w.on("page-title-updated", (_e, title) => { if (title === "go") fill(); });
  await w.webContents.executeJavaScript("b.click()"); // pressed by the test
});
app.on("window-all-closed", () => app.quit());
