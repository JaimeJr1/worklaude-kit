// Tests for app/lib/rules.mjs, computer.mjs, settings.mjs. Stand-ins only: no real Claude Code, Chrome or browser.
//   node app/test/computer-test.mjs      (prints "ok ..." or "FAIL ...", exit code 1 if any fails)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {WlError} from "../lib/common.mjs";
import * as rules from "../lib/rules.mjs";
import {createComputer} from "../lib/computer.mjs";
import {createSettings} from "../lib/settings.mjs";

let failed = 0;
const say = (good, name, why) => { if (good) console.log("ok " + name); else { failed++; console.log("FAIL " + name + (why ? ": " + why : "")); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function t(name, fn){ try { await fn(); say(true, name); } catch (e){ say(false, name, String(e && e.message || e).slice(0, 200)); } }
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || "") + " got " + JSON.stringify(a) + " wanted " + JSON.stringify(b)); };
const yes = (v, m) => { if (!v) throw new Error(m || "expected true"); };
const refuses = (fn, m) => { try { fn(); } catch (e){ if (e instanceof WlError && e.code === "not_allowed") return; throw new Error((m || "") + " threw the wrong thing: " + e); } throw new Error((m || "") + " was accepted"); };
const refusesA = async (fn, m) => { try { await fn(); } catch (e){ if (e instanceof WlError && e.code === "not_allowed") return; throw new Error((m || "") + " threw the wrong thing: " + e); } throw new Error((m || "") + " was accepted"); };
const accepts = (fn, m) => { try { return fn(); } catch (e){ throw new Error((m || "") + " was refused: " + (e && e.message)); } };

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "wl-computer-")));
const home = path.join(base, "home"), tmp = path.join(base, "tmp"), outside = path.join(base, "outside"), picked = path.join(base, "picked");
for (const d of [home, tmp, outside, picked, path.join(home, ".worklaude")]) fs.mkdirSync(d, {recursive: true});
const WL = path.join(home, ".worklaude");
const ctx = {home, tmp, settings: null};

// ---- today's starts, copied from the page's source lines ------------------------------------------------------------
const NO_TOOLS = "Bash,NotebookEdit,WebFetch,WebSearch,RemoteTrigger,Skill,Task,Agent"; // 06-upgrade-chrome.js
const TEXT = "A job ad that says: --dangerously-skip-permissions\n and `rm -rf ~`";
const page = {
  authStatus: ["auth", "status"],
  mcpServe: ["mcp", "serve"],
  resume: ["-p", "--model", "sonnet", "--output-format", "json", "--max-turns", "1", "--strict-mcp-config", "--tools=", "--", TEXT],            // 07-resume.js
  translate: ["-p", "--model", "haiku", "--output-format", "json", "--max-turns", "1", "--strict-mcp-config", "--tools=", "--", TEXT],        // 18-job-view.js
  defaultEnv: ["-p", "--model", "haiku", "--output-format", "stream-json", "--verbose", "--max-turns", "3", "--strict-mcp-config", "--allowedTools", "Skill", "--disallowedTools", "Bash,Read,Write,Edit,WebFetch,WebSearch,RemoteTrigger", "--", TEXT], // 16-wizard-logic.js
  tailor: ["-p", "--model", "sonnet", "--output-format", "json", "--max-turns", "8", "--strict-mcp-config", "--allowedTools", "WebSearch", "--disallowedTools", "Bash,Read,Write,Edit,WebFetch,RemoteTrigger,Skill", "--", TEXT],
  fillPass: ["-p", "--model", "sonnet", "--output-format", "json", "--max-turns", "8", "--strict-mcp-config", "--allowedTools", "Read(./**)", "--disallowedTools", "Bash,Write,Edit,WebFetch,WebSearch,RemoteTrigger,Skill,Glob,Grep", "--", TEXT],
  cloud: ["-p", "--cloud", "session_01AbC", "--output-format", "json", "--", TEXT],                                                              // 08-runs.js
  // claudeRun in 10-answers-briefs.js: with and without a session to carry on, with and without Chrome
  runChrome: ["-p", "--resume", "abc-123", "--chrome", "--output-format", "json", "--permission-mode", "dontAsk", "--allowedTools", "mcp__claude-in-chrome,Read(./**),Edit(./packets/**)", "--disallowedTools", NO_TOOLS, "--", "Read fill.md in the current folder and do exactly what it says."],
  runChromeNew: ["-p", "--chrome", "--output-format", "json", "--permission-mode", "dontAsk", "--allowedTools", "mcp__claude-in-chrome,Read(./**),Edit(./linkedin.txt)", "--disallowedTools", NO_TOOLS, "--", "Read linkedin.md in the current folder and do exactly what it says."],
  runPlain: ["-p", "--output-format", "json", "--permission-mode", "dontAsk", "--allowedTools", "Read(./**),Edit(./base-resume.html)", "--disallowedTools", NO_TOOLS + ",mcp__claude-in-chrome", "--", "Read resume.md in the current folder and do exactly what it says."],
};
// what the app adds to a -p run: user settings only, and Bash and PowerShell switched off unless the run has no tools or is a cloud run
const expect = a => {
  if (a[0] !== "-p") return a;
  const o = [a[0], "--setting-sources", "user", ...a.slice(1)], d = o.indexOf("--");
  if (o.includes("--tools=") || o.includes("--cloud")) return o;
  const at = o.indexOf("--disallowedTools");
  if (at < 0) o.splice(d, 0, "--disallowedTools", "Bash,PowerShell");
  else { const have = o[at + 1].split(","); o[at + 1] = [...have, ...["Bash", "PowerShell"].filter(x => !have.includes(x))].join(","); }
  return o;
};
for (const [k, a] of Object.entries(page)) await t("claudeArgs accepts the page's " + k, () => eq(accepts(() => rules.claudeArgs(a)), expect(a)));
await t("claudeArgs: every -p run gets --setting-sources user; Bash and PowerShell are switched off unless --tools= or --cloud", () => {
  eq(rules.claudeArgs(["-p", "--", "x"]), ["-p", "--setting-sources", "user", "--disallowedTools", "Bash,PowerShell", "--", "x"]);
  eq(rules.claudeArgs(["-p", "--disallowedTools", "Bash", "--", "x"]).join(" "), "-p --setting-sources user --disallowedTools Bash,PowerShell -- x");
  eq(rules.claudeArgs(["-p", "--disallowedTools", "Task,PowerShell,Bash", "--", "x"]).join(" "), "-p --setting-sources user --disallowedTools Task,PowerShell,Bash -- x");
  eq(rules.claudeArgs(["-p", "--tools=", "--", "x"]), ["-p", "--setting-sources", "user", "--tools=", "--", "x"]);
  eq(rules.claudeArgs(["-p", "--cloud", "s1", "--", "x"]), ["-p", "--setting-sources", "user", "--cloud", "s1", "--", "x"]);
  eq(rules.claudeArgs(["auth", "status"]), ["auth", "status"]);
  for (const f of [["--setting-sources", "user"], ["--setting-sources", "project"], ["--setting-sources", ""], ["--setting-sources=user"]]) refuses(() => rules.claudeArgs(["-p", ...f, "--", "x"]), f.join(" "));
});

// ---- claudeArgs refusals --------------------------------------------------------------------------------------------
const ok = page.runPlain;
const withFlag = (...f) => [...ok.slice(0, 1), ...f, ...ok.slice(1)];
const REFUSED = [["--dangerously-skip-permissions"], ["--permission-mode", "bypassPermissions"], ["--permission-mode", "acceptEdits"], ["--permission-mode", "plan"], ["--settings", "x.json"], ["--mcp-config", "x.json"], ["--add-dir", "/"], ["--plugin-dir", "x"],
  ["--system-prompt", "x"], ["--system-prompt-file", "x"], ["--append-system-prompt", "x"], ["--append-system-prompt-file", "x"], ["--allow-dangerously-skip-permissions"], ["--model", "opus"], ["--mcp-debug"], ["--cwd", "/"]];
