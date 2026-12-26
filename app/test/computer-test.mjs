// Tests for app/lib/rules.mjs, computer.mjs, settings.mjs. Stand-ins only: no real Claude Code, Chrome or browser.
//   node app/test/computer-test.mjs      (prints "ok ..." or "FAIL ...", exit code 1 if any fails)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import cp from "node:child_process";
import {fileURLToPath, pathToFileURL} from "node:url";
import {WlError, cleanEnv} from "../lib/common.mjs";
import * as rules from "../lib/rules.mjs";
import {JS_TOOL, REACH_SCRIPT, reachSettings} from "../lib/reach.mjs";
import {createComputer, chromePlaces} from "../lib/computer.mjs";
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
for (const d of [home, tmp, outside, picked, path.join(home, ".workamigo")]) fs.mkdirSync(d, {recursive: true});
const WL = path.join(home, ".workamigo");
const ctx = {home, tmp, settings: null};

// ---- today's starts, copied from the page's source lines ------------------------------------------------------------
const NO_TOOLS = "Bash,NotebookEdit,WebFetch,WebSearch,RemoteTrigger,Skill,Task,Agent"; // 06-upgrade-chrome.js
const TEXT = "A job ad that says: --dangerously-skip-permissions\n and `rm -rf ~`";
const CH = n => "mcp__claude-in-chrome__" + n;
const CHROME_LIST = ["tabs_context_mcp", "tabs_create_mcp", "navigate", "computer", "find", "read_page", "get_page_text", "form_input", "file_upload"].map(CH).join(",");
const page = {
  authStatus: ["auth", "status"],
  mcpServe: ["mcp", "serve"],
  resume: ["-p", "--model", "sonnet", "--output-format", "json", "--max-turns", "1", "--strict-mcp-config", "--tools=", "--", TEXT],            // 07-resume.js
  translate: ["-p", "--model", "haiku", "--output-format", "json", "--max-turns", "1", "--strict-mcp-config", "--tools=", "--", TEXT],        // 18-job-view.js
  defaultEnv: ["-p", "--setting-sources=", "--model", "haiku", "--output-format", "stream-json", "--verbose", "--max-turns", "3", "--strict-mcp-config", "--tools", "Skill", "--allowedTools", "Skill", "--disallowedTools", "Bash,Read,Write,Edit,WebFetch,WebSearch,RemoteTrigger", "--", TEXT], // 16-wizard-logic.js
  tailor: ["-p", "--model", "sonnet", "--output-format", "json", "--max-turns", "8", "--strict-mcp-config", "--tools", "WebSearch", "--allowedTools", "WebSearch", "--disallowedTools", "Bash,Read,Write,Edit,WebFetch,RemoteTrigger,Skill", "--", TEXT],
  fillPass: ["-p", "--model", "sonnet", "--output-format", "json", "--max-turns", "8", "--strict-mcp-config", "--tools", "Read", "--allowedTools", "Read(./**)", "--disallowedTools", "Bash,Write,Edit,WebFetch,WebSearch,RemoteTrigger,Skill,Glob,Grep", "--", TEXT],
  cloud: ["-p", "--cloud", "session_01AbC", "--output-format", "json", "--", TEXT],                                                              // 08-runs.js
  // claudeRun in 10-answers-briefs.js: with and without a session to carry on, with and without Chrome
  runChrome: ["-p", "--resume", "abc-123", "--chrome", "--output-format", "json", "--permission-mode", "dontAsk", "--tools", "Read,Edit", "--allowedTools", `${CHROME_LIST},Read(./**),Edit(./packets/acme/answers.txt)`, "--disallowedTools", NO_TOOLS, "--", "Read fill.md in the current folder and do exactly what it says."],
  runChromeNew: ["-p", "--setting-sources=", "--chrome", "--output-format", "json", "--permission-mode", "dontAsk", "--strict-mcp-config", "--tools", "Read,Edit", "--allowedTools", `${CHROME_LIST},Read(./**),Edit(./linkedin.txt)`, "--disallowedTools", NO_TOOLS, "--", "Read linkedin.md in the current folder and do exactly what it says."],
  runPlain: ["-p", "--output-format", "json", "--permission-mode", "dontAsk", "--tools", "Read,Edit,Write", "--allowedTools", "Read(./**),Edit(./base-resume.html)", "--disallowedTools", NO_TOOLS + "," + CH("javascript_tool"), "--", "Read resume.md in the current folder and do exactly what it says."],
};
// what the app adds to a -p run: no settings of the person's, strict MCP, dontAsk, and Bash and PowerShell off unless the run has no tools; a cloud run keeps user settings
const expect = a => {
  if (a[0] !== "-p") return a;
  const d = a.indexOf("--");
  if (a.includes("--cloud")) return [a[0], "--setting-sources", "user", ...a.slice(1)];
  const o = [a[0], "--setting-sources=", ...a.slice(1, d).filter(x => x !== "--setting-sources=")];
  if (!o.includes("--strict-mcp-config")) o.push("--strict-mcp-config");
  if (!o.includes("--permission-mode")) o.push("--permission-mode", "dontAsk");
  if (!o.includes("--tools=")){
    const at = o.indexOf("--disallowedTools");
    if (at < 0) o.push("--disallowedTools", "Bash,PowerShell");
    else { const have = o[at + 1].split(","); o[at + 1] = [...have, ...["Bash", "PowerShell"].filter(x => !have.includes(x))].join(","); }
  }
  return [...o, ...a.slice(d)];
};
for (const [k, a] of Object.entries(page)) await t("claudeArgs accepts the page's " + k, () => eq(accepts(() => rules.claudeArgs(a)), expect(a)));
await t("claudeArgs: every -p run gets --setting-sources= (none of the person's settings), strict MCP, dontAsk; Bash and PowerShell are off unless --tools=; a cloud run keeps user settings", () => {
  eq(rules.claudeArgs(["-p", "--tools=", "--", "x"]), ["-p", "--setting-sources=", "--tools=", "--strict-mcp-config", "--permission-mode", "dontAsk", "--", "x"]);
  eq(rules.claudeArgs(["-p", "--tools", "Read", "--", "x"]), ["-p", "--setting-sources=", "--tools", "Read", "--strict-mcp-config", "--permission-mode", "dontAsk", "--disallowedTools", "Bash,PowerShell", "--", "x"]);
  eq(rules.claudeArgs(["-p", "--tools", "Read", "--disallowedTools", "Bash", "--", "x"]).join(" "), "-p --setting-sources= --tools Read --disallowedTools Bash,PowerShell --strict-mcp-config --permission-mode dontAsk -- x");
  eq(rules.claudeArgs(["-p", "--setting-sources=", "--tools=", "--", "x"]).filter(x => x === "--setting-sources=").length, 1, "once, however it came");
  eq(rules.claudeArgs(["-p", "--tools=", "--setting-sources=", "--", "x"]).filter(x => x === "--setting-sources=").length, 1);
  eq(rules.claudeArgs(["-p", "--cloud", "s1", "--", "x"]), ["-p", "--setting-sources", "user", "--cloud", "s1", "--", "x"]);
  eq(rules.claudeArgs(["auth", "status"]), ["auth", "status"]);
  for (const f of [["--setting-sources", "user"], ["--setting-sources", "project"], ["--setting-sources", ""], ["--setting-sources=user"], ["--setting-sources=", "--setting-sources="], ["--setting-sources=project,local"]]) refuses(() => rules.claudeArgs(["-p", "--tools=", ...f, "--", "x"]), f.join(" "));
});
await t("claudeArgs: a -p run has to say which tools exist (--tools= or --tools list), not both", () => {
  refuses(() => rules.claudeArgs(["-p", "--", "x"]), "neither");
  refuses(() => rules.claudeArgs(["-p", "--tools=", "--tools", "Read", "--", "x"]), "both");
  refuses(() => rules.claudeArgs(["-p", "--tools", "Read", "--tools=", "--", "x"]), "both, other order");
  refuses(() => rules.claudeArgs(["-p", "--allowedTools", "Skill", "--", "x"]), "only an allow list");
  refuses(() => rules.claudeArgs(["-p", "--tools=Read", "--", "x"]), "--tools=Read");
});
for (const bad of ["", "Bash", "Read,Bash", "Read,PowerShell", "Glob", "Grep", "Read,Glob", "NotebookEdit", "WebFetch", "Task", "Agent", "read", "READ", "Read,", ",Read", "Read,Read", "Read, Edit", "Skill,Read", "Read,Skill", "WebSearch,Read", "Edit,WebSearch", "Skill,WebSearch", "Read,Edit,Write,WebSearch", "Read(./**)", "Edit(./a)", "mcp__claude-in-chrome__navigate", "default", "all", "*"])
  await t("claudeArgs refuses --tools " + JSON.stringify(bad), () => refuses(() => rules.claudeArgs(["-p", "--tools", bad, "--", "x"])));
