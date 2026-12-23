// Checks "Edit routine": a rename keeps what makes a shortlist a shortlist, and a changed schedule reaches the real
// routine on claude.ai (before the feed config is written), or says plainly why it did not.
// The pieces are cut out of worklaude.html. Everything around them is a stand-in: the form, Drive, and a Claude that
// only records what it was asked. The real claude command and the network are never used.
//   node tests/edit-check.mjs        (exit code 1 if a check fails)
import fs from "node:fs";
const page = fs.readFileSync(new URL("../worklaude.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function piece(start){
  const i = page.indexOf("\n" + start); if (i < 0) return "";
  const line = page.slice(i + 1, page.indexOf("\n", i + 1));
  if (/^(const|let) /.test(line) && line.trimEnd().endsWith(";")) return line;
  return line.split("{").length === line.split("}").length ? line : page.slice(i + 1, page.indexOf("\n}\n", i + 1) + 2);
}
const PIECES = ["function parseTimes(s){", "function validTz(tz)", "const noAccess = ", "function writeErrorText(e, what){", "function cronFrom(", "let schedAck = ", "const schedSig = ", "async function saveRoutine(ev){"];
const LOGIC = `let formState = null;\n${PIECES.map(piece).join("\n")}\nreturn {saveRoutine, ack: () => schedAck, setAck: v => { schedAck = v; }, state: () => formState, setState: v => { formState = v; }};`;

const OLD = {key:"job-shortlist", name:"Daily job shortlist", icon:"bell", tint:"blue", tz:"America/New_York", days:[1,2,3,4,5], times:[[8,0]],
  url:"https://claude.ai/code/routines/trig_abc123", cta:null, feedBlock:true, action:"fill"};
const ENV = (o = {}) => ({canChat: true, access: "granted", claude: "claude", ...o});

// One page: the routine on screen, what the form holds, and a log of what happened in what order.
function world({old = OLD, form = {}, env = {}, trigger = async () => ({})} = {}){
  const e = ENV(env), log = [], calls = [];
  const f = {name: old.name, days: old.days, times: old.times.map(([h, m]) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`).join(", "),
    tz: old.tz, url: old.url || "", icon: old.icon, ctal: "", ctau: "", ...form};
  const els = {"f-name":{value:f.name}, "f-times":{value:f.times}, "f-tz":{value:f.tz}, "f-url":{value:f.url}, "f-icon":{value:f.icon}, "f-ctal":{value:f.ctal}, "f-ctau":{value:f.ctau},
    formerr:{hidden:true, textContent:""}, savebtn:{disabled:false, textContent:"Save changes"}};
  const written = [];
  const stand = {
    $: id => els[id], document: {querySelectorAll: () => f.days.map(d => ({value: String(d)}))},
    safeUrl: u => /^https:\/\//.test(u) ? u : null, slug: s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-"), TINTS: ["blue", "green"], DRIVE: "drive", folderId: "folder",
    routines: [old], configFiles: [], configs: new Map(), configKeyOf: t => t.split("__")[1], cleanConfig: c => c, rebuildRoutines: () => {}, feedBlock: k => "block:" + k,
    render: () => {}, refresh: () => {}, esc: s => s, WHERE_PERMS: () => "the menu bar: Worklaude, then Permissions", ICONS: {},
    mcp: {callTool: async (srv, name, args) => { if (name === "create_file"){ log.push("write"); written.push(JSON.parse(args.textContent)); return {payload:{id:"new1"}}; } log.push(name); return {}; }},
    get canChat(){ return () => e.canChat; }, get access(){ return e.access; },
    findClaude: async () => { if (!e.claude) throw new Error("the claude command isn't installed on this computer"); return e.claude; },
    remoteTrigger: async (bin, req) => { calls.push(req); log.push("trigger"); return trigger(bin, req); },
  };
  // `access` is read as a plain name by the page, so it is passed in as one
  const names = Object.keys(stand).filter(k => k !== "canChat" && k !== "access");
  const P = new Function(...names, "canChat", "access", LOGIC)(...names.map(k => stand[k]), stand.canChat, e.access);
  P.setState({editing: old.key});
  return {P, els, calls, log, written, err: () => els.formerr.hidden ? "" : els.formerr.textContent, ev: {preventDefault(){}}};
}

let bad = 0;
const is = (name, got, want) => { const yes = JSON.stringify(got) === JSON.stringify(want); console.log((yes ? "ok   " : "FAIL ") + name + (yes ? "" : "  got " + JSON.stringify(got) + "  want " + JSON.stringify(want))); if (!yes) bad++; };
const run = async fn => { try { await fn(); } catch (e){ console.log("FAIL threw: " + (e && e.message)); bad++; } };

await run(async () => { // 1 rename keeps feed_block and action
  const w = world({form: {name: "Jobs for me"}});
  await w.P.saveRoutine(w.ev);
  is("rename: one config written", w.written.length, 1);
  is("rename: feed_block kept", w.written[0] && w.written[0].feed_block, true);
  is("rename: action kept", w.written[0] && w.written[0].action, "fill");
  is("rename: no trigger call", w.calls.length, 0);
});
await run(async () => { // plain routine: nothing added
  const w = world({old: {...OLD, feedBlock: false, action: "apply", key: "news", url: null}, form: {name: "News 2", url: ""}});
  await w.P.saveRoutine(w.ev);
  is("plain routine: no feed_block added", w.written[0] && "feed_block" in w.written[0], false);
  is("plain routine: no action added", w.written[0] && "action" in w.written[0], false);
});
await run(async () => { // same schedule written another way: no call
  const w = world({form: {times: "08:00", days: [5, 4, 3, 2, 1]}});
  await w.P.saveRoutine(w.ev);
  is("same days and times in another order: no trigger call", [w.calls.length, w.written.length], [0, 1]);
});
await run(async () => { // changed schedule: right cron, before the write
  const w = world({form: {times: "09:30", days: [1, 3], tz: "Europe/Berlin"}});
  await w.P.saveRoutine(w.ev);
  is("changed schedule: one update with the cron only", w.calls, [{action: "update", trigger_id: "trig_abc123", body: {cron_expression: "CRON_TZ=Europe/Berlin 30 9 * * 1,3"}}]);
  is("changed schedule: trigger first, then the config", w.log, ["trigger", "write"]);
  is("changed schedule: config has the new schedule and the kept fields", [w.written[0].days, w.written[0].times, w.written[0].tz, w.written[0].feed_block, w.written[0].action], [[1, 3], [[9, 30]], "Europe/Berlin", true, "fill"]);
});
await run(async () => { // every day, two times with the same minute
  const w = world({form: {times: "08:15, 19:15", days: [0, 1, 2, 3, 4, 5, 6]}});
  await w.P.saveRoutine(w.ev);
  is("every day, two hours: one cron", w.calls[0] && w.calls[0].body.cron_expression, "CRON_TZ=America/New_York 15 8,19 * * *");
});
await run(async () => { // failed update writes nothing
  const w = world({form: {times: "09:00"}, trigger: async () => { throw new Error("HTTP 500"); }});
  await w.P.saveRoutine(w.ev);
  is("failed update: nothing written", w.written.length, 0);
  is("failed update: says it was not changed and why", /not changed/.test(w.err()) && /HTTP 500/.test(w.err()), true);
  is("failed update: button back, form still open", [w.els.savebtn.disabled, w.els.savebtn.textContent, w.P.state() && w.P.state().editing], [false, "Save changes", "job-shortlist"]);
  is("failed update: no em dash", /\u2014/.test(w.err()), false);
});
await run(async () => { // not in the app
  const w = world({form: {times: "09:00"}, env: {canChat: false}});
  await w.P.saveRoutine(w.ev);
  is("not in the app: nothing written, no call", [w.written.length, w.calls.length], [0, 0]);
  is("not in the app: points to claude.ai and the second press", /claude\.ai/.test(w.err()) && /Save again/.test(w.err()), true);
  await w.P.saveRoutine(w.ev);
  is("second press: saved for the page only, still no call", [w.written.length, w.calls.length, w.written[0] && w.written[0].times], [1, 0, [[9, 0]]]);
});
await run(async () => { // no full access
  const w = world({form: {times: "09:00"}, env: {access: "denied"}});
  await w.P.saveRoutine(w.ev);
  is("no full access: nothing written, no call", [w.written.length, w.calls.length], [0, 0]);
  is("no full access: names where to turn it on", /Permissions/.test(w.err()), true);
  w.els["f-times"].value = "10:00"; await w.P.saveRoutine(w.ev);
  is("changing the schedule again asks again", [w.written.length, /Save again/.test(w.err())], [0, true]);
  await w.P.saveRoutine(w.ev);
  is("then the second press saves", w.written.length, 1);
});
await run(async () => { // access turns out to be off when the call is made
  const w = world({form: {times: "09:00"}, trigger: async () => { throw new Error("EPERM: not allowed"); }});
  await w.P.saveRoutine(w.ev);
  is("EPERM from Claude: same page-only path", [w.written.length, /Save again/.test(w.err())], [0, true]);
});
await run(async () => { // one cron can't say it
  const w = world({form: {times: "08:00, 19:30"}});
  await w.P.saveRoutine(w.ev);
  is("08:00 and 19:30: no call, nothing written", [w.calls.length, w.written.length], [0, 0]);
  is("08:00 and 19:30: clear message", /same minutes/.test(w.err()), true);
  await w.P.saveRoutine(w.ev);
  is("asking twice does not slip through", [w.calls.length, w.written.length], [0, 0]);
});
await run(async () => { // no trigger link: nothing to keep in step
  const w = world({old: {...OLD, url: null}, form: {times: "09:00", url: ""}});
  await w.P.saveRoutine(w.ev);
  is("no routine link: saved, no call", [w.written.length, w.calls.length], [1, 0]);
});
await run(async () => { // adding a new routine
  const w = world({form: {name: "Fresh one", url: "https://claude.ai/code/routines/trig_zzz"}});
  w.P.setState({editing: null});
  await w.P.saveRoutine(w.ev);
  is("new routine: written once, no trigger call", [w.written.length, w.calls.length], [1, 0]);
  is("new routine: no feed_block or action", [w.written[0] && "feed_block" in w.written[0], w.written[0] && "action" in w.written[0]], [false, false]);
});
process.exit(bad ? 1 : 0);