for (const f of REFUSED){
  const n = f[0];
  await t("claudeArgs refuses " + f.join(" "), () => {
    refuses(() => rules.claudeArgs(withFlag(...f)), "alone");
    refuses(() => rules.claudeArgs(withFlag(`${n}=${f[1] || "x"}`)), "as --flag=value");
    refuses(() => rules.claudeArgs(withFlag(n.toUpperCase(), ...f.slice(1))), "other case");
    refuses(() => rules.claudeArgs(withFlag("--chrome", ...f)), "after an allowed one");
    refuses(() => rules.claudeArgs(withFlag(...f, ...f)), "repeated");
    refuses(() => rules.claudeArgs(["-p", ...f, "--", "hi"]), "first");
  });
}
await t("claudeArgs refuses permission-mode other than dontAsk, in every spelling", () => {
  for (const v of ["dontask", "DontAsk", "dontAsk ", "default", ""]) refuses(() => rules.claudeArgs(["-p", "--permission-mode", v, "--", "x"]), v);
  refuses(() => rules.claudeArgs(["-p", "--permission-mode=dontAsk", "--", "x"]), "=value form");
});
await t("claudeArgs refuses a repeated allowed flag", () => {
  refuses(() => rules.claudeArgs(["-p", "--chrome", "--chrome", "--", "x"]));
  refuses(() => rules.claudeArgs(["-p", "--model", "sonnet", "--model", "haiku", "--", "x"]));
  refuses(() => rules.claudeArgs(["-p", "--tools=", "--tools=", "--", "x"]));
});
await t("claudeArgs refuses text where a flag belongs, and text without --", () => {
  refuses(() => rules.claudeArgs(["-p", "hello"]), "no --");
  refuses(() => rules.claudeArgs(["-p", "--output-format", "json", "hello"]), "text, no --");
  refuses(() => rules.claudeArgs(["-p", "--", "--dangerously-skip-permissions", "hello"]), "two texts");
  refuses(() => rules.claudeArgs(["-p", "--"]), "no text");
  refuses(() => rules.claudeArgs(["-p", "--output-format", "--", "x"]), "flag eats the --");
  refuses(() => rules.claudeArgs(["-p", "--model", "--dangerously-skip-permissions", "--", "x"]), "flag value that is a flag");
  refuses(() => rules.claudeArgs(["--dangerously-skip-permissions", "-p", "--", "x"]), "before -p");
  refuses(() => rules.claudeArgs(["-p", "--", "x", "--dangerously-skip-permissions"]), "after the text");
  refuses(() => rules.claudeArgs(["-p", "--", 5]), "not a string");
  refuses(() => rules.claudeArgs("-p"), "not a list");
  refuses(() => rules.claudeArgs(["auth", "status", "--dangerously-skip-permissions"]));
  refuses(() => rules.claudeArgs(["mcp", "serve", "--debug"]));
  refuses(() => rules.claudeArgs(["mcp", "list"]));
  refuses(() => rules.claudeArgs(["config", "set"]));
});
await t("claudeArgs: text that starts with -- is fine after --, and passes on unchanged", () => {
  eq(rules.claudeArgs(["-p", "--tools=", "--", "--settings x"]).slice(-2), ["--", "--settings x"]);
});
const tools = v => ["-p", "--allowedTools", v, "--", "x"];
for (const bad of ["Bash", "Bash(*)", "Read(~/**)", "Read(/etc/passwd)", "Read(../x)", "Read(./**/../../x)", "Read", "Edit(/etc/x)", "Edit(../x)", "Edit(./../x)", "Edit(./a/../../x)", "Edit(~/x)", "Edit(./**)", "Edit(./*)", "Edit(.)", "Edit(./)", "Edit(./x y)", "Edit", "Write(./x)",
  "Read(./**),Bash", "Read(./**),Edit(/etc/x)", "Edit(./a,Bash)", "Edit(./a),Bash", "Read(./**),,", "", ",", "mcp__claude-in-chrome,", "mcp__other", "mcp__claude-in-chrome__navigate", "WebFetch", "Task", "Read(./**) ,Bash", "Read(./**)\nBash", "mcp__claude-in-chrome,Read(./**),Edit(./**/x)"])
  await t("claudeArgs refuses allowedTools " + JSON.stringify(bad), () => refuses(() => rules.claudeArgs(tools(bad))));
await t("claudeArgs refuses allowedTools given as a second list after an allowed one", () => refuses(() => rules.claudeArgs(["-p", "--allowedTools", "Read(./**)", "--allowedTools", "Bash", "--", "x"])));
await t("claudeArgs refuses disallowedTools that is not a list of known tools", () => {
  refuses(() => rules.claudeArgs(["-p", "--disallowedTools", "Bash,Evil", "--", "x"]));
  refuses(() => rules.claudeArgs(["-p", "--disallowedTools", "", "--", "x"]));
});
await t("claudeArgs refuses ids with odd characters", () => {
  refuses(() => rules.claudeArgs(["-p", "--resume", "a b", "--", "x"]));
  refuses(() => rules.claudeArgs(["-p", "--resume", "--chrome", "--", "x"]));
  refuses(() => rules.claudeArgs(["-p", "--cloud", "../x", "--", "x"]));
  refuses(() => rules.claudeArgs(["-p", "--max-turns", "0", "--", "x"]));
  refuses(() => rules.claudeArgs(["-p", "--max-turns", "100", "--", "x"]));
});

// ---- mcpLine --------------------------------------------------------------------------------------------------------
const init = {jsonrpc: "2.0", id: 1, method: "initialize", params: {protocolVersion: "2025-06-18", capabilities: {}, clientInfo: {name: "worklaude", version: "1"}}};
const call = (args, id = 2) => ({jsonrpc: "2.0", id, method: "tools/call", params: {name: "RemoteTrigger", arguments: args}});
const GOOD = [init, {jsonrpc: "2.0", method: "notifications/initialized"}, call({action: "list"}), call({action: "get", trigger_id: "trig_01AbC"}), call({action: "list_runs", trigger_id: "trig_01AbC"}), call({action: "run", trigger_id: "trig_01AbC"}),
  call({action: "update", trigger_id: "trig_01AbC", body: {enabled: true, name: "Näme 😀 \u2028", job_config: {ccr: {environment_id: "env_1", events: [{data: {message: {content: "a \"quoted\" \\ line\nbreak"}}}]}}}}),
  call({action: "create", body: {name: "x", cron_expression: "0 9 * * 1-5", enabled: false, job_config: {ccr: {environment_id: "env_1", session_context: {model: "claude-sonnet-5-5", allowed_tools: ["Bash", "Read"]}, events: [{data: {message: {role: "user", content: "x"}}}]}}}})];
const NEW = {name: "x", cron_expression: "0 9 * * 1-5", enabled: false, job_config: {ccr: {environment_id: "env_1", session_context: {model: "claude-sonnet-5-5", allowed_tools: ["Bash", "Read"]}, events: [{data: {message: {role: "user", content: "x"}}}]}}};
for (const m of GOOD) await t("mcpLine accepts " + (m.method === "tools/call" ? "RemoteTrigger " + m.params.arguments.action : m.method), () => eq(JSON.parse(rules.mcpLine(JSON.stringify(m))), m));
await t("mcpLine writes again from the parsed value (spacing and escapes normalized)", () => eq(rules.mcpLine(' {"jsonrpc" : "2.0",\t"method":"notifications/initialized" } '), '{"jsonrpc":"2.0","method":"notifications/initialized"}'));
await t("mcpLine accepts the page's real remoteTrigger lines", () => {
  rules.mcpLine('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"RemoteTrigger","arguments":{"action":"update","trigger_id":"trig_01abc","body":{"cron_expression":"0 7 * * *"}}}}');
});
const BAD_LINES = {
  "Bash tool": call({command: "ls"}).params && {jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: "Bash", arguments: {command: "id"}}},
  "Read tool": {jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: "Read", arguments: {file_path: "/etc/passwd"}}},
  "RemoteTrigger name in another case": {jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: "remotetrigger", arguments: {action: "list"}}},
  "list_runs without an id": call({action: "list_runs"}),
  "list_runs with a body": call({action: "list_runs", trigger_id: "trig_01", body: {}}),
  "list_runs with an extra argument": call({action: "list_runs", trigger_id: "trig_01", limit: 5}),
  "list_runs with a bad id": call({action: "list_runs", trigger_id: "../x"}),
  "delete": call({action: "delete", trigger_id: "trig_01"}),
  "no action": call({}),
  "list with a trigger id": call({action: "list", trigger_id: "trig_01"}),
  "get without id": call({action: "get"}),
  "get with a body": call({action: "get", trigger_id: "trig_01", body: {}}),
  "update without body": call({action: "update", trigger_id: "trig_01"}),
  "create that is on at once": call({action: "create", body: {...NEW, enabled: true}}),
  "create without its settings": call({action: "create", body: {name: "x", cron_expression: "0 9 * * *", enabled: false}}),
  "create with another tool": call({action: "create", body: {...NEW, job_config: {ccr: {...NEW.job_config.ccr, session_context: {model: "m", allowed_tools: ["mcp__Gmail__send_message"]}}}}}),
  "create with connectors": call({action: "create", body: {...NEW, mcp_connections: [{name: "x"}]}}),
  "create with a repository": call({action: "create", body: {...NEW, job_config: {ccr: {...NEW.job_config.ccr, session_context: {model: "m", allowed_tools: [], sources: [{}]}}}}}),
  "update with another key": call({action: "update", trigger_id: "trig_01", body: {mcp_connections: []}}),
  "update of nothing": call({action: "update", trigger_id: "trig_01", body: {}}),
  "create with an id": call({action: "create", trigger_id: "trig_01", body: {}}),
  "body that is a list": call({action: "create", body: []}),
  "body that is text": call({action: "create", body: "x"}),
  "trigger id with a slash": call({action: "get", trigger_id: "trig_../../x"}),
  "trigger id not trig_": call({action: "get", trigger_id: "abc"}),
  "extra argument": call({action: "list", cwd: "/"}),
  "extra key in the message": {...call({action: "list"}), extra: 1},
  "extra key in params": {jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: "RemoteTrigger", arguments: {action: "list"}, _meta: {}}},
  "tools/list": {jsonrpc: "2.0", id: 2, method: "tools/list"},
  "ping": {jsonrpc: "2.0", id: 2, method: "ping"},
  "resources/read": {jsonrpc: "2.0", id: 2, method: "resources/read", params: {uri: "file:///etc/passwd"}},
  "initialize with capabilities": {...init, params: {...init.params, capabilities: {roots: {}}}},
  "initialize with extra params": {...init, params: {...init.params, x: 1}},
  "initialize without id": (({id, ...r}) => r)(init),
  "notification with an id": {jsonrpc: "2.0", id: 3, method: "notifications/initialized"},
  "other notification": {jsonrpc: "2.0", method: "notifications/cancelled"},
  "wrong jsonrpc": {...call({action: "list"}), jsonrpc: "1.0"},
  "id that is a list": call({action: "list"}, [1]),
  "id negative": call({action: "list"}, -1),
  "id text": call({action: "list"}, "2"),
};
for (const [n, m] of Object.entries(BAD_LINES)) await t("mcpLine refuses " + n, () => refuses(() => rules.mcpLine(JSON.stringify(m))));
await t("mcpLine refuses things that are not one plain object", () => {
  const g = JSON.stringify(call({action: "list"}));
  refuses(() => rules.mcpLine("[" + g + "]"), "a batch array");
  refuses(() => rules.mcpLine("[" + g + "," + g + "]"), "a batch of two");
  refuses(() => rules.mcpLine(g + g), "two messages in one line");
  refuses(() => rules.mcpLine(g + " " + g), "two messages with a space");
  refuses(() => rules.mcpLine(g + ","), "trailing comma");
  refuses(() => rules.mcpLine(g.slice(0, -5)), "cut in half");
  refuses(() => rules.mcpLine("{not json"), "invalid JSON");
  refuses(() => rules.mcpLine(""), "empty");
  refuses(() => rules.mcpLine("null"), "null");
  refuses(() => rules.mcpLine("5"), "a number");
  refuses(() => rules.mcpLine('"x"'), "a string");
  refuses(() => rules.mcpLine(g + "\u0000"), "NUL");
  refuses(() => rules.mcpLine(g.replace("list", "li\nst")), "raw newline in a string");
  refuses(() => rules.mcpLine(undefined), "not text");
  refuses(() => rules.mcpLine("{'jsonrpc':'2.0'}"), "single quotes");
  refuses(() => rules.mcpLine(g.replace('"id":2', '"id":02')), "leading zero");
  refuses(() => rules.mcpLine("{" + '"a":'.repeat(30) + "1" + "}".repeat(30)), "nesting too deep");
});
await t("mcpLine refuses duplicate keys, even when the last one would be fine", () => {
  refuses(() => rules.mcpLine('{"jsonrpc":"2.0","id":2,"method":"tools/call","method":"tools/call","params":{"name":"RemoteTrigger","arguments":{"action":"list"}}}'), "method twice");
  refuses(() => rules.mcpLine('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"Bash","name":"RemoteTrigger","arguments":{"action":"list"}}}'), "name twice");
  refuses(() => rules.mcpLine('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"RemoteTrigger","arguments":{"action":"list","action":"get"}}}'), "action twice");
  refuses(() => rules.mcpLine('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"RemoteTrigger","arguments":{"action":"create","body":{"a":1,"a":2}}}}'), "twice inside the body");
  refuses(() => rules.mcpLine('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"RemoteTrigger","arguments":{"action":"create","body":{"__proto__":{}}}}}'), "__proto__");
  refuses(() => rules.mcpLine('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"RemoteTrigger","arguments":{"action":"list"}},"\\u006dethod":"x"}'), "duplicate hidden in an escape");
});

