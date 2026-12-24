// Reads the newest files of the feed folder one by one and together, and checks nothing is mixed up. Changes nothing.
import assert from "node:assert/strict";
import {driveCalls, readFiles, tieAnswers, ourAnswers, lastRun} from "./drive.mjs";

const link = id => ({ok: true, value: {viewUrl: `https://drive.google.com/file/d/${id}/view`, fileContent: id}});
assert.equal(tieAnswers(["a1", "b2"], [link("b2"), link("a1")]).error, "mixed answers");
assert.equal(tieAnswers(["a1", "b2"], [link("a1"), link("b2")]).error, undefined);
assert.equal(tieAnswers(["a1"], [link("a12")]).error, "mixed answers"); // part of another id is not a match

const ev = (id, output) => [{subtype: "hook_started", hook_event: "UserPromptSubmit", hook_id: id}, {subtype: "hook_response", hook_event: "UserPromptSubmit", hook_id: id, output, outcome: "success"}];
const [as, ar] = ev("x", '{"files":[]}'), [bs, br] = ev("c1", '{"n":1}'), [cs, cr] = ev("c2", '{"n":2}');
assert.deepEqual(ourAnswers([as, bs, cs, cr, ar, br], 2).map(m => JSON.parse(m.output).n), [1, 2]); // the person's own hook "x" is left out
assert.equal(ourAnswers([as, bs, ar, br, cs], 2), null); // one of ours hasn't answered yet

const no = {ok: false, error: "MCP server 'x' not connected"}, yes = v => ({ok: true, value: v}), rounds = [[yes(1), no, no], [no, yes(3)], [yes(2)]], asked = []; // only what never reached Drive is asked again
assert.deepEqual((await driveCalls(["a", "b", "c"], {}, async c => { asked.push(c.join("")); return {answers: rounds.shift(), aiStarted: false}; }, 0)).answers.map(a => a.value), [1, 2, 3]); assert.deepEqual(asked, ["abc", "bc", "b"]);
let tries = 0; assert.equal((await driveCalls(["a"], {}, async () => { tries++; return {answers: [no], aiStarted: false}; }, 0)).answers[0].ok, false); assert.equal(tries, 6); // and it gives up
const folder = (await driveCalls([{tool: "search_files", input: {query: "title = 'Worklaude' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and owner = 'me'", excludeContentSnippets: true}}])).answers[0].value.files[0].id;
assert.equal(lastRun.aiStarted, false);
const list = (await driveCalls([{tool: "search_files", input: {query: `parentId = '${folder}' and trashed = false`, orderBy: "modifiedTime desc", pageSize: 100, excludeContentSnippets: true}}])).answers[0].value.files;
const ids = list.filter(f => /\.json$/.test(f.title)).slice(0, 30).map(f => f.id);
assert.equal(ids.length, 30);
let t = Date.now();
const all = await readFiles(ids);
console.log(`30 files together: ${Date.now() - t} ms`);
assert.equal(lastRun.aiStarted, false);
if (process.argv[2] !== "quick"){
  for (const id of ids) assert.ok(all.get(id).equals((await readFiles([id])).get(id)), "a file read alone differs from the same file read together");
  const shuffled = [...ids].reverse(), again = await readFiles(shuffled);
  for (const id of ids) assert.ok(again.get(id).equals(all.get(id)));
}
const bad = await driveCalls([{tool: "search_files", input: {query: "not a query ("}}, {tool: "search_files", input: {query: "title = 'Worklaude'", pageSize: 1, excludeContentSnippets: true}}]);
assert.equal(bad.answers[0].ok, false); assert.equal(bad.answers[1].ok, true); // one bad call doesn't spoil the other
console.log("read-test passed");