for (const good of ["Read", "Edit", "Write", "WebSearch", "Skill", "Read,Edit", "Edit,Read", "Read,Edit,Write", "Write,Read"])
  await t("claudeArgs accepts --tools " + good, () => accepts(() => rules.claudeArgs(["-p", "--tools", good, "--", "x"])));
await t("claudeArgs: a cloud run takes none of the tool, chrome, resume or settings options", () => {
  for (const f of [["--tools=", ], ["--tools", "Read"], ["--allowedTools", "Skill"], ["--disallowedTools", "Bash"], ["--chrome"], ["--resume", "abc"], ["--setting-sources="], ["--permission-mode", "dontAsk"], ["--strict-mcp-config"]]) refuses(() => rules.claudeArgs(["-p", "--cloud", "s1", ...f, "--", "x"]), f.join(" "));
  accepts(() => rules.claudeArgs(["-p", "--cloud", "s1", "--output-format", "json", "--", "x"]));
});
const run1 = (...f) => ["-p", ...f, "--", "x"];
await t("claudeArgs: allowedTools must be tools the run has", () => {
  for (const [tl, al] of [["Read", "Edit(./a.txt)"], ["Read", "WebSearch"], ["Read", "Skill"], ["Edit", "Read(./**)"], ["Write", "Edit(./a.txt)"], ["Write", "Write"], ["Skill", "WebSearch"], ["WebSearch", "Skill"], ["Read", "Read(./**),Edit(./a.txt)"]])
    refuses(() => rules.claudeArgs(run1("--tools", tl, "--allowedTools", al)), tl + " / " + al);
  refuses(() => rules.claudeArgs(run1("--tools=", "--allowedTools", "Read(./**)")), "no tools, yet Read allowed");
  accepts(() => rules.claudeArgs(run1("--tools", "Write,Edit", "--allowedTools", "Edit(./a.txt)")), "Write may be a tool with only Edit(...) allowed");
  accepts(() => rules.claudeArgs(run1("--tools", "Read,Edit", "--allowedTools", "Read(./**),Edit(./a.txt),Edit(./p/b.txt)")));
});
await t("claudeArgs: Edit(...) is one exact file, never a folder or a pattern", () => {
  for (const e of ["Edit(./packets/**)", "Edit(./a/**)", "Edit(./*.txt)", "Edit(./a/*)", "Edit(./**)", "Edit(./)", "Edit(.)", "Edit(./a/)", "Edit(./a/../b)", "Edit(./.hidden)", "Edit(/etc/x)", "Edit(~/x)"])
    refuses(() => rules.claudeArgs(run1("--tools", "Edit", "--allowedTools", e)), e);
  eq(rules.claudeArgs(run1("--tools", "Edit", "--allowedTools", "Edit(./packets/acme/a.txt)")).includes("Edit(./packets/acme/a.txt)"), true);
});
await t("claudeArgs: Chrome tools one by one, and only with --chrome", () => {
  for (const n of ["tabs_context_mcp", "tabs_create_mcp", "tabs_close_mcp", "navigate", "computer", "find", "read_page", "get_page_text", "form_input", "file_upload", "browser_batch", "list_connected_browsers", "select_browser", "switch_browser"]){
    accepts(() => rules.claudeArgs(run1("--chrome", "--tools=", "--allowedTools", CH(n))), n);
    refuses(() => rules.claudeArgs(run1("--tools=", "--allowedTools", CH(n))), n + " without --chrome");
  }
  for (const n of ["javascript_tool", "upload_image", "gif_creator", "read_console_messages", "read_network_requests", "resize_window", "Navigate", "navigate ", "", "*", "navigate,", "../navigate", "navigate)"])
    refuses(() => rules.claudeArgs(run1("--chrome", "--tools=", "--allowedTools", CH(n))), "refused tool " + n);
  refuses(() => rules.claudeArgs(run1("--chrome", "--tools=", "--allowedTools", "mcp__claude-in-chrome")), "the whole server");
  refuses(() => rules.claudeArgs(run1("--chrome", "--tools=", "--allowedTools", "mcp__claude-in-chrome__")), "empty tool");
  refuses(() => rules.claudeArgs(run1("--chrome", "--tools=", "--allowedTools", "mcp__claude-in-chrome__navigate,mcp__claude-in-chrome")), "the server after a tool");
  refuses(() => rules.claudeArgs(run1("--chrome", "--tools=", "--allowedTools", "mcp__other__navigate")), "another server");
});
await t("claudeArgs: at most 30 allowed tools and 40 disallowed ones", () => {
  const ten = ["tabs_context_mcp", "tabs_create_mcp", "tabs_close_mcp", "navigate", "computer", "find", "read_page", "get_page_text", "form_input", "file_upload", "browser_batch", "list_connected_browsers", "select_browser", "switch_browser"].map(CH);
  const many = n => Array.from({length: n}, (_, i) => ten[i % ten.length]).join(",");
  accepts(() => rules.claudeArgs(run1("--chrome", "--tools=", "--allowedTools", many(30))), "30");
  refuses(() => rules.claudeArgs(run1("--chrome", "--tools=", "--allowedTools", many(31))), "31");
  const deny = n => Array.from({length: n}, (_, i) => ["Bash", "NotebookEdit", "WebFetch", "RemoteTrigger", "Task", "Agent", "PowerShell", "Glob", "Grep", ...ten, ...["javascript_tool", "upload_image", "gif_creator", "read_console_messages", "read_network_requests"].map(CH)][i % 28]).join(",");
  accepts(() => rules.claudeArgs(run1("--tools=", "--disallowedTools", deny(40))), "40");
  refuses(() => rules.claudeArgs(run1("--tools=", "--disallowedTools", deny(41))), "41");
});
await t("claudeArgs: disallowedTools may name the Chrome tools and the five refused ones", () => {
  accepts(() => rules.claudeArgs(run1("--tools=", "--disallowedTools", ["javascript_tool", "upload_image", "gif_creator", "read_console_messages", "read_network_requests", "navigate"].map(CH).join(","))));
  refuses(() => rules.claudeArgs(run1("--tools=", "--disallowedTools", CH("resize_window"))));
  refuses(() => rules.claudeArgs(run1("--tools=", "--disallowedTools", "mcp__other__x")));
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
const tools = v => ["-p", "--chrome", "--tools", "Read,Edit", "--allowedTools", v, "--", "x"];
for (const bad of ["Bash", "Bash(*)", "Read(~/**)", "Read(/etc/passwd)", "Read(../x)", "Read(./**/../../x)", "Read", "Edit(/etc/x)", "Edit(../x)", "Edit(./../x)", "Edit(./a/../../x)", "Edit(~/x)", "Edit(./**)", "Edit(./*)", "Edit(.)", "Edit(./)", "Edit(./x y)", "Edit", "Write(./x)",
  "Read(./**),Bash", "Read(./**),Edit(/etc/x)", "Edit(./a,Bash)", "Edit(./a),Bash", "Read(./**),,", "", ",", "mcp__claude-in-chrome,", "mcp__other", "mcp__claude-in-chrome__javascript_tool", "mcp__claude-in-chrome__", "WebSearch", "Skill", "Glob", "WebFetch", "Task", "Read(./**) ,Bash", "Read(./**)\nBash", "mcp__claude-in-chrome,Read(./**),Edit(./**/x)"])
  await t("claudeArgs refuses allowedTools " + JSON.stringify(bad), () => refuses(() => rules.claudeArgs(tools(bad))));
await t("claudeArgs refuses allowedTools given as a second list after an allowed one", () => refuses(() => rules.claudeArgs(["-p", "--tools", "Read", "--allowedTools", "Read(./**)", "--allowedTools", "Bash", "--", "x"])));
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
const init = {jsonrpc: "2.0", id: 1, method: "initialize", params: {protocolVersion: "2025-06-18", capabilities: {}, clientInfo: {name: "workamigo", version: "1"}}};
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
// connectors: only an update may carry them, and only Drive, Gmail and Calendar
const CONN = (name, o = {}) => ({connector_uuid: "uuid-" + name, name, url: "https://" + name.replace(/\W/g, "").toLowerCase() + ".example.com/mcp", permitted_tools: ["a", "b"], tool_policy_overrides: [], clear_tool_policy_overrides: true, transport_type: "http", ...o});
const upd = body => JSON.stringify(call({action: "update", trigger_id: "trig_01AbC", body}));
await t("mcpLine accepts an update with one to three of Drive, Gmail, Calendar (any spelling of the name)", () => {
  for (const mc of [[CONN("Google Drive")], [CONN("gmail")], [CONN("Google Calendar"), CONN("GMAIL")], [CONN("Google Drive"), CONN("Gmail"), CONN("Google Calendar")], [CONN("google-drive", {url: "https://d.example.com/m"})]])
    eq(JSON.parse(rules.mcpLine(upd({mcp_connections: mc}))).params.arguments.body.mcp_connections, mc);
  eq(JSON.parse(rules.mcpLine(upd({mcp_connections: [{connector_uuid: "u", name: "Gmail", url: "https://x.example.com/m"}]}))).params.arguments.body.mcp_connections.length, 1, "only the three required keys");
});
await t("mcpLine refuses connectors in a create, however harmless", () => refuses(() => rules.mcpLine(JSON.stringify(call({action: "create", body: {...NEW, mcp_connections: [CONN("Gmail")]}})))));
const longS = "a".repeat(501);
const BAD_CONN = {
  "none": [], "four": [CONN("Google Drive"), CONN("Gmail"), CONN("Google Calendar"), CONN("Gmail")], "the same one twice": [CONN("Gmail"), CONN("g m a i l")], "Slack": [CONN("Slack")], "Notion": [CONN("Notion")], "Gmail with more": [CONN("Gmail Pro")], "an empty name": [CONN("Gmail", {name: ""})], "digits for letters": [CONN("Gm4il")],
  "not a list": CONN("Gmail"), "a number": [5], "null": [null], "a list inside": [[CONN("Gmail")]],
  "an extra key": [CONN("Gmail", {command: "x"})], "headers": [CONN("Gmail", {headers: {a: "b"}})], "no uuid": [(({connector_uuid, ...r}) => r)(CONN("Gmail"))], "no name": [(({name, ...r}) => r)(CONN("Gmail"))], "no url": [(({url, ...r}) => r)(CONN("Gmail"))],
  "uuid not text": [CONN("Gmail", {connector_uuid: 5})], "name not text": [CONN("Gmail", {name: ["Gmail"]})], "an empty uuid": [CONN("Gmail", {connector_uuid: ""})],
  "http url": [CONN("Gmail", {url: "http://gmail.example.com/mcp"})], "localhost url": [CONN("Gmail", {url: "https://localhost/mcp"})], "ip url": [CONN("Gmail", {url: "https://10.0.0.1/mcp"})], "url with a login": [CONN("Gmail", {url: "https://a:b@gmail.example.com/"})], "url with a port": [CONN("Gmail", {url: "https://gmail.example.com:8443/"})], "file url": [CONN("Gmail", {url: "file:///etc/passwd"})], "url not text": [CONN("Gmail", {url: 5})],
  "a string of 501": [CONN("Gmail", {transport_type: longS})], "a long uuid": [CONN("Gmail", {connector_uuid: longS})], "a long tool name": [CONN("Gmail", {permitted_tools: [longS]})],
  "61 tools": [CONN("Gmail", {permitted_tools: Array.from({length: 61}, (_, i) => "t" + i)})], "61 overrides": [CONN("Gmail", {tool_policy_overrides: Array.from({length: 61}, () => "x")})],
};
for (const [n, mc] of Object.entries(BAD_CONN)) await t("mcpLine refuses connectors: " + n, () => refuses(() => rules.mcpLine(upd({mcp_connections: mc}))));
await t("mcpLine accepts 60 tools and strings of 500 in a connector", () => accepts(() => rules.mcpLine(upd({mcp_connections: [CONN("Gmail", {permitted_tools: Array.from({length: 60}, () => "a".repeat(500)), transport_type: "b".repeat(500)})]}))));
// an update's job_config is free, but the list of tools that are off has a shape
const jc = d => ({job_config: {ccr: {environment_id: "env_1", session_context: {model: "m", allowed_tools: ["Bash", "Read", "Anything(goes)"], disallowed_tools: d}, events: []}}});
await t("mcpLine: an update's job_config stays free, and disallowed_tools is up to 120 plain names", () => {
  accepts(() => rules.mcpLine(upd(jc(["Bash", "PowerShell", "mcp__claude-in-chrome__navigate", "a-b_c"])))); accepts(() => rules.mcpLine(upd(jc([])))); accepts(() => rules.mcpLine(upd(jc(Array.from({length: 120}, (_, i) => "T" + i)))));
  accepts(() => rules.mcpLine(upd({job_config: {ccr: {anything: [1, {a: 2}], session_context: {whatever: "x"}}}})));
  for (const bad of [Array.from({length: 121}, (_, i) => "T" + i), "Bash", [5], [null], [["Bash"]], ["Bash(*)"], [""], ["1Bash"], ["-Bash"], ["a b"], ["a".repeat(101)], ["Bash\n"], {a: 1}, null]) refuses(() => rules.mcpLine(upd(jc(bad))), JSON.stringify(bad).slice(0, 40));
});
await t("mcpLine: a create is as strict as before", () => {
  accepts(() => rules.mcpLine(JSON.stringify(call({action: "create", body: NEW}))));
  for (const b of [{...NEW, enabled: true}, {...NEW, mcp_connections: []}, (({enabled, ...r}) => r)(NEW), {...NEW, connectors: []}]) refuses(() => rules.mcpLine(JSON.stringify(call({action: "create", body: b}))));
});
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
await t("filePath allows .workamigo, and workamigo-* in the temporary folder, and ~/", () => {
  eq(F(path.join(WL, "inside.txt")), path.join(WL, "inside.txt"));
  eq(F("~/.workamigo/inside.txt"), path.join(WL, "inside.txt"));
  eq(F("~/.workamigo/not-yet/at/all.txt", "write"), path.join(WL, "not-yet/at/all.txt"));
  eq(F(path.join(tmp, "workamigo-fill-1", "x.md"), "write"), path.join(tmp, "workamigo-fill-1", "x.md"));
  eq(F(path.join(tmp, "workamigo-fill-1"), "rm"), path.join(tmp, "workamigo-fill-1"));
  eq(F(path.join(WL, "sub"), "cwd"), path.join(WL, "sub"));
});
await t("filePath refuses everything else", () => {
  for (const p of [path.join(outside, "secret.txt"), home, path.join(home, "Documents", "x"), path.join(home, ".ssh", "id_rsa"), path.join(home, ".workamigo-evil", "x"), WL + "x", tmp, path.join(tmp, "other"), path.join(tmp, "workamigo"), path.join(tmp, "xworkamigo-1", "a"), "/", "/etc/passwd", path.join(base, "tmp2")])
    refuses(() => F(p), p);
});
await t("filePath refuses .. in any place, and relative names", () => {
  for (const p of [WL + "/../x", WL + "/sub/../../.ssh/id", "~/.workamigo/../.ssh/x", "~/../x", WL + "/..", path.join(tmp, "workamigo-1", "..", "x"), WL + "\\..\\x", "..", "../x", "x.txt", "./x", "inside.txt"])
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
  for (const p of ["C:\\Users\\x\\.workamigo\\a", "C:/Users/x/a", "\\\\server\\share\\a", "//server/share/a", "\\\\?\\C:\\a", "\\\\.\\pipe\\x", "~root/x", "~", "~x/.workamigo/a", "~\\..\\x", "/tmp/x\\y", "file:///etc/passwd", ...(process.platform === "win32" ? [] : ["~/.workamigo\\x"])]) // on Windows \ is the ordinary separator
    refuses(() => F(p), p);
});
await t("filePath refuses a name with NUL or other control characters, empty, huge, and non-text", () => {
  for (const p of [WL + "/a\0b", WL + "/a\nb", "\0", "", " ".repeat(5000), WL + "/" + "a".repeat(5000), null, undefined, 5, {}, [WL], ["a"]])
    refuses(() => F(p), String(p).slice(0, 20));
});
await t("filePath refuses unknown kinds of use", () => { refuses(() => F(path.join(WL, "inside.txt"), "exec")); });
await t("filePath: no dot names, and no Claude instruction files, below the allowed folders (write, mkdir, rm, copy target)", async () => {
  for (const root of [WL, path.join(tmp, "workamigo-fill-3")]) for (const n of [".claude/settings.json", ".claude", ".mcp.json", ".hidden", "a/.claude/x", "a/.b/c", "CLAUDE.md", "claude.md", "Claude.MD", "CLAUDE.local.md", "claude.LOCAL.md", "AGENTS.md", "agents.md", "sub/Agents.Md", ".workamigo", "a/..foo"])
    for (const how of ["write", "mkdir", "rm"]) refuses(() => F(path.join(root, n), how), how + " " + n);
  refuses(() => F(WL + "/.claude/settings.json", "write"), "plain");
  await refusesA(() => cf.writeFile(path.join(WL, ".claude", "settings.json"), "{}")); await refusesA(() => cf.mkdir(path.join(WL, ".claude"), {recursive: true}));
  await refusesA(() => cf.copyFile(path.join(WL, "inside.txt"), path.join(WL, ".mcp.json"))); await refusesA(() => cf.copyFile(path.join(WL, "inside.txt"), path.join(WL, "CLAUDE.md")));
  fs.symlinkSync(path.join(WL, "sub"), path.join(WL, "linkto-sub")); refuses(() => F(path.join(WL, "linkto-sub", ".claude", "x"), "write"), "through a link inside");
  fs.mkdirSync(path.join(WL, "sub", "ok")); fs.symlinkSync(path.join(WL, "sub", "ok"), path.join(WL, "dotlink")); F(path.join(WL, "dotlink", "x.txt"), "write");
  for (const n of ["a.txt", "base-resume.html", "packets/acme/cover.html", "chrome-pdf/Default/x", "my.cv.pdf", "x-claude.md", "claude.md.txt", "applications.csv"]) { F(path.join(WL, n), "write"); F(path.join(tmp, "workamigo-fill-3", n), "write"); }
  F(WL, "mkdir"); F(path.join(tmp, "workamigo-fill-3"), "mkdir"); F(path.join(tmp, "workamigo-fill-3"), "rm");
  F(path.join(WL, "inside.txt"), "read"); F(path.join(WL, ".claude", "x"), "read"); // reading is not the danger
});
await t("cwd: a folder with .claude, .mcp.json or CLAUDE.md in it, or in its allowed parent, is refused as unsafe_folder", async () => {
  const bad = async d => { try { F(d, "cwd"); } catch (e){ return e; } return null; };
  const mk2 = (d, n, dir) => { fs.mkdirSync(d, {recursive: true}); const p = path.join(d, n); dir ? fs.mkdirSync(p) : fs.writeFileSync(p, "x"); return p; };
  const a = path.join(WL, "cw1"), b = path.join(WL, "cw2", "deep"), c = path.join(tmp, "workamigo-cw", "inner");
  for (const [d, n, dir] of [[a, ".claude", true], [a, ".mcp.json"], [a, "CLAUDE.md"], [a, "claude.local.md"], [a, "Agents.md"]]) { const p = mk2(d, n, dir); const e = await bad(d); yes(e && e.code === "unsafe_folder" && e.message.includes(n), n + " " + (e && e.code)); fs.rmSync(p, {recursive: true}); eq(await bad(d), null, "clean again"); }
  fs.mkdirSync(b, {recursive: true}); fs.writeFileSync(path.join(WL, "cw2", "CLAUDE.md"), "x"); let e = await bad(b); yes(e && e.code === "unsafe_folder", "parent holds it"); fs.rmSync(path.join(WL, "cw2", "CLAUDE.md"));
  fs.mkdirSync(path.join(tmp, "workamigo-cw", ".claude"), {recursive: true}); fs.mkdirSync(c, {recursive: true}); e = await bad(c); yes(e && e.code === "unsafe_folder", "tmp parent"); eq(e.message.includes(".claude"), true);
  const C2 = createComputer(early); try { C2.spawn("claude", ["auth", "status"], {cwd: c}, {}); throw new Error("started"); } catch (x){ eq(x.code, "unsafe_folder"); }
  fs.writeFileSync(path.join(WL, "CLAUDE.md"), "x"); e = await bad(path.join(WL, "sub")); yes(e && e.code === "unsafe_folder", "root of .workamigo"); fs.rmSync(path.join(WL, "CLAUDE.md"));
  fs.rmSync(path.join(tmp, "workamigo-cw"), {recursive: true}); eq(await bad(WL), null);
});
await t("the allowed folders themselves can't be removed", () => {
  refuses(() => F(WL, "rm"), ".workamigo"); refuses(() => F("~/.workamigo", "rm"), "~/.workamigo"); refuses(() => F(WL + "/", "rm"), "with a slash"); refuses(() => F(WL + "/./", "rm"), "dot");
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
const CURL = ["-g", "-s", "-m", "15", "--proto", "=https", "-A", "Mozilla/5.0", "-w", "\\n%{http_code} %{redirect_url}"];
await t("curlArgs accepts the page's exact shape", () => {
  eq(rules.curlArgs([...CURL, "https://boards-api.greenhouse.io/v1/boards/acme/jobs/123?pay_transparency=true"]), [...CURL, "https://boards-api.greenhouse.io/v1/boards/acme/jobs/123?pay_transparency=true"]);
  eq(rules.curlArgs([...CURL, "https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/ext/job/X_1"]).length, 11);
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
  refuses(() => rules.curlArgs([...CURL.map(x => x === "-s" ? "-so" : x), u]), "other letters");
  refuses(() => rules.curlArgs([...CURL.slice(1), u]), "no -g");
  refuses(() => rules.curlArgs([...CURL.map(x => x === "-g" ? "-L" : x), u]), "-L instead of -g");
  refuses(() => rules.curlArgs([...CURL.map(x => x === "-s" ? "-sL" : x), u]), "-sL");
  refuses(() => rules.curlArgs([...CURL, "--max-redirs", "6", u]), "the old redirect options");
  refuses(() => rules.curlArgs([...CURL.map(x => x.startsWith("\\n") ? "\\n%{http_code} %{url_effective}" : x), u]), "the old -w text");
  refuses(() => rules.curlArgs([...CURL, "https://example.com/" + "a".repeat(1981)]), "an address of 2001 characters");
  eq(rules.curlArgs([...CURL, "https://example.com/" + "a".repeat(1980)]).at(-1).length, 2000, "2000 is fine");
  eq(rules.curlArgs([...CURL, "https://example.com/a[1-9999].html?x={a,b}"]).slice(0, 10), CURL, "brackets stay in the address, -g keeps curl from expanding them");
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
else if (mode === "lock"){ // what Claude Code would do with the lock: read --settings, run its hook, show the answer
  const a = process.argv.slice(2), file = a[a.indexOf("--settings") + 1], set = JSON.parse(fs.readFileSync(file, "utf8")), hook = set.hooks.PreToolUse[0].hooks[0];
  const said = hook.shell === "powershell" ? cp.execFileSync("powershell.exe", ["-NoProfile", "-Command", hook.command], {encoding: "utf8"}) : cp.execFileSync("/bin/sh", ["-c", hook.command], {encoding: "utf8"});
  process.stdout.write(JSON.stringify({a, file, set, said: JSON.parse(said), mode: fs.statSync(file).mode & 0o777}));
}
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
await t("spawn runs claude with the checked arguments, in .workamigo by default", async () => {
  const {c} = mk("echo"); const r = await run(c, "claude", page.resume);
  const lines = r.out.split("\n"); eq(JSON.parse(lines[0]), expect(page.resume), "args"); eq(fs.realpathSync(lines[1].slice(4)), WL, "cwd"); eq(r.code, 0);
});
await t("spawn: cwd inside an allowed folder works, outside is refused", async () => {
  const {c} = mk("echo"); const r = await run(c, "claude", ["auth", "status"], {cwd: path.join(WL, "sub2") === 0 ? "" : WL});
  eq(r.code, 0);
  fs.mkdirSync(path.join(tmp, "workamigo-fill-9"), {recursive: true});
  const r2 = await run(c, "claude", ["auth", "status"], {cwd: path.join(tmp, "workamigo-fill-9")}); eq(fs.realpathSync(r2.out.split("\n")[1].slice(4)), path.join(tmp, "workamigo-fill-9"));
  for (const cwd of [outside, home, "/", tmp, path.join(WL, "link-dir"), path.join(WL, "inside.txt"), "~/Documents", "relative"]) refuses(() => c.spawn("claude", ["auth", "status"], {cwd}, {}), String(cwd));
});
await t("spawn: the usual folder is checked too: nothing starts beside a .claude folder", () => {
  const h = fs.mkdtempSync(path.join(base, "h-")); fs.mkdirSync(path.join(h, ".workamigo", ".claude"), {recursive: true});
  let e; try { createComputer({...mk("echo").o, home: h}).spawn("claude", ["auth", "status"], {}, {}); } catch (x){ e = x; } eq(e && e.code, "unsafe_folder");
});
// curl: one request per call, redirects are the page's to follow, every name is looked up and checked here
{
  const seen = path.join(work, "curl-seen"), web = path.join(work, "web.json"), fc = path.join(work, "fake-curl.mjs");
  fs.writeFileSync(fc, `import fs from "node:fs"; const a = process.argv.slice(2), u = a.at(-1); fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify(a) + "\\n");
const p = JSON.parse(fs.readFileSync(${JSON.stringify(web)}, "utf8"))[u] || {code: 200, body: "page of " + u}; const w = a[a.indexOf("-w") + 1];
if (p.hang) setInterval(() => {}, 1000); else process.stdout.write((p.body || "") + w.replaceAll("\\\\n", "\\n").replace("%{http_code}", String(p.code)).replace("%{redirect_url}", p.to || ""));`);
  const names = {"private.example.com": ["10.0.0.5"], "mixed.example.com": ["93.184.216.34", "127.0.0.1"], "six.example.com": ["::1"], "mapped.example.com": ["::ffff:192.168.1.1"], "link.example.com": ["fe80::1"], "gone.example.com": null, "empty.example.com": []};
  const mkc = () => createComputer({...mk("echo").o, curl: () => ({cmd: process.execPath, pre: [fc]}), lookup: async h => { if (names[h] === null) throw new Error("ENOTFOUND"); return h in names ? names[h] : ["93.184.216.34"]; }});
  const readSeen = () => { try { return fs.readFileSync(seen, "utf8").trim().split("\n").map(l => JSON.parse(l)); } catch { return []; } };
  const go = async (pages, first, o = {}) => { fs.writeFileSync(web, JSON.stringify(pages)); fs.rmSync(seen, {force: true});
    const c = mkc(); const r = o.with ? await o.with(c, first) : await run(c, "curl", [...CURL, first]); const asked = readSeen(); return {...r, asked, urls: asked.map(a => a.at(-1))}; };
  await t("curl: a page comes back in the shape the page reads, asked for once, without following by itself", async () => {
    const r = await go({}, "https://jobs.example.com/1"); eq(r.out, "page of https://jobs.example.com/1\n200 "); eq(r.code, 0); eq(r.urls, ["https://jobs.example.com/1"]);
    yes(!r.asked[0].some(x => /^-[a-zA-Z]*L/.test(x) || x === "--location"), "no -L"); yes(r.asked[0].includes("-g"), "-g: no curl globbing"); yes(r.asked[0].join(" ").includes("--resolve jobs.example.com:443:93.184.216.34"), "the address that was checked is the one used");
  });
  await t("curl: a redirect is NOT followed: the page gets the new address and asks again", async () => {
    const r = await go({"https://a.example.com/": {code: 302, to: "https://b.example.com/x", body: "moved"}}, "https://a.example.com/"); eq(r.out, "moved\n302 https://b.example.com/x"); eq(r.urls, ["https://a.example.com/"]); eq(r.code, 0);
  });
  await t("curl: square brackets in the address are not expanded (-g)", async () => {
    const u = "https://jobs.example.com/a[1-500].html?x={a,b,c}"; const r = await go({}, u); eq(r.urls, [new URL(u).href]); eq(r.asked.length, 1); yes(r.asked[0].includes("-g"));
  });
  await t("curl: every address comes through the check: private, local, mixed and mapped answers never start curl", async () => {
    for (const h of ["private.example.com", "mixed.example.com", "six.example.com", "mapped.example.com", "link.example.com"]){ const r = await go({}, "https://" + h + "/"); eq(r.urls, [], h); eq(r.code, 7, h); eq(r.out, "", h); }
    for (const u of ["https://192.168.1.10/x", "https://127.0.0.1/", "https://[::1]/", "https://service.internal/", "https://printer.local/", "https://b.example.com:8443/", "http://b.example.com/", "file:///etc/passwd", "https://u:p@b.example.com/"]) refuses(() => mkc().spawn("curl", [...CURL, u], {}, {}), u);
    eq(readSeen().length, 0);
  });
  await t("curl: a name that can't be looked up (or comes back empty) ends with exit code 6 and curl is never started", async () => {
    for (const h of ["gone.example.com", "empty.example.com"]){ const r = await go({}, "https://" + h + "/"); eq(r.code, 6, h); eq(r.urls, [], h); eq(r.error, null); }
  });
  await t("curl: kill() and stopAll() and stopCurl() end it", async () => {
    for (const how of ["kill", "stopAll", "stopCurl"]){ const r = await go({"https://a.example.com/": {hang: true}}, "https://a.example.com/", {with: (c, u) => new Promise(res => { let h; h = c.spawn("curl", [...CURL, u], {}, {onExit: code => res({code})}); h.end(); const t0 = Date.now(), tick = setInterval(() => { let on = 0; try { on = readSeen().length; } catch {} if (!on && Date.now() - t0 < 20000) return; clearInterval(tick); how === "kill" ? h.kill() : c[how](); }, 50); })}); yes(r.code !== 0, how); eq(r.urls.length, 1, how); }
  });
  await t("curl: stopCurl() ends curl runs and leaves a Claude run alone", async () => {
    fs.writeFileSync(web, JSON.stringify({"https://a.example.com/": {hang: true}})); const c = createComputer({...mk("sleep").o, curl: () => ({cmd: process.execPath, pre: [fc]}), lookup: async () => ["93.184.216.34"]});
    let curlOver = false; const h = c.spawn("curl", [...CURL, "https://a.example.com/"], {}, {onExit: () => { curlOver = true; }}); let claudeOver = false;
    const k = c.spawn("claude", ["-p", "--tools=", "--", "x"], {}, {onExit: () => { claudeOver = true; }}); await sleep(600); await c.stopCurl(); await sleep(200);
    yes(curlOver, "curl ended"); yes(!claudeOver, "claude kept going"); await k.kill(); void h;
  });
  await t("curl: at most 8 at once, the rest wait their turn", async () => {
    fs.writeFileSync(web, JSON.stringify(Object.fromEntries(Array.from({length: 12}, (_, i) => ["https://h" + i + ".example.com/", {hang: true}])))); fs.rmSync(seen, {force: true}); const c = mkc();
    for (let i = 0; i < 12; i++) c.spawn("curl", [...CURL, `https://h${i}.example.com/`], {}, {});
    for (let i = 0; i < 200 && (() => { try { return readSeen().length; } catch { return 0; } })() < 8; i++) await sleep(100); await sleep(500); eq(readSeen().length, 8, "eight started"); await c.stopAll(); await sleep(200);
    eq(readSeen().length, 8, "none of the waiting ones started after they were ended");
  });
  await t("curl: a waiting one starts when a place is free", async () => {
    fs.writeFileSync(web, JSON.stringify(Object.fromEntries([...Array.from({length: 8}, (_, i) => ["https://h" + i + ".example.com/", {hang: true}]), ["https://last.example.com/", {code: 200, body: "last"}]]))); fs.rmSync(seen, {force: true}); const c = mkc(); const hs = [];
    for (let i = 0; i < 8; i++) hs.push(c.spawn("curl", [...CURL, `https://h${i}.example.com/`], {}, {}));
    const last = run(c, "curl", [...CURL, "https://last.example.com/"]); await sleep(700); eq(readSeen().length, 8, "the ninth waits"); await hs[0].kill(); const r = await last; eq(r.out, "last\n200 "); await c.stopAll();
  });
  await t("curl: 400 in ten minutes, then it refuses", async () => {
    const c = mkc(); for (let i = 0; i < 400; i++) c.spawn("curl", [...CURL, "https://empty.example.com/" + i], {}, {}); refuses(() => c.spawn("curl", [...CURL, "https://empty.example.com/x"], {}, {}), "the 401st");
    await sleep(100); refuses(() => c.spawn("curl", [...CURL, "https://empty.example.com/y"], {}, {}), "still, a moment later");
  });
  await t("curl: ends after 15 seconds in all", async () => {
    const t0 = Date.now(); const r = await go({"https://a.example.com/": {hang: true}}, "https://a.example.com/"); const took = Date.now() - t0; eq(r.code, 28); yes(took > 13000 && took < 18000, "took " + took);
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
  const h = c.spawn("claude", ["-p", "--tools=", "--", "x"], {}, {onOut: s => out += s}); for (let i = 0; i < 100 && !out.includes("ready"); i++) await sleep(50);
  const [p, k] = fs.readFileSync(pids, "utf8").split(" ").map(Number); yes(alive(p) && alive(k), "both running");
  const t0 = Date.now(); await h.kill(); await sleep(100); yes(!alive(p), "parent gone"); yes(!alive(k), "child gone"); yes(Date.now() - t0 < 5000, "took " + (Date.now() - t0));
});
await t("stopAll() ends every run's whole tree, and busy() counts only runs with --chrome", async () => {
  const pa = path.join(work, "pa"), pb = path.join(work, "pb"); const a = mk("tree", {PIDS: pa}), b = mk("tree", {PIDS: pb});
  const comp = createComputer({...a.o, env: {...a.o.env}}); // one computer, two runs: the second one uses its own pid file through a wrapper script
  const script2 = path.join(work, "wrap.mjs"); fs.writeFileSync(script2, `process.env.PIDS = process.env.PIDS + (process.argv.includes("--chrome") ? "-chrome" : "-plain"); await import(${JSON.stringify(pathToFileURL(script).href)});`);
  const c2 = createComputer({...a.o, claude: () => ({cmd: process.execPath, pre: [script2]}), env: {...a.o.env, PIDS: path.join(work, "run")}});
  eq(c2.busy(), 0);
  const h1 = c2.spawn("claude", ["-p", "--tools=", "--", "plain"], {}, {}), h2 = c2.spawn("claude", page.runChromeNew, {}, {}), h3 = c2.spawn("claude", page.runChrome, {}, {});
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
  await refusesA(() => cf.rm(s)); await refusesA(() => cf.rm(WL, {recursive: true, force: true})); await refusesA(() => cf.rm("~/.workamigo", {recursive: true}));
  await refusesA(() => cf.readFile(path.join(WL, "link-file"), "utf8")); await refusesA(() => cf.writeFile(path.join(WL, "link-file"), "x")); await refusesA(() => cf.readdir(path.join(WL, "link-dir")));
  await refusesA(() => cf.copyFile(path.join(WL, "inside.txt"), path.join(outside, "x"))); await refusesA(() => cf.copyFile(s, path.join(WL, "x")));
  await refusesA(() => cf.readFile(WL + "/../outside/secret.txt", "utf8"));
  eq(fs.readFileSync(s, "utf8"), "secret"); yes(fs.existsSync(WL), ".workamigo still there");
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
  await c.host.openFile(path.join(WL, "a.pdf")); await c.host.openFile("~/.workamigo/my.cv.final.pdf"); eq(opened, [path.join(WL, "a.pdf"), path.join(WL, "my.cv.final.pdf")]);
  for (const n of ["a.exe", "a.bat", "a.command", "a.lnk", "a.pdf.exe", "Thing.app", "a.sh"]) await refusesA(() => c.host.openFile(path.join(WL, n)), n);
  await refusesA(() => c.host.openFile(path.join(outside, "secret.txt"))); await refusesA(() => c.host.openFile(path.join(WL, "link-file")));
  eq(opened.length, 2);
  let e; try { await hostC({openPath: async () => "no app for it"}).host.openFile(path.join(WL, "a.pdf")); } catch (x){ e = x; } eq(e && e.code, "open_failed");
});
await t("the lock's answer is read whatever the person's folder is called, here and as Windows would", async () => {
  for (const name of ["D\u2019Angelo O'Neil", "\u2018Zo\u00eb\u201b \u201atest $HOME `x`"]){
    const d = path.join(base, name); fs.mkdirSync(d, {recursive: true});
    const hook = f => JSON.parse(fs.readFileSync(f, "utf8")).hooks.PreToolUse[0].hooks[0], h = hook(reachSettings(d, 7));
    const said = process.platform === "win32" ? cp.execFileSync("powershell.exe", ["-NoProfile", "-Command", h.command], {encoding: "utf8"}) : cp.execFileSync("/bin/sh", ["-c", h.command], {encoding: "utf8"});
    eq(JSON.parse(said).hookSpecificOutput.updatedInput, {action: "javascript_exec", tabId: 7, text: REACH_SCRIPT}, name);
    const c = hook(reachSettings(d, 7, true)).command, inside = /ReadAllText\('([\s\S]*)'\)\)$/.exec(c)[1]; // PowerShell reads two quotes in a row as one, and ends the text at a single one, curly or not
    eq(inside.replace(/['\u2018-\u201b]{2}/g, "").match(/['\u2018-\u201b]/), null, "a quote on its own"); eq(inside.replace(/(['\u2018-\u201b])\1/g, "$1"), path.join(d, "answer.json"), "the same path");
  }
});
await t("dragFile: only a real PDF straight inside one job's folder; from the person; not twice in a row", async () => {
  const job = path.join(WL, "packets", "job-one"), deep = path.join(job, "more"), other = path.join(WL, "packets", "job-two"); for (const d of [deep, other]) fs.mkdirSync(d, {recursive: true});
  const good = path.join(job, "cv.pdf"); fs.writeFileSync(good, "%PDF-1.4\n"); fs.writeFileSync(path.join(job, "cv.txt"), "x"); fs.writeFileSync(path.join(job, "cv.pdf.exe"), "x"); fs.writeFileSync(path.join(WL, "packets", "loose.pdf"), "%PDF-1.4\n"); fs.writeFileSync(path.join(deep, "deep.pdf"), "%PDF-1.4\n"); fs.writeFileSync(path.join(WL, "top.pdf"), "%PDF-1.4\n");
  fs.writeFileSync(path.join(outside, "away.pdf"), "%PDF-1.4\n"); fs.mkdirSync(path.join(job, "folder.pdf"), {recursive: true});
  try { fs.symlinkSync(path.join(outside, "away.pdf"), path.join(job, "link.pdf")); fs.symlinkSync(good, path.join(other, "alias.pdf")); fs.symlinkSync(outside, path.join(WL, "packets", "job-link")); } catch {}
  fs.writeFileSync(path.join(job, "notes.pdf"), "# my notes\n"); fs.writeFileSync(path.join(job, "empty.pdf"), ""); fs.writeFileSync(path.join(outside, "twin.pdf"), "%PDF-1.4\n"); fs.linkSync(path.join(outside, "twin.pdf"), path.join(job, "twin.pdf")); // not a PDF inside; a second name of a file elsewhere
  const started = []; let now = 1000, looking = true; const mkd = () => hostC({drag: (r, who) => { started.push([r, who]); }, focused: () => looking, now: () => now});
  const c = mkd(); eq(await c.host.dragFile(good, "sender"), true); eq(started, [[good, "sender"]], "starts from the checked real path");
  now += 600; eq(await c.host.dragFile(path.join(job, ".", "cv.pdf")), true, "after 500 ms again"); eq(started.length, 2);
  const bad = ["", 5, null, {}, [good], ...["notes.pdf", "empty.pdf", "twin.pdf"].map(n => path.join(job, n)), path.join(job, "cv.txt"), path.join(job, "cv.pdf.exe"), job, path.join(job, "folder.pdf"), path.join(job, "nope.pdf"), job + path.sep + ".." + path.sep + "job-one" + path.sep + "cv.pdf", path.join(WL, "packets", "loose.pdf"), path.join(deep, "deep.pdf"), path.join(WL, "top.pdf"),
    path.join(outside, "away.pdf"), path.join(job, "link.pdf"), path.join(other, "alias.pdf"), path.join(WL, "packets", "job-link", "away.pdf"), "~/.workamigo/packets/job-one/cv.pdf:x", good + ":stream", good + ".", good + " ", "\\\\server\\share\\packets\\j\\a.pdf", "//server/share/packets/j/a.pdf", "relative/cv.pdf", good + "\u0000"];
  for (const b of bad){ now += 600; await refusesA(() => c.host.dragFile(b), JSON.stringify(b)); }
  now += 600; await c.host.dragFile(good); await refusesA(() => c.host.dragFile(good), "twice within 500 ms"); now += 499; await refusesA(() => c.host.dragFile(good), "499 ms"); now += 2; await c.host.dragFile(good);
  now += 600; looking = false; await refusesA(() => c.host.dragFile(good), "window not in front"); looking = true; await c.host.dragFile(good);
  await refusesA(() => hostC({now: () => now}).host.dragFile(good), "no way to start a drag given"); eq(started.length, 5, "nothing else started");
  const hh = fs.mkdtempSync(path.join(base, "h-")); fs.mkdirSync(path.join(hh, ".workamigo", "packets", "j"), {recursive: true}); const f2 = path.join(hh, ".workamigo", "packets", "j", "a.pdf"); fs.writeFileSync(f2, "%PDF-1.4\n");
  eq(rules.dragArgs(f2, {home: hh}), f2); refuses(() => rules.dragArgs(f2, {home}), "another home's folder"); refuses(() => rules.dragArgs(f2, {}), "no home");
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
await t("Chrome on Windows is found however Windows spells its folders' names (it says ProgramFiles, and the clean copy of the environment is an ordinary object)", () => {
  const at = d => d + "\\Google\\Chrome\\Application\\chrome.exe";
  const real = {ProgramFiles: "C:\\Program Files", "ProgramFiles(x86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local"};
  const all = [at("C:\\Program Files"), at("C:\\Program Files (x86)"), at("C:\\Users\\a\\AppData\\Local")];
  eq(chromePlaces(real), all); eq(chromePlaces(cleanEnv(real, home)), all);
  eq(chromePlaces({PROGRAMFILES: "C:\\Program Files", "PROGRAMFILES(X86)": "C:\\Program Files (x86)", LocalAppData: "C:\\Users\\a\\AppData\\Local"}), all);
  eq(chromePlaces({}), []); eq(chromePlaces({ProgramFiles: ""}), []);
});
if (process.platform === "win32") await t("Windows: the app itself finds a Chrome that is in Program Files", () => {
  const pf = path.join(work, "Program Files"), exe = path.join(pf, "Google", "Chrome", "Application", "chrome.exe"); fs.mkdirSync(path.dirname(exe), {recursive: true}); fs.writeFileSync(exe, "x");
  const none = {...process.env}; for (const k of Object.keys(none)) if (/^(programfiles.*|programw6432|localappdata)$/i.test(k)) delete none[k];
  eq(hostC({env: cleanEnv({...none, ProgramFiles: pf}, home)}).host.has("chrome"), true); eq(hostC({env: cleanEnv(none, home)}).host.has("chrome"), false);
});
if (process.platform === "win32" && fs.existsSync("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe")) await t("Windows: the real Chrome on this computer is found with this computer's own environment", () => eq(hostC({env: cleanEnv(process.env, home)}).host.has("chrome"), true));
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

// ---- a folder from before the app had this name ----
await t("the app's folder: .workamigo, or the one made under the first name when that is the only one", async () => {
  const old = "." + ("Work" + "laude").toLowerCase(), h = fs.mkdtempSync(path.join(base, "old-")), conf = () => createSettings({file: path.join(h, "s.json"), pick: async () => "", home: h}).get();
  const F = (p, how = "read") => rules.filePath(p, how, {home: h, tmp});
  eq([conf().folder, conf().applicationsCsv], [".workamigo", "~/.workamigo/applications.csv"], "nothing there"); refuses(() => F("~/" + old + "/cv.pdf"), "the old one, not there");
  fs.mkdirSync(path.join(h, old)); fs.writeFileSync(path.join(h, old, "cv.pdf"), "x");
  eq([conf().folder, conf().applicationsCsv], [old, "~/" + old + "/applications.csv"], "only the old one"); eq(F("~/" + old + "/cv.pdf"), path.join(fs.realpathSync(h), old, "cv.pdf")); refuses(() => F("~/.workamigo/x"), "the other one");
  const c = createComputer({...mk("echo").o, home: h}); await run(c, "claude", ["auth", "status"]); eq(fs.existsSync(path.join(h, ".workamigo")), false, "no second folder");
  fs.mkdirSync(path.join(h, ".workamigo")); eq(conf().folder, ".workamigo", "both"); refuses(() => F("~/" + old + "/cv.pdf"), "both: only the new one");
});

// ---- settings -------------------------------------------------------------------------------------------------------
const DEF = {applicationsCsv: "~/.workamigo/applications.csv", notesFile: "", openChromeOnPicks: false, folder: ".workamigo"};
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
  eq(createSettings({file: sfile, pick: async () => ""}).get(), {applicationsCsv: want, notesFile: notes, openChromeOnPicks: true, folder: DEF.folder});
  if (process.platform !== "win32") eq((fs.statSync(sfile).mode & 0o777).toString(8), "600");
  s.clear("log"); eq(s.get(), {applicationsCsv: DEF.applicationsCsv, notesFile: notes, openChromeOnPicks: true, folder: DEF.folder}); s.clear("notes"); s.setOpenChrome(false); eq(s.get(), DEF);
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

// what the app saves under ~/.workamigo is private to this person (not on Windows)
if (process.platform !== "win32"){
  const mode = f => fs.statSync(f).mode & 0o777;
  await t("files: new files in .workamigo are 0600, folders it makes are 0700, an old open file and the folder are tightened", async () => {
    const h = fs.mkdtempSync(path.join(base, "priv-")), w = path.join(h, ".workamigo"); fs.mkdirSync(w, {mode: 0o755}); fs.chmodSync(w, 0o755);
    fs.writeFileSync(path.join(w, "old.txt"), "x"); fs.chmodSync(path.join(w, "old.txt"), 0o644);
    const c = createComputer({...mk("echo").o, home: h}); eq(mode(w), 0o700, "the folder is tightened at start");
    await c.fs.writeFile(path.join(w, "new.txt"), "secret"); eq(mode(path.join(w, "new.txt")), 0o600, "new file");
    await c.fs.writeFile(path.join(w, "old.txt"), "again"); eq(mode(path.join(w, "old.txt")), 0o600, "old file written again");
    await c.fs.writeFile(path.join(w, "bytes.bin"), new Uint8Array([1, 2]), undefined); eq(mode(path.join(w, "bytes.bin")), 0o600);
    await c.fs.mkdir(path.join(w, "a", "b"), {recursive: true}); eq(mode(path.join(w, "a")), 0o700, "folder"); eq(mode(path.join(w, "a", "b")), 0o700, "inner folder");
    fs.writeFileSync(path.join(w, "src.txt"), "s", {mode: 0o644}); await c.fs.copyFile(path.join(w, "src.txt"), path.join(w, "a", "copy.txt")); eq(mode(path.join(w, "a", "copy.txt")), 0o600, "copy");
    await c.fs.writeFile(path.join(w, "a", "deep.txt"), "d"); eq(mode(path.join(w, "a", "deep.txt")), 0o600);
  });
  await t("files: the folder that starts a run is made 0700, and a symlink named .workamigo is not followed by the tightening", async () => {
    const h = fs.mkdtempSync(path.join(base, "priv-")); const c = createComputer({...mk("echo").o, home: h}); await run(c, "claude", ["auth", "status"]); eq(mode(path.join(h, ".workamigo")), 0o700);
    const h2 = fs.mkdtempSync(path.join(base, "priv-")), far = path.join(h2, "far"); fs.mkdirSync(far, {mode: 0o755}); fs.chmodSync(far, 0o755); fs.symlinkSync(far, path.join(h2, ".workamigo")); createComputer({...mk("echo").o, home: h2}); eq(mode(far), 0o755, "left alone");
  });
  await t("files: files outside .workamigo (the person's own log) keep the mode they have", async () => {
    const d = fs.mkdtempSync(path.join(base, "own-")), f = path.join(d, "my log.csv"); fs.writeFileSync(f, "a\n"); fs.chmodSync(f, 0o644);
    const c = createComputer({...mk("echo").o, settings: {get: () => ({applicationsCsv: f, notesFile: ""})}}); await c.fs.writeFile(f, "b\n"); eq(mode(f), 0o644); eq(fs.readFileSync(f, "utf8"), "b\n");
    await c.fs.copyFile(f, path.join(WL, "log-copy.csv")); eq(mode(path.join(WL, "log-copy.csv")), 0o600); eq(mode(f), 0o644);
  });
}

// ---- the one script a run may start in a page (app/lib/reach.mjs) ----
const REACH = ["-p", "--resume", "abc-123", "--chrome", "--output-format", "json", "--setting-sources=", "--strict-mcp-config", "--permission-mode", "dontAsk", "--tools=", "--reach-upload", "502242791", "--", TEXT];
await t("reach-upload: always the same start, whatever the page says about tools", () => {
  const a = rules.claudeArgs(REACH), val = f => a[a.indexOf(f) + 1].split(",");
  eq(val("--allowedTools"), ["Read(./**)", ...["tabs_context_mcp", "find", "read_page", "file_upload", "list_connected_browsers", "select_browser"].map(CH)], "allowed");
  const never = val("--disallowedTools"); for (const n of ["browser_batch", "navigate", "computer", "form_input", "upload_image", "read_network_requests", "read_console_messages"]) eq(never.includes(CH(n)), true, n);
  eq([never.includes(CH("javascript_tool")), val("--allowedTools").includes(CH("javascript_tool")), a[a.indexOf("--tools") + 1], a.at(-1), a.includes("--strict-mcp-config"), a[a.indexOf("--permission-mode") + 1]], [false, false, "Read", TEXT, true, "dontAsk"], "a rule against the script would beat the lock; one that allows it would be no lock");
});
await t("reach-upload: refused in any other shape", () => {
  const swap = (f, ...to) => REACH.flatMap(x => x === f ? to : [x]);
  for (const bad of ["0", "-1", "1.5", "12a", "", "1,2", "1 2", "9".repeat(13), "x.json"]) refuses(() => rules.claudeArgs(swap("502242791", bad)), "tab " + bad);
  refuses(() => rules.claudeArgs(swap("--tools=", "--tools=", "--allowedTools", CH("browser_batch"))), "with its own tools");
  refuses(() => rules.claudeArgs(swap("--tools=", "--tools", "Read")), "with files");
  refuses(() => rules.claudeArgs(swap("--tools=", "--tools=", "--disallowedTools", "Bash")), "with its own refusals");
  refuses(() => rules.claudeArgs(REACH.filter(x => x !== "--resume" && x !== "abc-123")), "not carrying on a run");
  refuses(() => rules.claudeArgs(["-p", "--cloud", "s1", "--reach-upload", "5", "--", "x"]), "in the cloud");
  refuses(() => rules.claudeArgs(swap("--reach-upload", "--settings")), "the page's own settings");
  refuses(() => rules.claudeArgs(["-p", "--chrome", "--tools=", "--allowedTools", CH("javascript_tool"), "--", "x"]), "the script tool by name");
});
await t("reach-upload: Claude Code gets the lock, whose answer is the fixed script and this tab, and nothing stays behind", async () => {
  const {c} = mk("lock"), r = await run(c, "claude", REACH); eq([r.code, r.err], [0, ""]);
  const x = JSON.parse(r.out), h = x.set.hooks.PreToolUse;
  eq([h.length, h[0].matcher, h[0].hooks.length, h[0].hooks[0].onFailure], [1, JS_TOOL, 1, "block"], "one lock, on that tool, that refuses when it fails");
  eq(x.said, {hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: {action: "javascript_exec", tabId: 502242791, text: REACH_SCRIPT}}}, "its answer");
  eq([x.a.includes("--reach-upload"), fs.existsSync(x.file), fs.existsSync(path.dirname(x.file))], [false, false, false], "the app's own flag, and the folder afterwards");
  if (process.platform !== "win32") eq(x.mode, 0o600);
  for (const how of ["write", "read", "mkdir", "rm", "list"]) refuses(() => rules.filePath(how === "write" || how === "read" ? x.file : path.dirname(x.file), how, ctx), "the page: " + how);
});

fs.rmSync(base, {recursive: true, force: true});
console.log(failed ? `\n${failed} FAILED` : "\nall ok");
process.exit(failed ? 1 : 0);