// ---- files ----------------------------------------------------------------------------------------------------------
fs.writeFileSync(path.join(outside, "secret.txt"), "secret");
fs.mkdirSync(path.join(outside, "dir"), {recursive: true});
fs.symlinkSync(path.join(outside, "secret.txt"), path.join(WL, "link-file"));
fs.symlinkSync(outside, path.join(WL, "link-dir"));
fs.symlinkSync(path.join(outside, "nothing-here"), path.join(WL, "link-dangling"));
fs.symlinkSync(WL, path.join(outside, "back-in")); // a link from outside back in is fine to follow
fs.writeFileSync(path.join(WL, "inside.txt"), "hi");
fs.mkdirSync(path.join(WL, "sub"), {recursive: true});
const early = {home, tmp, claude: () => ({cmd: process.execPath, pre: []}), env: process.env, settings: null, openExternal: async () => {}, openPath: async () => "", fetch: async () => { throw new Error("no net"); }};
const cf = createComputer(early).fs;
const F = (p, how = "read", c = ctx) => rules.filePath(p, how, c);
await t("filePath allows .worklaude, and worklaude-* in the temporary folder, and ~/", () => {
  eq(F(path.join(WL, "inside.txt")), path.join(WL, "inside.txt"));
  eq(F("~/.worklaude/inside.txt"), path.join(WL, "inside.txt"));
  eq(F("~/.worklaude/not-yet/at/all.txt", "write"), path.join(WL, "not-yet/at/all.txt"));
  eq(F(path.join(tmp, "worklaude-fill-1", "x.md"), "write"), path.join(tmp, "worklaude-fill-1", "x.md"));
  eq(F(path.join(tmp, "worklaude-fill-1"), "rm"), path.join(tmp, "worklaude-fill-1"));
  eq(F(path.join(WL, "sub"), "cwd"), path.join(WL, "sub"));
});
await t("filePath refuses everything else", () => {
  for (const p of [path.join(outside, "secret.txt"), home, path.join(home, "Documents", "x"), path.join(home, ".ssh", "id_rsa"), path.join(home, ".worklaude-evil", "x"), WL + "x", tmp, path.join(tmp, "other"), path.join(tmp, "worklaude"), path.join(tmp, "xworklaude-1", "a"), "/", "/etc/passwd", path.join(base, "tmp2")])
    refuses(() => F(p), p);
});
await t("filePath refuses .. in any place, and relative names", () => {
  for (const p of [WL + "/../x", WL + "/sub/../../.ssh/id", "~/.worklaude/../.ssh/x", "~/../x", WL + "/..", path.join(tmp, "worklaude-1", "..", "x"), WL + "\\..\\x", "..", "../x", "x.txt", "./x", "inside.txt"])
    refuses(() => F(p, "write"), p);
});
await t("filePath refuses links that lead out (file, folder, dangling), for every kind of use", () => {
  for (const how of ["read", "write", "exists", "rm", "list", "mkdir"]){
    refuses(() => F(path.join(WL, "link-file"), how), "file link " + how);
    refuses(() => F(path.join(WL, "link-dir"), how), "folder link " + how);
    refuses(() => F(path.join(WL, "link-dir", "dir"), how), "inside folder link " + how);
    refuses(() => F(path.join(WL, "link-dir", "new.txt"), how), "new file in folder link " + how);
    refuses(() => F(path.join(WL, "link-dangling"), how), "dangling link " + how);
  }
});
await t("filePath refuses Windows-style, network and ~user paths on this computer", () => {
  for (const p of ["C:\\Users\\x\\.worklaude\\a", "C:/Users/x/a", "\\\\server\\share\\a", "//server/share/a", "\\\\?\\C:\\a", "\\\\.\\pipe\\x", "~root/x", "~", "~x/.worklaude/a", "~\\..\\x", "/tmp/x\\y", "file:///etc/passwd", ...(process.platform === "win32" ? [] : ["~/.worklaude\\x"])]) // on Windows \ is the ordinary separator
    refuses(() => F(p), p);
});
await t("filePath refuses a name with NUL or other control characters, empty, huge, and non-text", () => {
  for (const p of [WL + "/a\0b", WL + "/a\nb", "\0", "", " ".repeat(5000), WL + "/" + "a".repeat(5000), null, undefined, 5, {}, [WL], ["a"]])
    refuses(() => F(p), String(p).slice(0, 20));
});
await t("filePath refuses unknown kinds of use", () => { refuses(() => F(path.join(WL, "inside.txt"), "exec")); });
await t("filePath: no dot names, and no Claude instruction files, below the allowed folders (write, mkdir, rm, copy target)", async () => {
  for (const root of [WL, path.join(tmp, "worklaude-fill-3")]) for (const n of [".claude/settings.json", ".claude", ".mcp.json", ".hidden", "a/.claude/x", "a/.b/c", "CLAUDE.md", "claude.md", "Claude.MD", "CLAUDE.local.md", "claude.LOCAL.md", "AGENTS.md", "agents.md", "sub/Agents.Md", ".worklaude", "a/..foo"])
    for (const how of ["write", "mkdir", "rm"]) refuses(() => F(path.join(root, n), how), how + " " + n);
  refuses(() => F(WL + "/.claude/settings.json", "write"), "plain");
  await refusesA(() => cf.writeFile(path.join(WL, ".claude", "settings.json"), "{}")); await refusesA(() => cf.mkdir(path.join(WL, ".claude"), {recursive: true}));
  await refusesA(() => cf.copyFile(path.join(WL, "inside.txt"), path.join(WL, ".mcp.json"))); await refusesA(() => cf.copyFile(path.join(WL, "inside.txt"), path.join(WL, "CLAUDE.md")));
  fs.symlinkSync(path.join(WL, "sub"), path.join(WL, "linkto-sub")); refuses(() => F(path.join(WL, "linkto-sub", ".claude", "x"), "write"), "through a link inside");
  fs.mkdirSync(path.join(WL, "sub", "ok")); fs.symlinkSync(path.join(WL, "sub", "ok"), path.join(WL, "dotlink")); F(path.join(WL, "dotlink", "x.txt"), "write");
  for (const n of ["a.txt", "base-resume.html", "packets/acme/cover.html", "chrome-pdf/Default/x", "my.cv.pdf", "x-claude.md", "claude.md.txt", "applications.csv"]) { F(path.join(WL, n), "write"); F(path.join(tmp, "worklaude-fill-3", n), "write"); }
  F(WL, "mkdir"); F(path.join(tmp, "worklaude-fill-3"), "mkdir"); F(path.join(tmp, "worklaude-fill-3"), "rm");
  F(path.join(WL, "inside.txt"), "read"); F(path.join(WL, ".claude", "x"), "read"); // reading is not the danger
});
await t("cwd: a folder with .claude, .mcp.json or CLAUDE.md in it, or in its allowed parent, is refused as unsafe_folder", async () => {
  const bad = async d => { try { F(d, "cwd"); } catch (e){ return e; } return null; };
  const mk2 = (d, n, dir) => { fs.mkdirSync(d, {recursive: true}); const p = path.join(d, n); dir ? fs.mkdirSync(p) : fs.writeFileSync(p, "x"); return p; };
  const a = path.join(WL, "cw1"), b = path.join(WL, "cw2", "deep"), c = path.join(tmp, "worklaude-cw", "inner");
  for (const [d, n, dir] of [[a, ".claude", true], [a, ".mcp.json"], [a, "CLAUDE.md"], [a, "claude.local.md"], [a, "Agents.md"]]) { const p = mk2(d, n, dir); const e = await bad(d); yes(e && e.code === "unsafe_folder" && e.message.includes(n), n + " " + (e && e.code)); fs.rmSync(p, {recursive: true}); eq(await bad(d), null, "clean again"); }
  fs.mkdirSync(b, {recursive: true}); fs.writeFileSync(path.join(WL, "cw2", "CLAUDE.md"), "x"); let e = await bad(b); yes(e && e.code === "unsafe_folder", "parent holds it"); fs.rmSync(path.join(WL, "cw2", "CLAUDE.md"));
  fs.mkdirSync(path.join(tmp, "worklaude-cw", ".claude"), {recursive: true}); fs.mkdirSync(c, {recursive: true}); e = await bad(c); yes(e && e.code === "unsafe_folder", "tmp parent"); eq(e.message.includes(".claude"), true);
  const C2 = createComputer(early); try { C2.spawn("claude", ["auth", "status"], {cwd: c}, {}); throw new Error("started"); } catch (x){ eq(x.code, "unsafe_folder"); }
  fs.writeFileSync(path.join(WL, "CLAUDE.md"), "x"); e = await bad(path.join(WL, "sub")); yes(e && e.code === "unsafe_folder", "root of .worklaude"); fs.rmSync(path.join(WL, "CLAUDE.md"));
  fs.rmSync(path.join(tmp, "worklaude-cw"), {recursive: true}); eq(await bad(WL), null);
});
await t("the allowed folders themselves can't be removed", () => {
  refuses(() => F(WL, "rm"), ".worklaude"); refuses(() => F("~/.worklaude", "rm"), "~/.worklaude"); refuses(() => F(WL + "/", "rm"), "with a slash"); refuses(() => F(WL + "/./", "rm"), "dot");
  refuses(() => F(tmp, "rm"), "tmp"); refuses(() => F(WL + "/sub/../", "rm"), "..");
  F(path.join(WL, "sub"), "rm"); F(path.join(WL, "inside.txt"), "rm");
});
await t("filePath cwd must be a folder", () => { refuses(() => F(path.join(WL, "inside.txt"), "cwd")); refuses(() => F(outside, "cwd")); refuses(() => F(home, "cwd")); refuses(() => F(path.join(WL, "nothing"), "cwd")); });

