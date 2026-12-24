// Tests for app/lib/drive.mjs and drive-cache.mjs, with the stand-in for Claude Code. node app/test/drive-test.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {fileURLToPath} from "node:url";
import {createDrive} from "../lib/drive.mjs";

const FAKE = fileURLToPath(new URL("./fake-claude.mjs", import.meta.url)), D = "Google Drive";
const nap = ms => new Promise(r => setTimeout(r, ms));
let failed = 0, n = 0;
const ok = (cond, what) => { n++; if (!cond) failed++; console.log(cond ? "ok  " : "FAIL", what); };
const caught = async p => { try { await p; return null; } catch (e){ return e; } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const roots = [];

function world(extra = {}){
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wl-drive-test-")); roots.push(root);
  const w = {root, fake: path.join(root, "fake"), tmp: path.join(root, "tmp"), cacheDir: path.join(root, "cache"), t: 1e12};
  fs.mkdirSync(w.fake); fs.mkdirSync(w.tmp);
  const put = (f, v) => fs.writeFileSync(path.join(w.fake, f), JSON.stringify(v));
  w.files = (v) => v ? put("drive.json", v) : JSON.parse(fs.readFileSync(path.join(w.fake, "drive.json"), "utf8"));
  w.mode = v => put("mode.json", v);
  w.log = () => { try { return fs.readFileSync(path.join(w.fake, "calls.log"), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
  w.starts = () => w.log().filter(l => l.kind === "start" && l.args[0] === "-p").length;
  w.calls = () => w.log().filter(l => l.kind === "call");
  w.files([]); w.mode({});
  w.env = {...process.env, WL_FAKE_DIR: w.fake, ...(extra.env || {})};
  w.drive = createDrive({claude: extra.claude || (() => ({cmd: process.execPath, pre: [FAKE]})), cacheDir: w.cacheDir, env: w.env, tmp: w.tmp, now: () => w.t,
    visible: () => w.visible !== false, retryPauseMs: 5, verifyPauseMs: 20, ...extra.opts});
  return w;
}
const file = (id, title, text, extra = {}) => ({id, title, parentId: "P", mimeType: "text/plain", createdTime: "2026-01-01T00:00:00.000Z", text, ...extra});
const view = id => `https://drive.google.com/file/d/${id}/view`;
const search = (w, q = "trashed = false", o) => w.drive.callTool(D, "search_files", {query: q}, o);
const create = (w, a, o) => w.drive.callTool(D, "create_file", {parentId: "P", contentMimeType: "text/plain", ...a}, o);
const liveFiles = (w, title) => w.files().filter(f => f.title === title && !f.trashed);

// ---- bundling and matching
{
  const w = world(); w.files([1, 2, 3].map(i => file("id" + i, "f" + i, "text " + i)));
  const r = await Promise.all([1, 2, 3].map(i => w.drive.callTool(D, "read_file_content", {fileId: "id" + i}, {cache: false})));
  ok(w.starts() === 1 && w.calls().length === 3, "calls within 50 ms share one start of Claude Code");
  ok(r.every((x, i) => x.payload.fileContent === "text " + (i + 1)), "each caller gets its own file");
  const L = w.log().find(l => l.kind === "start" && l.args[0] === "-p");
  ok(L.env.nonblocking === "0" && L.env.timeout === "20000", "every start sets MCP_CONNECTION_NONBLOCKING=0 and the connect timeout");
  await w.drive.close();
}
{
  const w = world(); w.files(Array.from({length: 31}, (_, i) => file("id" + i, "f" + i, "t" + i)));
  const r = await Promise.all(Array.from({length: 31}, (_, i) => w.drive.callTool(D, "read_file_content", {fileId: "id" + i}, {cache: false})));
  ok(w.starts() === 2 && r.every((x, i) => x.payload.fileContent === "t" + i), "at most 30 calls to a start, the 31st goes in another");
  await w.drive.close();
}
{
  const w = world({env: {ANTHROPIC_API_KEY: "secret-key"}}); w.files([file("a", "a", "x")]);
  await search(w, "trashed = false", {cache: false});
  ok(w.log().find(l => l.kind === "start").env.apiKey === false, "a key in the environment doesn't reach Claude Code");
  await w.drive.close();
}
{
  const w = world(); w.files([1, 2, 3].map(i => file("id" + i, "f" + i, "text " + i))); w.mode({shuffle: true, ownHook: true});
  const r = await Promise.all([1, 2, 3].map(i => w.drive.callTool(D, "read_file_content", {fileId: "id" + i}, {cache: false})));
  ok(r.every((x, i) => x.payload.fileContent === "text " + (i + 1)), "answers coming in another order, and the person's own hook, still go to the right caller");
  w.mode({mixUp: true});
  const m = await Promise.all([1, 2, 3].map(i => caught(w.drive.callTool(D, "read_file_content", {fileId: "id" + i}, {cache: false}))));
  ok(m.filter(Boolean).length >= 1 && m.every(e => !e || e.code === "upstream_error"), "an answer for another file is upstream_error");
  const got = await Promise.all([1, 2, 3].map(i => w.drive.callTool(D, "read_file_content", {fileId: "id" + i}, {cache: false}).then(x => x.payload.fileContent, () => null)));
  ok(got.every((c, i) => c === null || c === "text " + (i + 1)), "no caller got text that belongs to another file");
  await w.drive.close();
}
// ---- not connected
{
  const w = world(); w.files([1, 2, 3].map(i => file("id" + i, "f" + i, "t" + i))); w.mode({notConnectedTimes: 2});
  const r = await Promise.all([1, 2, 3].map(i => w.drive.callTool(D, "read_file_content", {fileId: "id" + i}, {cache: false})));
  const c = w.calls();
  ok(r.every((x, i) => x.payload.fileContent === "t" + (i + 1)), "calls that got 'not connected' are asked again and answer");
  ok(w.starts() === 2 && c.length === 5 && c.filter(x => !x.ok).length === 2, "only the two that got it were repeated (5 calls in 2 starts)");
  w.mode({notConnectedTimes: 1000});
  const e = await caught(search(w, "trashed = false", {cache: false}));
  ok(e && e.code === "server_not_connected", "gives up with server_not_connected");
  await w.drive.close();
}
// ---- saves
{
  const w = world();
  const r = await create(w, {title: "a.txt", textContent: "hello"});
  ok(r.payload.id && liveFiles(w, "a.txt").length === 1, "a save returns the id of the new file");
  await w.drive.close();
}
{
  const w = world(); w.mode({unclearSave: true});
  const r = await create(w, {title: "unclear.json", contentMimeType: "application/json", textContent: '{"a":1}'});
  ok(liveFiles(w, "unclear.json").length === 1 && r.payload.id === liveFiles(w, "unclear.json")[0].id, "an unclear answer that did arrive: found by title, not saved twice");
  await w.drive.close();
}
{
  const w = world(); w.mode({unclearSave: "lost"});
  const r = await create(w, {title: "lost.txt", textContent: "x"});
  ok(liveFiles(w, "lost.txt").length === 1 && r.payload.id, "no answer at all, but it was saved: returns that file, one copy");
  await w.drive.close();
}
{
  const w = world(); w.mode({unclearSave: "notSaved"});
  const e = await caught(create(w, {title: "never.txt", textContent: "x"}));
  ok(e && e.code === "server_unavailable" && liveFiles(w, "never.txt").length === 0, "an answer that didn't arrive and a file that isn't there: an error, nothing saved");
  w.mode({}); await create(w, {title: "never.txt", textContent: "x"});
  ok(liveFiles(w, "never.txt").length === 1, "and asking again saves it once");
  await w.drive.close();
}
{
  const w = world(); w.mode({down: true});
  const e = await caught(create(w, {title: "down.txt", textContent: "x"}));
  ok(e && e.code === "server_unavailable", "no internet: server_unavailable");
  await w.drive.close();
}
{
  const w = world(); w.mode({doubleSave: true, unclearSave: true});
  const r = await create(w, {title: "twice.txt", textContent: "x"});
  const all = w.files().filter(f => f.title === "twice.txt");
  ok(all.length === 2 && liveFiles(w, "twice.txt").length === 1 && liveFiles(w, "twice.txt")[0].id === r.payload.id && all[0].id === r.payload.id, "a doubled save leaves one file, the older one");
  await w.drive.close();
}
{
  const w = world(); w.mode({doubleSave: true});
  await create(w, {title: "clear-twice.txt", textContent: "x"});
  ok(liveFiles(w, "clear-twice.txt").length === 2, "(known limit) a doubled save with a clear answer isn't noticed");
  const r = await create(w, {title: "Folder", contentMimeType: "application/vnd.google-apps.folder", parentId: undefined});
  ok(liveFiles(w, "Folder").length === 1 && r.payload.id === liveFiles(w, "Folder")[0].id, "a doubled folder is found and only the oldest is kept");
  await w.drive.close();
}
{ // a stranger shares a folder or file with the same name, made just before: it is never taken for the person's own, nor touched
  const w = world(), at = new Date(Date.now() - 30000).toISOString(), FOLDER = "application/vnd.google-apps.folder"; w.t = Date.now();
  w.files([file("theirs", "Worklaude", "", {parentId: undefined, mimeType: FOLDER, createdTime: at, shared: true}), file("doc", "Worklaude", "x", {parentId: undefined, createdTime: at}), file("cv", "cv.txt", "theirs", {createdTime: at, shared: true})]);
  const r = await create(w, {title: "Worklaude", contentMimeType: FOLDER, parentId: undefined}), kept = id => !w.files().find(f => f.id === id).trashed;
  ok(!["theirs", "doc"].includes(r.payload.id) && kept(r.payload.id) && kept("theirs") && kept("doc"), "a stranger's shared folder with the same name is not used, and nothing is binned");
  w.mode({unclearSave: true}); const c = await create(w, {title: "cv.txt", textContent: "mine"});
  ok(c.payload.id !== "cv" && kept(c.payload.id) && kept("cv"), "after an unclear save, a stranger's file with the same name is not taken for it");
  await w.drive.close();
}
{
  const w = world(), text = "${prompt} ${cwd} ${session_id} $HOME `date` $(date) %PATH% \\ \\n";
  await create(w, {title: "dollar.txt", textContent: text});
  ok(w.files()[0].text === text && !w.calls()[0].swap, "${...} in the text arrives unchanged (sent as base64)");
  const t = "cv ${name}.txt";
  await create(w, {title: t, textContent: "x"});
  ok(liveFiles(w, t).length === 1 && w.calls().at(-1).swap === true, "${...} in a title goes the swap way, with the exact title");
  w.mode({unclearSave: true});
  const t2 = "b ${y} c.txt", r = await create(w, {title: t2, textContent: "x"});
  ok(liveFiles(w, t2).length === 1 && r.payload.id === liveFiles(w, t2)[0].id, "swap save with an unclear answer is looked up by its title and not repeated");
  w.mode({}); const s0 = w.starts();
  const e = await caught(search(w, "title = 'a${b}'"));
  ok(e && e.code === "bad_input", "${ in other text is bad_input");
  const e2 = await caught(w.drive.callTool(D, "read_file_content", {fileId: "x${y}"}));
  ok(e2 && e2.code === "bad_input", "${ in a file id is bad_input");
  ok(w.starts() === s0, "bad input never starts Claude Code");
  await w.drive.close();
}
{
  const w = world(), v = {a: 'quote " backslash \\ slash / tab \t', b: "ñ é 漢字 🧑‍🚀 \u2028", c: "\\u00e9 \\\\"};
  await create(w, {title: "e.json", contentMimeType: "application/json", textContent: JSON.stringify(v)});
  const f = w.files()[0];
  ok(/^[\x00-\x7e]*$/.test(f.text) && JSON.stringify(JSON.parse(f.text)) === JSON.stringify(v), "JSON with emoji and backslashes is saved as plain ASCII and means the same");
  await w.drive.close();
}
{
  const w = world(), big = Buffer.alloc(1536 * 1024); for (let i = 0; i < big.length; i++) big[i] = (i * 31 + 7) & 255;
  const r = await create(w, {title: "big.pdf", contentMimeType: "application/pdf", base64Content: big.toString("base64")});
  ok(r.payload.id && w.files()[0].b64 === big.toString("base64") && w.calls()[0].swap === true, "a save over 1 MB goes the swap way and is identical");
  const mb = Buffer.alloc(1024 * 1024, 7);
  await create(w, {title: "mb.pdf", contentMimeType: "application/pdf", base64Content: mb.toString("base64")});
  ok(w.files()[1].b64 === mb.toString("base64") && !w.calls()[1].swap, "1 MB exactly goes straight");
  await w.drive.close();
}
// ---- the real reader changes text; the page's cleaning (like proof/parse.mjs) gets the JSON back
{
  const w = world(), v = {a: 'M\u00fcnchen \\ ${HOME} "q"  two  spaces <b> *x* _y_', n: 1}, MARK = /\\([\\`*_{}\[\]()#+\-.!|>~<&$%',:;=?@^])/g;
  const r = await create(w, {title: "r.json", contentMimeType: "application/json", textContent: JSON.stringify(v)});
  const raw = (await w.drive.callTool(D, "read_file_content", {fileId: r.payload.id}, {cache: false})).payload.fileContent;
  ok(raw !== w.files()[0].text && raw.includes("\\\\") && !raw.includes("  "), "the fake reader changes the text like the real one");
  ok(JSON.stringify(JSON.parse(raw.replace(MARK, "$1"))) === JSON.stringify({...v, a: v.a.replace(/ {2,}/g, " ")}), "and cleaning it as the page does gives the data back (runs of spaces stay joined: the reader loses them)");
  await w.drive.close();
}
// ---- the page's cache options
{
  const w = world(); w.files([file("id1", "f1", "one")]); const o = {cache: {staleTime: 1000, gcTime: 5000}};
  const rd = (opts = o) => w.drive.callTool(D, "read_file_content", {fileId: "id1"}, opts);
  const a = await rd(); ok(w.starts() === 1 && a.cache.storedAt === 1e12, "first read asks");
  w.t += 500; const b = await rd(); ok(w.starts() === 1 && b.payload.fileContent === "one" && b.cache.storedAt === 1e12, "within staleTime: the kept copy, no start");
  w.t += 1000; await rd(); ok(w.starts() === 2, "after staleTime: asks again");
  await rd({cache: {refresh: true, staleTime: 1000, gcTime: 5000}}); ok(w.starts() === 3, "refresh asks even when fresh");
  await rd({cache: false}); await rd({cache: false}); ok(w.starts() === 5, "cache:false always asks");
  await rd(null); ok(w.starts() === 6, "no cache option asks");
  w.t += 2000; w.mode({down: true});
  const c = await rd(); ok(c.payload.fileContent === "one" && c.cache.offline === true && c.cache.storedAt === 1e12 + 1500, "no internet: the kept copy, with when it was kept");
  ok((await caught(rd({cache: {refresh: true, staleTime: 0, gcTime: 5000}}))).code === "server_unavailable", "no internet with refresh: an error");
  ok((await caught(rd({cache: false}))).code === "server_unavailable", "no internet with cache:false: an error");
  w.t += 6000; ok((await caught(rd())).code === "server_unavailable", "a copy older than gcTime isn't used");
  await w.drive.close();
}
{
  const w = world(); w.files([file("id1", "f1", "one", {parentId: "F"})]); const o = {cache: {staleTime: 1e9, gcTime: 1e9}}, q = "parentId = 'F' and trashed = false";
  await search(w, q, o); await search(w, q, o); ok(w.starts() === 1, "a search is kept");
  w.t += 10; await create(w, {title: "new.txt", textContent: "x", parentId: "F"}); w.t += 10;
  const r = await search(w, q, o); ok(w.starts() === 3 && r.payload.files.length === 2, "a save makes kept searches stale");
  await search(w, q, o); ok(w.starts() === 3, "and the new answer is kept again");
  w.t += 10; await w.drive.callTool(D, "trash_file", {fileId: "id1"}); w.t += 10;
  const r2 = await search(w, q, o); ok(w.starts() === 5 && r2.payload.files.length === 1, "a bin makes kept searches stale");
  w.t += 10; await create(w, {title: "again.txt", textContent: "x", parentId: "F"}); w.t += 10; // stale again
  w.mode({down: true});
  const r3 = await search(w, q, o); ok(r3.cache.offline && r3.payload.files.length === 1, "a stale copy is still shown with no internet");
  await w.drive.close();
}
{
  const w = world(); w.files([file("id1", "f1", "one")]); const o = {cache: {staleTime: 0, gcTime: 1e9}};
  await w.drive.callTool(D, "read_file_content", {fileId: "id1"}, o);
  const names = fs.readdirSync(w.cacheDir), mode = p => fs.statSync(p).mode & 0o777;
  ok(names.length >= 1 && names.every(x => !x.endsWith(".tmp")), "kept copies are whole files, no temporary names left");
  if (process.platform !== "win32") ok(mode(w.cacheDir) === 0o700 && names.every(x => mode(path.join(w.cacheDir, x)) === 0o600), "cache folder 0700, files 0600");
  for (const x of names) fs.writeFileSync(path.join(w.cacheDir, x), "{ not json");
  const r = await w.drive.callTool(D, "read_file_content", {fileId: "id1"}, o);
  ok(r.payload.fileContent === "one" && w.starts() === 2, "a broken file in the cache counts as empty");
  w.mode({down: true}); for (const x of fs.readdirSync(w.cacheDir)) fs.writeFileSync(path.join(w.cacheDir, x), "[]");
  ok((await caught(w.drive.callTool(D, "read_file_content", {fileId: "id1"}, o))).code === "server_unavailable", "a broken file isn't a kept copy when there is no internet");
  await w.drive.close();
}
// ---- watch
{
  const w = world(); w.files([file("id1", "f1", "one", {parentId: "F"})]); const q = {query: "parentId = 'F' and trashed = false"}, o = {cache: {staleTime: 6e4, gcTime: 1e9}, refetchInterval: 150};
  await w.drive.callTool(D, "search_files", q, o); const before = w.starts();
  const ev = []; const stop = w.drive.watch(D, "search_files", q, ev2 => ev.push(ev2), o); // the page's order: cb, then options
  await nap(40);
  ok(ev[0] && ev[0].type === "data" && ev[0].result.cache.fromCache === true && ev[0].result.payload.files.length === 1, "watch gives the kept copy first");
  for (let i = 0; i < 100 && !(ev.length >= 3 && w.starts() >= before + 3); i++) await nap(100); // a slow computer takes longer
  ok(ev.length >= 3 && ev.every(e => e.type === "data") && w.starts() >= before + 3, "then asks, and again every refetchInterval");
  stop(); const k = ev.length; await nap(1000); const s = w.starts(); await nap(700); // one that had just started may still note its start
  ok(w.starts() === s && ev.length === k, "stop() stops it");
  w.visible = false; const ev3 = []; const stop3 = w.drive.watch(D, "search_files", {query: "trashed = false"}, o, e => ev3.push(e)); // the plan's order
  await nap(500); const s3 = w.starts();
  ok(ev3.length === 0 && s3 === s, "while the window is hidden it waits");
  w.visible = true; w.drive.wake(); await nap(400);
  ok(ev3.length >= 1 && ev3[0].type === "data" && ev3[0].result.cache.fromCache === undefined, "wake() asks what is due");
  stop3();
  w.mode({down: true}); const ev4 = []; const stop4 = w.drive.watch(D, "search_files", q, o, e => ev4.push(e)); await nap(500); stop4();
  ok(ev4.length >= 2 && ev4.every(e => e.type === "data" && e.result.payload.files.length === 1) && ev4.at(-1).result.cache.offline === true, "no internet: watch keeps showing the kept copy, marked offline");
  const ev5 = []; const stop5 = w.drive.watch(D, "search_files", {query: "title = 'x'"}, {cache: {staleTime: 0, gcTime: 1}}, e => ev5.push(e)); await nap(400); stop5();
  ok(ev5.length >= 1 && ev5[0].type === "error" && ev5[0].error.code === "server_unavailable", "no internet and no copy: an error event");
  await w.drive.close();
}
// ---- refused, signed out, no Claude Code
{
  const w = world();
  const es = await Promise.all([[D, "share_file"], [D, "update_file"], ["Gmail", "search_threads"], ["Google Calendar", "list_events"], ["Slack", "x"], [D, "toString"]].map(([s, t]) => caught(w.drive.callTool(s, t, {}))));
  ok(es.every(e => e && e.code === "not_allowed") && w.starts() === 0, "a tool that isn't on the list is not_allowed, and nothing starts");
  ok((await w.drive.callTool("Gmail", "list_labels", {})).payload && (await w.drive.callTool("Google Calendar", "list_calendars", {})).payload, "Gmail list_labels and Calendar list_calendars are allowed");
  const t = await w.drive.listTools(); ok(!t.fileArgs && t.tools.some(x => x.name === "create_file"), "listTools says no file arguments");
  await w.drive.close();
}
{
  const w = world(); w.mode({signedOut: true});
  ok((await caught(search(w))).code === "signed_out", "signed out: signed_out");
  await w.drive.close();
  const x = world({claude: () => null}); ok((await caught(search(x))).code === "no_claude", "Claude Code missing: no_claude");
  ok((await caught(create(x, {title: "a", textContent: "b"}))).code === "no_claude", "Claude Code missing, for a save: no_claude");
  await x.drive.close();
  const y = world({claude: () => ({cmd: path.join(os.tmpdir(), "wl-no-such-program-xyz"), pre: []})}); ok((await caught(search(y))).code === "no_claude", "a program that can't start: no_claude");
  await y.drive.close();
}
{
  const w = world(); w.mode({errors: {read_file_content: "Request had insufficient permissions"}});
  ok((await caught(w.drive.callTool(D, "read_file_content", {fileId: "a"}))).code === "tool_error", "Drive saying no: tool_error");
  w.mode({errors: {read_file_content: "Token expired, re-authenticate"}});
  ok((await caught(w.drive.callTool(D, "read_file_content", {fileId: "a"}))).code === "needs_reauth", "an expired sign-in: needs_reauth");
  w.mode({errors: {read_file_content: "429 rate limit exceeded"}});
  ok((await caught(w.drive.callTool(D, "read_file_content", {fileId: "a"}))).code === "rate_limited", "429: rate_limited");
  w.mode({errors: {read_file_content: "Blocked by your organization's policy"}});
  ok((await caught(w.drive.callTool(D, "read_file_content", {fileId: "a"}))).code === "blocked_by_policy", "an organization's policy: blocked_by_policy");
  await w.drive.close();
}
// ---- close leaves nothing
{
  const w = world(); w.files([file("id1", "f1", "one")]); w.mode({slowMs: 5000});
  const p = caught(w.drive.callTool(D, "read_file_content", {fileId: "id1"}, {cache: false}));
  await nap(1200); const pids = w.log().filter(l => l.kind === "start").map(l => l.pid);
  ok(pids.length === 1 && alive(pids[0]) && fs.readdirSync(w.tmp).length >= 1, "(a run is going, with its temporary folder)");
  ok(fs.readdirSync(w.tmp).every(x => x.startsWith("wl-drive-") && !x.startsWith("worklaude-")), "working and scratch folders are wl-drive-*, never worklaude-*");
  const stop = w.drive.watch(D, "search_files", {query: "trashed = false"}, {refetchInterval: 100}, () => {});
  const q = caught(search(w)); // waiting in the bundle
  await w.drive.close(); const e = await p, e2 = await q; stop();
  await nap(300);
  ok(pids.every(pid => !alive(pid)), "close() leaves no Claude Code process");
  ok(fs.readdirSync(w.tmp).length === 0, "close() leaves no temporary folder");
  ok(e && e2, "calls that were still waiting end with an error");
  const s = w.starts(); await nap(300); ok(w.starts() === s, "nothing starts after close()");
  ok((await caught(search(w))).code === "closed", "calls after close() are refused");
}
for (const r of roots) fs.rmSync(r, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
console.log(failed ? `${failed} of ${n} FAILED` : `all ${n} passed`); process.exit(failed ? 1 : 0);