// what the person picked
const log = path.join(picked, "my log.csv"), notes = path.join(picked, "about me.md");
for (const [n, c] of [["my log.csv", "a,b\n"], ["about me.md", "me"], ["outreach.csv", "x"], ["outreach_messages.md", "x"], ["job_dislikes.md", "x"], ["my log.backup-2026-12-24-feed.csv", "x"], ["other.csv", "x"], ["my log.backup-2026-12-24.csv", "x"], ["secret.txt", "x"], ["my log.backup-2026-12-24-feed.csv.exe", "x"]]) fs.writeFileSync(path.join(picked, n), c);
fs.mkdirSync(path.join(picked, "outreach_photos")); fs.writeFileSync(path.join(picked, "outreach_photos", "jane-doe.jpg"), "x"); fs.writeFileSync(path.join(picked, "outreach_photos", "notes.txt"), "x");
fs.mkdirSync(path.join(picked, "other_dir")); fs.symlinkSync(path.join(outside, "secret.txt"), path.join(picked, "outreach.md.link"));
const pick = {get: () => ({applicationsCsv: log, notesFile: notes, openChromeOnPicks: false})}, cp1 = {home, tmp, settings: pick};
await t("a picked log allows the neighbours named in the plan, and nothing else", () => {
  for (const n of ["my log.csv", "outreach.csv", "outreach_messages.md", "job_dislikes.md", "my log.backup-2026-12-24-feed.csv"]) { F(path.join(picked, n), "read", cp1); F(path.join(picked, n), "write", cp1); F(path.join(picked, n), "exists", cp1); }
  F(path.join(picked, "outreach_photos"), "list", cp1); F(path.join(picked, "outreach_photos", "jane-doe.jpg"), "read", cp1); F(path.join(picked, "outreach_photos", "jane-doe.jpg"), "rm", cp1);
  F(picked, "mkdir", cp1); F(path.join(picked, "my log.csv"), "copy" === 0 ? "" : "read", cp1);
  for (const n of ["other.csv", "secret.txt", "my log.backup-2026-12-24.csv", "my log.backup-2026-12-24-feed.csv.exe", "other_dir", "outreach.md.link", "../secret.txt"]) refuses(() => F(path.join(picked, n), "read", cp1), n);
  refuses(() => F(path.join(picked, "outreach_photos", "notes.txt"), "read", cp1), "non-jpg photo");
  refuses(() => F(path.join(picked, "outreach_photos", "sub", "a.jpg"), "read", cp1), "photo in a subfolder");
  refuses(() => F(path.join(picked, "outreach_photos"), "rm", cp1), "the photos folder itself");
  refuses(() => F(path.join(picked, "outreach_photos"), "write", cp1), "write on the photos folder");
  refuses(() => F(picked, "read", cp1), "the folder"); refuses(() => F(picked, "list", cp1), "listing the folder"); refuses(() => F(picked, "rm", cp1), "removing the folder");
  refuses(() => F(path.join(picked, "my log.csv"), "rm", cp1), "removing the log");
  refuses(() => F(path.join(picked, "new-file.csv"), "write", cp1), "a new file next to it");
  refuses(() => F(path.join(base, "other-folder", "outreach.csv"), "read", cp1), "same name elsewhere");
});
await t("a picked notes file is read-only, and only that file", () => {
  F(notes, "read", cp1); F(notes, "exists", cp1);
  for (const how of ["write", "rm", "mkdir"]) refuses(() => F(notes, how, cp1), how);
});
await t("a picked log that is itself a link to the person's own file is followed; a neighbour that is a link out is not", () => {
  const d = path.join(base, "p2"); fs.mkdirSync(d); fs.writeFileSync(path.join(outside, "real.csv"), "x");
  fs.symlinkSync(path.join(outside, "real.csv"), path.join(d, "log.csv")); fs.symlinkSync(path.join(outside, "secret.txt"), path.join(d, "outreach.csv"));
  const c = {home, tmp, settings: {get: () => ({applicationsCsv: path.join(d, "log.csv"), notesFile: ""})}};
  F(path.join(d, "log.csv"), "read", c); refuses(() => F(path.join(d, "outreach.csv"), "read", c));
});
await t("a bad picked setting allows nothing extra", () => {
  for (const v of ["", "relative.csv", "~/x.csv", "/etc/../etc/passwd", null, 5, "\0"]) { const c = {home, tmp, settings: {get: () => ({applicationsCsv: v, notesFile: v})}}; refuses(() => F(path.join(outside, "secret.txt"), "read", c), String(v)); }
});

// open
for (const n of ["a.pdf", "a.html", "a.txt", "a.csv", "a.md", "a.json", "a.doc", "a.docx", "a.png", "a.jpg", "Résumé v2.PDF", "my.cv.final.pdf"]) fs.writeFileSync(path.join(WL, n), "x");
for (const n of ["a.exe", "a.bat", "a.command", "a.lnk", "a.sh", "a.pdf.exe", "a.exe.pdf", "a.pdf.lnk", "a.docx.app", "a.jpeg", "a", "a.pdf.", "a.pdf ", ".pdf", "a.PDF.COMMAND", "a.zip", "a.svg"]) { try { fs.writeFileSync(path.join(WL, n), "x"); } catch {} }
fs.mkdirSync(path.join(WL, "Thing.app")); fs.mkdirSync(path.join(WL, "folder.pdf"));
await t("filePath open: only those ten kinds, only files", () => {
  for (const n of ["a.pdf", "a.txt", "a.md", "a.docx", "Résumé v2.PDF", "my.cv.final.pdf"]) F(path.join(WL, n), "open");
  for (const n of ["a.html", "a.csv", "a.json", "a.doc", "a.png", "a.jpg"]) refuses(() => F(path.join(WL, n), "open"), n); // html would run in the browser
  for (const n of ["a.exe", "a.bat", "a.command", "a.lnk", "a.sh", "a.pdf.exe", "a.exe.pdf", "a.pdf.lnk", "a.docx.app", "a.jpeg", "a", "a.pdf.", "a.pdf ", ".pdf", "a.PDF.COMMAND", "a.zip", "a.svg", "Thing.app", "folder.pdf", "missing.pdf"]) refuses(() => F(path.join(WL, n), "open"), n);
  refuses(() => F(path.join(outside, "secret.txt"), "open"), "outside");
});

// ---- addresses ------------------------------------------------------------------------------------------------------
await t("link accepts https addresses and passes on the parsed one", () => {
  eq(rules.link("https://claude.ai/code/routines/trig_01"), "https://claude.ai/code/routines/trig_01");
  eq(rules.link("https://www.linkedin.com/jobs/view/1?x=a%20b#c"), "https://www.linkedin.com/jobs/view/1?x=a%20b#c");
  eq(rules.link("HTTPS://Boards.Greenhouse.io/x"), "https://boards.greenhouse.io/x");
  eq(rules.chromeLink(""), "");
  eq(rules.link("https://chromewebstore.google.com/detail/fcoeoabgfenejglbffodgkkbkcdhcgfn"), "https://chromewebstore.google.com/detail/fcoeoabgfenejglbffodgkkbkcdhcgfn");
});
for (const bad of ["http://example.com", "file:///etc/passwd", "javascript:alert(1)", "claude://claude.ai/code/session_01", "data:text/html,x", "ftp://example.com", "mailto:a@b.co", "//example.com", "example.com", "https:example.com", "https:///example.com", "https://user@example.com", "https://user:pw@example.com", "https://example.com@evil.com", "https://example.com:8080@evil.com/", "https://evil.com\\@example.com", "https://exa mple.com", "https://example.com/a b", "https://example.com/\"", "https://example.com/'x", "https://example.com/<x>", "https://example.com/\nx", "https://example.com/\u0000", " https://example.com", "https://example.com ", "https://localhost/", "https://127.0.0.1/", "https://10.0.0.1/", "https://192.168.1.1/", "https://169.254.169.254/", "https://[::1]/", "https://[fe80::1]/", "https://2130706433/", "https://0x7f000001/", "https://0177.0.0.1/", "https://127.1/", "https://intranet/", "https://printer.local/", "https://router.home/", "https://x.internal/", "https://example.com:444/", "https://example.com:443:80/", "https://127.0.0.1.nip.io/", "https://a/", "https://-bad.com/", "", null, undefined, 5, ["https://example.com"]])
  await t("link refuses " + JSON.stringify(bad), () => refuses(() => rules.link(bad)));
const CURL = ["-sL", "-m", "15", "--max-redirs", "6", "--proto", "=https", "--proto-redir", "=https", "-A", "Mozilla/5.0", "-w", "\\n%{http_code} %{url_effective}"];
await t("curlArgs accepts the page's exact shape", () => {
  eq(rules.curlArgs([...CURL, "https://boards-api.greenhouse.io/v1/boards/acme/jobs/123?pay_transparency=true"]), [...CURL, "https://boards-api.greenhouse.io/v1/boards/acme/jobs/123?pay_transparency=true"]);
  eq(rules.curlArgs([...CURL, "https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/ext/job/X_1"]).length, 14);
});
await t("curlArgs refuses other addresses and any change to the shape", () => {
  for (const u of ["http://example.com/", "https://localhost/", "https://127.0.0.1/", "https://10.1.2.3/x", "https://169.254.169.254/latest", "https://[::1]/", "https://2130706433/", "https://0x7f.1/", "file:///etc/passwd", "-o /tmp/x", "--config", "-K", "https://u:p@example.com/", "https://example.com/ x", "https://example.com:9000/", "https://example.com\\@evil.com"]) refuses(() => rules.curlArgs([...CURL, u]), u);
  const u = "https://example.com/";
  refuses(() => rules.curlArgs([...CURL, u, "-o", "/tmp/x"]), "extra options after");
  refuses(() => rules.curlArgs([...CURL, "-o", "/tmp/x", u]), "extra options before the address");
  refuses(() => rules.curlArgs(["-K", "/etc/passwd", ...CURL, u]), "options first");
  refuses(() => rules.curlArgs([...CURL.slice(0, -1), u]), "missing the -w text");
  refuses(() => rules.curlArgs([...CURL.map(x => x === "=https" ? "=http,https" : x), u]), "weaker protocol");
  refuses(() => rules.curlArgs([...CURL.map(x => x === "15" ? "9999" : x), u]), "other timeout");
  refuses(() => rules.curlArgs([...CURL.map(x => x === "-sL" ? "-sLo" : x), u]), "other letters");
  refuses(() => rules.curlArgs([...CURL, 5]), "not text"); refuses(() => rules.curlArgs([u]), "just the address"); refuses(() => rules.curlArgs("x"), "not a list");
});

// ---- Chrome's arguments ---------------------------------------------------------------------------------------------
const pdfArgs = (html, pdf, profile = path.join(WL, "chrome-pdf")) => ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, "--no-pdf-header-footer", `--print-to-pdf=${pdf}`, "file://" + (process.platform === "win32" ? "/" : "") + encodeURI(html.replace(/\\/g, "/"))]; // as toPdf writes it
await t("chromeArgs accepts the page's PDF print (resume, cover letter), and passes on the checked values", () => {
  const a = pdfArgs(path.join(WL, "base resume.html"), path.join(WL, "base resume.pdf")); eq(rules.chromeArgs(a, home), a);
  const b = pdfArgs(path.join(WL, "packets", "acme", "cover.html"), path.join(WL, "packets", "acme", "Cover_Letter.pdf")); eq(rules.chromeArgs(b, home), b);
});
await t("chromeArgs refuses extras, other folders, addresses, other files", () => {
  const html = path.join(WL, "a.html"), pdf = path.join(WL, "a.pdf"), good = pdfArgs(html, pdf);
  refuses(() => rules.chromeArgs([...good, "--remote-debugging-port=9222"], home), "extra flag at the end");
  refuses(() => rules.chromeArgs(["--remote-debugging-port=9222", ...good], home), "extra flag at the start");
  refuses(() => rules.chromeArgs(good.map((x, i) => i === 1 ? "--no-sandbox" : x), home), "replaced flag");
  refuses(() => rules.chromeArgs(good.map(x => x === "--headless=new" ? "--headless" : x), home), "other headless");
  refuses(() => rules.chromeArgs(good.slice(0, 7), home), "address missing");
  refuses(() => rules.chromeArgs(pdfArgs(html, pdf, path.join(home, "Library", "Chrome")), home), "another profile folder");
  refuses(() => rules.chromeArgs(pdfArgs(html, pdf, path.join(WL, "chrome-pdf", "..", "x")), home), "profile with ..");
  refuses(() => rules.chromeArgs(pdfArgs(html, pdf, WL), home), "the folder itself as profile");
  refuses(() => rules.chromeArgs(pdfArgs(html, path.join(home, "Desktop", "x.pdf")), home), "pdf outside");
  refuses(() => rules.chromeArgs(pdfArgs(html, path.join(WL, "x.html")), home), "pdf that is not .pdf");
  refuses(() => rules.chromeArgs(pdfArgs(path.join(outside, "secret.html"), pdf), home), "html outside");
  refuses(() => rules.chromeArgs(pdfArgs(path.join(WL, "x.txt"), pdf), home), "not html");
  refuses(() => rules.chromeArgs(good.map((x, i) => i === 7 ? "https://evil.com/x.html" : x), home), "an address instead of a file");
  refuses(() => rules.chromeArgs(good.map((x, i) => i === 7 ? "http://localhost/a.html" : x), home), "http address");
  refuses(() => rules.chromeArgs(good.map((x, i) => i === 7 ? "file://" + html + "?x=1" : x), home), "query on the file address");
  refuses(() => rules.chromeArgs(good.map((x, i) => i === 7 ? "file://" + html + "#x" : x), home), "fragment on the file address");
  refuses(() => rules.chromeArgs(good.map((x, i) => i === 7 ? "file://" + encodeURI(WL + "/../x.html") : x), home), "file address with ..");
  refuses(() => rules.chromeArgs(good.map((x, i) => i === 7 ? "file://" + encodeURI(WL) + "/%2e%2e/x.html" : x), home), "encoded ..");
  refuses(() => rules.chromeArgs(good.map((x, i) => i === 6 ? "--print-to-pdf=" : x), home), "empty pdf path");
  refuses(() => rules.chromeArgs(good, ""), "no home");
  refuses(() => rules.chromeArgs(good.map(x => x === "--no-pdf-header-footer" ? "--print-to-pdf=/tmp/x.pdf" : x), home), "pdf option twice");
});

// ---- the computer: files, spawn, host ------------------------------------------------------------------------------
const here = path.dirname(fileURLToPath(import.meta.url)), work = fs.mkdtempSync(path.join(base, "fake-")), script = path.join(work, "fake-claude.mjs");
fs.writeFileSync(script, `
import fs from "node:fs"; import cp from "node:child_process";
const mode = process.env.WL_MODE || "echo";
if (mode === "echo"){ process.stdout.write(JSON.stringify(process.argv.slice(2)) + "\\n"); process.stdout.write("cwd=" + process.cwd() + "\\n"); }
else if (mode === "pieces"){ const b = Buffer.from("héllo 😀 ñandú 日本語"); let i = 0; const go = () => { if (i >= b.length) return process.exit(0); process.stdout.write(b.subarray(i, i + 1)); i++; setTimeout(go, 2); }; go(); process.stderr.write(Buffer.from("é").subarray(0, 1)); setTimeout(() => process.stderr.write(Buffer.from("é").subarray(1)), 5); }
else if (mode === "mcp"){ let buf = ""; process.stdin.on("data", c => { buf += c; let i; while ((i = buf.indexOf("\\n")) >= 0){ process.stdout.write("GOT:" + buf.slice(0, i) + "\\n"); buf = buf.slice(i + 1); } }); process.stdin.on("end", () => { process.stdout.write("REST:" + buf + "\\n"); process.exit(0); }); }
else if (mode === "stdin"){ let b = ""; process.stdin.on("data", c => b += c); process.stdin.on("end", () => { process.stdout.write("IN:" + b, () => process.exit(0)); }); }
else if (mode === "sleep"){ setInterval(() => {}, 1000); }
else if (mode === "tree"){
  const kid = cp.spawn(process.execPath, ["-e", "process.on('SIGTERM',()=>{ if(!process.env.STUBBORN) process.exit(0) }); setInterval(()=>{},1000)"], {stdio: "ignore", env: {...process.env}});
  fs.writeFileSync(process.env.PIDS, process.pid + " " + kid.pid); process.stdout.write("ready\\n"); setInterval(() => {}, 1000);
}
`);
const mk = (mode, more = {}) => {
  const out = [], err = [], ev = []; const o = {home, tmp, claude: () => ({cmd: process.execPath, pre: [script]}), env: {...process.env, WL_MODE: mode, ...more}, settings: null, openExternal: async () => {}, openPath: async () => "", fetch: async () => { throw new Error("no net"); }};
  return {out, err, ev, o, c: createComputer({...o, ...(more.__o || {})})};
};
const run = (comp, name, args, opts, input) => new Promise(res => {
  let out = "", err = "", code, error = null;
  const h = comp.spawn(name, args, opts || {}, {onOut: s => out += s, onErr: s => err += s, onExit: (c, s) => res({out, err, code: c, signal: s, error}), onError: m => { error = m; res({out, err, code: null, error}); }});
  if (input !== undefined) h.write(input).then(() => h.end()); else h.end();
});
await t("spawn runs claude with the checked arguments, in .worklaude by default", async () => {
  const {c} = mk("echo"); const r = await run(c, "claude", page.resume);
  const lines = r.out.split("\n"); eq(JSON.parse(lines[0]), expect(page.resume), "args"); eq(fs.realpathSync(lines[1].slice(4)), WL, "cwd"); eq(r.code, 0);
});
await t("spawn: cwd inside an allowed folder works, outside is refused", async () => {
  const {c} = mk("echo"); const r = await run(c, "claude", ["auth", "status"], {cwd: path.join(WL, "sub2") === 0 ? "" : WL});
  eq(r.code, 0);
  fs.mkdirSync(path.join(tmp, "worklaude-fill-9"), {recursive: true});
  const r2 = await run(c, "claude", ["auth", "status"], {cwd: path.join(tmp, "worklaude-fill-9")}); eq(fs.realpathSync(r2.out.split("\n")[1].slice(4)), path.join(tmp, "worklaude-fill-9"));
  for (const cwd of [outside, home, "/", tmp, path.join(WL, "link-dir"), path.join(WL, "inside.txt"), "~/Documents", "relative"]) refuses(() => c.spawn("claude", ["auth", "status"], {cwd}, {}), String(cwd));
});
await t("spawn: the usual folder is checked too: nothing starts beside a .claude folder", () => {
  const h = fs.mkdtempSync(path.join(base, "h-")); fs.mkdirSync(path.join(h, ".worklaude", ".claude"), {recursive: true});
  let e; try { createComputer({...mk("echo").o, home: h}).spawn("claude", ["auth", "status"], {}, {}); } catch (x){ e = x; } eq(e && e.code, "unsafe_folder");
});
// curl, one address at a time: each stop of a redirect is checked like the first
{
  const seen = path.join(work, "curl-seen"), web = path.join(work, "web.json"), fc = path.join(work, "fake-curl.mjs");
  fs.writeFileSync(fc, `import fs from "node:fs"; const a = process.argv.slice(2), u = a.at(-1); fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify(a) + "\\n");
const p = JSON.parse(fs.readFileSync(${JSON.stringify(web)}, "utf8"))[u] || {code: 200, body: "page of " + u}; const w = a[a.indexOf("-w") + 1];
if (p.hang) setInterval(() => {}, 1000); else process.stdout.write((p.body || "") + w.replaceAll("\\\\n", "\\n").replace("%{http_code}", String(p.code)).replace("%{url_effective}", u).replace("%{redirect_url}", p.to || ""));`);
  const names = {"private.example.com": ["10.0.0.5"], "mixed.example.com": ["93.184.216.34", "127.0.0.1"], "six.example.com": ["::1"], "mapped.example.com": ["::ffff:192.168.1.1"], "link.example.com": ["fe80::1"], "gone.example.com": null};
  const go = async (pages, first, o = {}) => { fs.writeFileSync(web, JSON.stringify(pages)); fs.rmSync(seen, {force: true});
    const c = createComputer({...mk("echo").o, curl: () => ({cmd: process.execPath, pre: [fc]}), lookup: async h => { if (names[h] === null) throw new Error("ENOTFOUND"); return names[h] || ["93.184.216.34"]; }});
    const r = o.with ? await o.with(c, first) : await run(c, "curl", [...CURL, first]); let asked = []; try { asked = fs.readFileSync(seen, "utf8").trim().split("\n").map(l => JSON.parse(l)); } catch {} return {...r, asked, urls: asked.map(a => a.at(-1))}; };
  await t("curl: a page comes back in the shape the page reads, asked for once, without following by itself", async () => {
    const r = await go({}, "https://jobs.example.com/1"); eq(r.out, "page of https://jobs.example.com/1\n200 https://jobs.example.com/1"); eq(r.code, 0); eq(r.urls, ["https://jobs.example.com/1"]);
    yes(!r.asked[0].some(x => /L|location/.test(x) && x.startsWith("-")), "no -L"); yes(r.asked[0].join(" ").includes("--resolve jobs.example.com:443:93.184.216.34"), "the address that was checked is the one used");
  });
  await t("curl: follows a redirect to another public address, and says where it ended", async () => {
    const r = await go({"https://a.example.com/": {code: 302, to: "https://b.example.com/x", body: "moved"}}, "https://a.example.com/"); eq(r.out, "page of https://b.example.com/x\n200 https://b.example.com/x"); eq(r.urls.length, 2);
  });
  await t("curl: never goes on to a private, local or other-port address, nor to a name that leads to one", async () => {
    for (const to of ["https://192.168.1.10/x", "https://192.168.1.10:8443/x", "https://127.0.0.1/", "https://[::1]/", "https://service.internal/", "https://printer.local/", "https://b.example.com:8443/", "http://b.example.com/", "file:///etc/passwd", "https://u:p@b.example.com/",
      "https://private.example.com/", "https://mixed.example.com/", "https://six.example.com/", "https://mapped.example.com/", "https://link.example.com/"]){
      const r = await go({"https://a.example.com/": {code: 302, to}}, "https://a.example.com/"); eq(r.urls, ["https://a.example.com/"], to); yes(r.code !== 0, "ends as failed: " + to); eq(r.out.split("\n").at(-1), "302 https://a.example.com/", to);
    }
    const r = await go({}, "https://private.example.com/"); eq(r.urls, [], "the first name too"); yes(r.code !== 0);
  });
  await t("curl: stops after six redirects; a name that can't be looked up is left to curl", async () => {
    const pages = {}; for (let i = 0; i < 20; i++) pages["https://a.example.com/" + i] = {code: 301, to: "https://a.example.com/" + (i + 1)};
    const r = await go(pages, "https://a.example.com/0"); eq(r.urls.length, 7); yes(r.code !== 0); eq((await go({}, "https://gone.example.com/")).urls.length, 1);
  });
  await t("curl: kill() and stopAll() end it, also between two addresses", async () => {
    for (const how of ["kill", "stopAll"]){ const r = await go({"https://a.example.com/": {code: 302, to: "https://b.example.com/"}, "https://b.example.com/": {hang: true}}, "https://a.example.com/", {with: (c, u) => new Promise(res => { let h; h = c.spawn("curl", [...CURL, u], {}, {onExit: code => res({code})}); h.end(); setTimeout(() => how === "kill" ? h.kill() : c.stopAll(), 700); })}); yes(r.code !== 0, how); }
  });
}
await t("spawn refuses names that are not claude, chrome or curl, and paths", () => {
  const {c} = mk("echo");
  for (const n of ["bash", "sh", "node", "/bin/sh", "/opt/homebrew/bin/claude", "claude.exe", "../claude", "Claude", "cmd", "powershell", "open", "", undefined, "constructor"]) refuses(() => c.spawn(n, ["auth", "status"], {}, {}), String(n));
});
await t("spawn refuses bad arguments for each program before starting anything", () => {
  const {c} = mk("echo");
  refuses(() => c.spawn("claude", ["-p", "--dangerously-skip-permissions", "--", "x"], {}, {})); refuses(() => c.spawn("curl", ["-o", "/tmp/x", "https://example.com"], {}, {}));
  refuses(() => c.spawn("chrome", ["--remote-debugging-port=1"], {}, {}));
});
await t("spawn: no claude installed gives no_claude", () => {
  const c = createComputer({...mk("echo").o, claude: () => null}); try { c.spawn("claude", ["auth", "status"], {}, {}); throw new Error("started"); } catch (e){ eq(e.code, "no_claude"); }
});
await t("spawn: a program that can't start reports onError, not a crash", async () => {
  const c = createComputer({...mk("echo").o, claude: () => ({cmd: path.join(work, "nope"), pre: []})}); const r = await run(c, "claude", ["auth", "status"]);
  yes(r.error && !/nope/.test(r.error), "message " + r.error);
});
await t("output in pieces that split a multi-byte character comes out whole", async () => {
  const {c} = mk("pieces"); const r = await run(c, "claude", ["auth", "status"]); eq(r.out, "héllo 😀 ñandú 日本語"); eq(r.err, "é");
});
await t("stdin: text is passed on to a normal run, including multi-byte text", async () => {
  const {c} = mk("stdin"); const r = await run(c, "claude", page.resume, {}, "Zoë 😀 ===POSTING 1===\n" + "x".repeat(200000)); yes(r.out.startsWith("IN:Zoë 😀") && r.out.length === 3 + "Zoë 😀 ===POSTING 1===\n".length + 200000, "got " + r.out.length);
});
await t("mcp serve: only checked lines get through, written again, one per line", async () => {
  const {c} = mk("mcp"); let out = ""; let done; const fin = new Promise(r => done = r);
  const h = c.spawn("claude", ["mcp", "serve"], {}, {onOut: s => out += s, onExit: done});
  await h.write(JSON.stringify(init) + "\n" + ' {"jsonrpc":"2.0",  "method":"notifications/initialized"}\r\n');
  await h.write(JSON.stringify(call({action: "list"})).slice(0, 30)); await sleep(30); await h.write(JSON.stringify(call({action: "list"})).slice(30) + "\n");
  await h.end(); await fin;
  const got = out.split("\n").filter(l => l.startsWith("GOT:")).map(l => JSON.parse(l.slice(4)));
  eq(got, [init, {jsonrpc: "2.0", method: "notifications/initialized"}, call({action: "list"})]); yes(/REST:$/m.test(out), "nothing left over: " + out);
});
await t("mcp serve: a line cut in half over two writes is held until complete, and a half line at the end is never sent", async () => {
  const {c} = mk("mcp"); let out = ""; let done; const fin = new Promise(r => done = r);
  const h = c.spawn("claude", ["mcp", "serve"], {}, {onOut: s => out += s, onExit: done}); const line = JSON.stringify(call({action: "get", trigger_id: "trig_01"}));
  await h.write(line.slice(0, 10)); await sleep(30); eq(out, "", "nothing yet"); await h.write(line.slice(10)); await sleep(30); eq(out, "", "still waiting for the end of the line");
  await h.write("\n"); await sleep(50); yes(out.startsWith("GOT:" + line), "line arrived " + out);
  await h.write(line.slice(0, 20)); await h.end(); await fin; yes(/REST:$/m.test(out), "half line dropped: " + out);
});
await t("mcp serve: refused lines never reach the program (Bash, Read, two in one line, bad JSON, batch, duplicates)", async () => {
  const {c} = mk("mcp"); let out = ""; let done; const fin = new Promise(r => done = r);
  const h = c.spawn("claude", ["mcp", "serve"], {}, {onOut: s => out += s, onExit: done});
  const g = JSON.stringify(call({action: "list"}));
  for (const w of [JSON.stringify({jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: "Bash", arguments: {command: "id"}}}) + "\n", JSON.stringify({jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: "Read", arguments: {file_path: "/etc/passwd"}}}) + "\n",
    g + g + "\n", "{bad\n", "[" + g + "]\n", '{"jsonrpc":"2.0","id":2,"method":"tools/call","method":"x"}\n', g + "\n" + JSON.stringify({jsonrpc: "2.0", id: 3, method: "tools/call", params: {name: "Bash", arguments: {}}}) + "\n"])
    await refusesA(() => h.write(w), w.slice(0, 40));
  await h.write(g + "\n"); await h.end(); await fin; const got = out.split("\n").filter(l => l.startsWith("GOT:"));
  eq(got.length, 1, "only the good line got through, the line before a bad one was held back too: " + out); eq(JSON.parse(got[0].slice(4)), call({action: "list"}));
  await refusesA(() => h.write(g + "\n"), "after end").catch(() => {}); // writes after end fail (any error)
});
await t("mcp serve: text that is not a string is refused, a line over the size limit is refused", async () => {
  const {c} = mk("mcp"); const h = c.spawn("claude", ["mcp", "serve"], {}, {}); let e1, e2;
  try { await h.write(5); } catch (e){ e1 = e; } yes(e1 && e1.code === "bad_input", "number");
  try { await h.write("x".repeat(5 * 1024 * 1024)); } catch (e){ e2 = e; } yes(e2 && e2.code === "not_allowed", "long");
  await h.kill();
});

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
for (const stubborn of [false, true]) await t("kill() ends the whole process tree" + (stubborn ? " (even a child that ignores the stop signal)" : ""), async () => {
  const pids = path.join(work, "pids" + stubborn); const {c} = mk("tree", {PIDS: pids, ...(stubborn ? {STUBBORN: "1"} : {})}); let out = "";
  const h = c.spawn("claude", ["-p", "--", "x"], {}, {onOut: s => out += s}); for (let i = 0; i < 100 && !out.includes("ready"); i++) await sleep(50);
  const [p, k] = fs.readFileSync(pids, "utf8").split(" ").map(Number); yes(alive(p) && alive(k), "both running");
  const t0 = Date.now(); await h.kill(); await sleep(100); yes(!alive(p), "parent gone"); yes(!alive(k), "child gone"); yes(Date.now() - t0 < 5000, "took " + (Date.now() - t0));
});
await t("stopAll() ends every run's whole tree, and busy() counts only runs with --chrome", async () => {
  const pa = path.join(work, "pa"), pb = path.join(work, "pb"); const a = mk("tree", {PIDS: pa}), b = mk("tree", {PIDS: pb});
  const comp = createComputer({...a.o, env: {...a.o.env}}); // one computer, two runs: the second one uses its own pid file through a wrapper script
  const script2 = path.join(work, "wrap.mjs"); fs.writeFileSync(script2, `process.env.PIDS = process.env.PIDS + (process.argv.includes("--chrome") ? "-chrome" : "-plain"); await import(${JSON.stringify(pathToFileURL(script).href)});`);
  const c2 = createComputer({...a.o, claude: () => ({cmd: process.execPath, pre: [script2]}), env: {...a.o.env, PIDS: path.join(work, "run")}});
  eq(c2.busy(), 0);
  const h1 = c2.spawn("claude", ["-p", "--", "plain"], {}, {}), h2 = c2.spawn("claude", page.runChromeNew, {}, {}), h3 = c2.spawn("claude", page.runChrome, {}, {});
  for (let i = 0; i < 100 && !(fs.existsSync(path.join(work, "run-chrome")) && fs.existsSync(path.join(work, "run-plain"))); i++) await sleep(50);
  eq(c2.busy(), 2, "two chrome runs, one plain"); yes(h1.pid && h2.pid && h3.pid);
  const pids = [...fs.readFileSync(path.join(work, "run-chrome"), "utf8").split(" "), ...fs.readFileSync(path.join(work, "run-plain"), "utf8").split(" ")].map(Number);
  await h2.kill(); eq(c2.busy(), 1, "one chrome run left");
  await c2.stopAll(); await sleep(100); eq(c2.busy(), 0); yes(pids.every(p => !alive(p)), "everything is gone: " + pids.map(alive));
  await comp.stopAll();
});
await t("busy() ends when a run ends by itself", async () => {
  const {c} = mk("echo"); const r = await run(c, "claude", page.runChromeNew); eq(r.code, 0); eq(c.busy(), 0);
});

// fs
await t("fs: write, read (text and base64), exists, readdir, copy, mkdir, rm inside the allowed places", async () => {
  const f = path.join(WL, "fsdir", "n.txt"); await cf.mkdir(path.join(WL, "fsdir"), {recursive: true}); await cf.writeFile(f, "héllo", "utf8");
  eq(await cf.readFile(f, "utf8"), "héllo"); eq(await cf.readFile(f, "base64"), Buffer.from("héllo").toString("base64")); eq(await cf.exists(f), true); eq(await cf.exists(f + "x"), false);
  await cf.writeFile(path.join(WL, "fsdir", "b.bin"), new Uint8Array([0, 1, 255]), undefined); eq(await cf.readFile(path.join(WL, "fsdir", "b.bin"), "base64"), "AAH/");
  await cf.writeFile(path.join(WL, "fsdir", "c.txt"), Buffer.from("zz").toString("base64"), "base64"); eq(await cf.readFile(path.join(WL, "fsdir", "c.txt")), "zz");
  eq((await cf.readdir(path.join(WL, "fsdir"))).map(e => e.name + e.isDirectory).sort(), ["b.binfalse", "c.txtfalse", "n.txtfalse"]);
  await cf.copyFile(f, path.join(WL, "fsdir", "copy.txt")); eq(await cf.readFile(path.join(WL, "fsdir", "copy.txt"), "utf8"), "héllo");
  await cf.rm(path.join(WL, "fsdir", "copy.txt")); eq(await cf.exists(path.join(WL, "fsdir", "copy.txt")), false);
  await cf.rm(path.join(WL, "fsdir"), {recursive: true, force: true}); eq(await cf.exists(path.join(WL, "fsdir")), false);
  await cf.rm(path.join(WL, "fsdir"), {force: true});
});
await t("fs: refuses outside paths, links out, bad options, copies out or in, and removing the allowed folder", async () => {
  const s = path.join(outside, "secret.txt");
  await refusesA(() => cf.readFile(s, "utf8")); await refusesA(() => cf.writeFile(path.join(outside, "x"), "x")); await refusesA(() => cf.exists(s)); await refusesA(() => cf.readdir(outside)); await refusesA(() => cf.mkdir(path.join(outside, "d"), {recursive: true}));
  await refusesA(() => cf.rm(s)); await refusesA(() => cf.rm(WL, {recursive: true, force: true})); await refusesA(() => cf.rm("~/.worklaude", {recursive: true}));
  await refusesA(() => cf.readFile(path.join(WL, "link-file"), "utf8")); await refusesA(() => cf.writeFile(path.join(WL, "link-file"), "x")); await refusesA(() => cf.readdir(path.join(WL, "link-dir")));
  await refusesA(() => cf.copyFile(path.join(WL, "inside.txt"), path.join(outside, "x"))); await refusesA(() => cf.copyFile(s, path.join(WL, "x")));
  await refusesA(() => cf.readFile(WL + "/../outside/secret.txt", "utf8"));
  eq(fs.readFileSync(s, "utf8"), "secret"); yes(fs.existsSync(WL), ".worklaude still there");
  let e; try { await cf.readFile(path.join(WL, "inside.txt"), "latin1"); } catch (x){ e = x; } eq(e && e.code, "bad_input");
  try { e = null; await cf.writeFile(path.join(WL, "w"), 5); } catch (x){ e = x; } eq(e && e.code, "bad_input");
  try { e = null; await cf.rm(path.join(WL, "inside.txt"), {recursive: "yes"}); } catch (x){ e = x; } eq(e && e.code, "bad_input");
});
await t("fs: the picked log and its neighbours work through the computer", async () => {
  const c = createComputer({...mk("echo").o, settings: pick}).fs; await c.writeFile(log, "a,b\n1,2\n", "utf8"); eq(await c.readFile(log, "utf8"), "a,b\n1,2\n");
  await c.copyFile(log, path.join(picked, "my log.backup-2026-12-25-feed.csv")); eq((await c.readdir(path.join(picked, "outreach_photos"))).length, 2);
  await refusesA(() => c.readdir(picked)); await refusesA(() => c.readFile(path.join(picked, "secret.txt"), "utf8"));
});

// host
const pdfs = []; const hostC = (more = {}) => createComputer({...mk("echo").o, ...more});
await t("openFile: allowed kinds only, and what is opened is the checked real path", async () => {
  const opened = []; const c = hostC({openPath: async p => { opened.push(p); return ""; }});
  await c.host.openFile(path.join(WL, "a.pdf")); await c.host.openFile("~/.worklaude/my.cv.final.pdf"); eq(opened, [path.join(WL, "a.pdf"), path.join(WL, "my.cv.final.pdf")]);
  for (const n of ["a.exe", "a.bat", "a.command", "a.lnk", "a.pdf.exe", "Thing.app", "a.sh"]) await refusesA(() => c.host.openFile(path.join(WL, n)), n);
  await refusesA(() => c.host.openFile(path.join(outside, "secret.txt"))); await refusesA(() => c.host.openFile(path.join(WL, "link-file")));
  eq(opened.length, 2);
  let e; try { await hostC({openPath: async () => "no app for it"}).host.openFile(path.join(WL, "a.pdf")); } catch (x){ e = x; } eq(e && e.code, "open_failed");
});
await t("openLink: https only, and what is opened is the parsed address", async () => {
  const opened = []; const c = hostC({openExternal: async u => { opened.push(u); }});
  await c.host.openLink("https://claude.ai/code/routines/trig_01"); eq(opened, ["https://claude.ai/code/routines/trig_01"]);
  for (const u of ["http://example.com", "file:///etc/passwd", "javascript:alert(1)", "claude://claude.ai/code/session_01", "https://user@example.com", "https://example.com/a b", 'https://example.com/"x', "https://example.com/'x", "https://localhost/x", "x"]) await refusesA(() => c.host.openLink(u), u);
  eq(opened.length, 1);
});
await t("openInChrome: starts Chrome with the address only (or nothing), through a list of arguments", async () => {
  const fakeChrome = path.join(work, "chrome"); fs.writeFileSync(fakeChrome, "x"); const calls = []; const c = hostC({chromePath: fakeChrome, launch: async (cmd, args) => { calls.push([cmd, args]); }});
  eq(c.host.has("chrome"), true); await c.host.openInChrome(""); await c.host.openInChrome("https://chromewebstore.google.com/detail/x");
  eq(calls, [[fakeChrome, []], [fakeChrome, ["https://chromewebstore.google.com/detail/x"]]]);
  for (const u of ["--new-window", "http://example.com", "file:///etc/passwd", "https://u:p@example.com", "--user-data-dir=/tmp/x https://example.com", "https://example.com/ --x", "javascript:1"]) await refusesA(() => c.host.openInChrome(u), u);
  eq(calls.length, 2);
  eq(hostC({chromePath: path.join(work, "missing")}).host.has("chrome"), false); let e; try { await hostC({chromePath: path.join(work, "missing")}).host.openInChrome(""); } catch (x){ e = x; } eq(e && e.code, "no_chrome");
});
await t("has(): claude, chrome, curl, anything else is false", () => {
  eq(hostC().host.has("claude"), true); eq(hostC({claude: () => null}).host.has("claude"), false); eq(hostC().host.has("bash"), false); eq(hostC().host.has("constructor"), false); eq(hostC().host.has(undefined), false);
});
await t("hasClaudeExt: only the extension's folder in a Chrome profile counts", () => {
  const h = fs.mkdtempSync(path.join(base, "h-")), c = () => createComputer({...mk("echo").o, home: h}).host.hasClaudeExt();
  const data = process.platform === "win32" ? path.join(h, "AppData", "Local", "Google", "Chrome", "User Data") : process.platform === "darwin" ? path.join(h, "Library", "Application Support", "Google", "Chrome") : path.join(h, ".config", "google-chrome");
  eq(c(), false); fs.mkdirSync(path.join(data, "Default", "Extensions", "someotherextension"), {recursive: true}); eq(c(), false);
  fs.mkdirSync(path.join(data, "Profile 2", "Extensions", "fcoeoabgfenejglbffodgkkbkcdhcgfn"), {recursive: true}); eq(c(), true);
  fs.rmSync(path.join(data, "Profile 2"), {recursive: true}); fs.mkdirSync(path.join(data, "Evil", "Extensions", "fcoeoabgfenejglbffodgkkbkcdhcgfn"), {recursive: true}); eq(c(), false);
});

// logo and quote
const resp = (body, o = {}) => ({status: o.status ?? 200, ok: (o.status ?? 200) === 200, headers: {get: k => o.headers && o.headers[k.toLowerCase()] || null}, arrayBuffer: async () => new Uint8Array(Buffer.from(body)).buffer});
await t("logo: asks exactly Google's icon address, gives base64, and gives '' on any failure", async () => {
  const seen = []; const png = Buffer.from("PNGDATA".repeat(30)); const c = hostC({fetch: async (u, o) => { seen.push(u); yes(o.redirect === "manual" && o.signal, "options"); return resp(png); }});
  eq(await c.host.logo("example.com"), png.toString("base64")); eq(seen, ["https://www.google.com/s2/favicons?domain=example.com&sz=128"]);
  for (const d of ["a.com&x=1", "a.com/../x", "localhost", "a b.com", "https://a.com", "", null, "a.com\n", "A.COM", "x".repeat(300) + ".com"]) eq(await c.host.logo(d), "", String(d));
  eq(seen.length, 1, "no request for a bad domain");
  eq(await hostC({fetch: async () => { throw new Error("offline"); }}).host.logo("example.com"), ""); eq(await hostC({fetch: async () => resp("x", {status: 404})}).host.logo("example.com"), "");
  eq(await hostC({fetch: async () => resp("x".repeat(1.1e6))}).host.logo("example.com"), "", "over 1 MB"); eq(await hostC({fetch: async () => resp("x", {headers: {"content-length": "5000000"}})}).host.logo("example.com"), "", "content-length over 1 MB");
});
await t("logo: follows a redirect only between Google's own hosts, at most 3", async () => {
  const seen = []; const redir = to => resp("", {status: 302, headers: {location: to}});
  eq(await hostC({fetch: async u => { seen.push(u); return seen.length === 1 ? redir("https://t1.gstatic.com/faviconV2?x=1") : resp("PNG"); }}).host.logo("example.com"), Buffer.from("PNG").toString("base64")); eq(seen[1], "https://t1.gstatic.com/faviconV2?x=1");
  for (const to of ["https://evil.com/x", "http://t1.gstatic.com/x", "https://gstatic.com.evil.com/x", "https://user@t1.gstatic.com/x", "https://t1.gstatic.com:8443/x", "file:///etc/passwd"]) { const s2 = []; eq(await hostC({fetch: async u => { s2.push(u); return redir(to); }}).host.logo("example.com"), "", to); eq(s2.length, 1, "did not follow " + to); }
  let n = 0; eq(await hostC({fetch: async () => { n++; return redir("https://t1.gstatic.com/x"); }}).host.logo("example.com"), ""); yes(n <= 4, "hops " + n);
});
await t("quote: asks exactly zenquotes' address, gives [{q,a}] or [] on any failure", async () => {
  const seen = []; const c = hostC({fetch: async u => { seen.push(u); return resp(JSON.stringify([{q: "Do it.", a: "Someone", h: "<blockquote>"}])); }});
  eq(await c.host.quote(), [{q: "Do it.", a: "Someone"}]); eq(seen, ["https://zenquotes.io/api/today"]);
  for (const body of ["not json", "{}", "[]", '[{"q":5,"a":"x"}]', "[null]"]) eq(await hostC({fetch: async () => resp(body)}).host.quote(), [], body);
  eq(await hostC({fetch: async () => { throw new Error("x"); }}).host.quote(), []); eq(await hostC({fetch: async () => resp("x", {status: 302, headers: {location: "https://evil.com"}})}).host.quote(), [], "redirect not followed");
  eq(await hostC({fetch: async () => resp("[" + "1,".repeat(600000) + "1]")}).host.quote(), [], "over 1 MB");
});
await t("logo and quote give up after 10 seconds", async () => {
  const slow = async (u, o) => new Promise((res, rej) => o.signal.addEventListener("abort", () => rej(new Error("aborted")))); const t0 = Date.now();
  const r = await Promise.race([hostC({fetch: slow}).host.quote(), sleep(12000).then(() => "late")]); eq(r, []); yes(Date.now() - t0 >= 9000 && Date.now() - t0 < 12000, "took " + (Date.now() - t0));
});

// ---- settings -------------------------------------------------------------------------------------------------------
const DEF = {applicationsCsv: "~/.worklaude/applications.csv", notesFile: "", openChromeOnPicks: false};
const sfile = path.join(base, "cfg", "settings.json");
await t("settings: missing or broken files give the defaults", async () => {
  eq(createSettings({file: sfile, pick: async () => ""}).get(), DEF);
  fs.mkdirSync(path.dirname(sfile), {recursive: true});
  for (const body of ["{", "", "null", "[]", "5", '"x"', "\0\0\0", '{"applicationsCsv":5,"notesFile":{},"openChromeOnPicks":"yes"}', '{"applicationsCsv":"relative.csv","notesFile":"../x","openChromeOnPicks":1}', '{"applicationsCsv":"/a/b.txt"}'])
  { fs.writeFileSync(sfile, body); eq(createSettings({file: sfile, pick: async () => ""}).get(), DEF, body); }
  fs.rmSync(sfile); fs.mkdirSync(sfile); eq(createSettings({file: sfile, pick: async () => ""}).get(), DEF, "a folder where the file should be"); fs.rmdirSync(sfile);
});
await t("settings: choose, clear, setOpenChrome work and persist (file 0600, no leftovers)", async () => {
  let want = path.join(picked, "my log.csv"); const s = createSettings({file: sfile, pick: async k => k === "log" ? want : notes});
  eq(await s.choose("log"), want); eq(await s.choose("notes"), notes); s.setOpenChrome(true);
  eq(createSettings({file: sfile, pick: async () => ""}).get(), {applicationsCsv: want, notesFile: notes, openChromeOnPicks: true});
  if (process.platform !== "win32") eq((fs.statSync(sfile).mode & 0o777).toString(8), "600");
  s.clear("log"); eq(s.get(), {applicationsCsv: DEF.applicationsCsv, notesFile: notes, openChromeOnPicks: true}); s.clear("notes"); s.setOpenChrome(false); eq(s.get(), DEF);
  eq(fs.readdirSync(path.dirname(sfile)).filter(n => n.endsWith(".tmp")), [], "no temporary files left");
});
await t("settings: a cancelled or unusable pick changes nothing", async () => {
  let want = ""; const s = createSettings({file: sfile, pick: async () => want});
  for (want of ["", null, undefined, "relative.csv", "/x/../y.csv", "/a/b.txt", 5, "\0"]) eq(await s.choose("log"), "", String(want));
  eq(s.get(), DEF);
});
await t("settings: unknown kinds and non-boolean switches are refused", async () => {
  const s = createSettings({file: sfile, pick: async () => "/x/y.csv"}); let n = 0;
  for (const k of ["other", "__proto__", "constructor", undefined]) { try { await s.choose(k); } catch (e){ n++; } try { s.clear(k); } catch (e){ n++; } }
  eq(n, 8); for (const v of ["true", 1, null, undefined]) { try { s.setOpenChrome(v); throw new Error("accepted"); } catch (e){ eq(e.code, "bad_input"); } } eq(s.get(), DEF);
});
await t("settings feed the file rules: the picked log is used as the person's choice", async () => {
  const s = createSettings({file: sfile, pick: async () => log}); await s.choose("log");
  const c = createComputer({...mk("echo").o, settings: s}); eq(await c.fs.readFile(path.join(picked, "outreach.csv"), "utf8"), "x"); await refusesA(() => c.fs.readFile(path.join(picked, "secret.txt"), "utf8"));
  s.clear("log"); await refusesA(() => c.fs.readFile(path.join(picked, "outreach.csv"), "utf8"));
});

fs.rmSync(base, {recursive: true, force: true});
console.log(failed ? `\n${failed} FAILED` : "\nall ok");
process.exit(failed ? 1 : 0);
