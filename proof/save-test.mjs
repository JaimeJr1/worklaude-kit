// Saves test files to a folder of their own in Drive, reads them back, and bins the folder at the end, whatever happens.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import {parseDriveJson, asciiJson} from "./parse.mjs";
import {driveCalls, readFiles, saveFile, saveBySwap, readExact, lastRun, DIRECT_MAX} from "./drive.mjs";

const NAME = "Worklaude test (delete me)", one = async (tool, input) => { const a = (await driveCalls([{tool, input}])).answers[0]; if (!a.ok) throw new Error(tool + ": " + a.error); return a.value; };
const inFolder = async (id, more = "") => (await one("search_files", {query: `parentId = '${id}' and trashed = false${more}`, pageSize: 50, excludeContentSnippets: true})).files || [];
const wait = ms => new Promise(r => setTimeout(r, ms));
// A PDF with random bytes in it, so nothing can shorten it.
export function makePdf(size, text = "Test"){
  const s = `BT /F1 14 Tf 60 700 Td (${text}) Tj ET`, noise = Buffer.alloc(size); for (let i = 0; i < size; i += 65536) crypto.getRandomValues(noise.subarray(i, Math.min(size, i + 65536)));
  const objs = [Buffer.from("<</Type/Catalog/Pages 2 0 R>>"), Buffer.from("<</Type/Pages/Kids[3 0 R]/Count 1>>"), Buffer.from("<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>"),
    Buffer.from(`<</Length ${s.length}>>stream\n${s}\nendstream`), Buffer.from("<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"), Buffer.concat([Buffer.from(`<</Length ${size}>>stream\n`), noise, Buffer.from("\nendstream")])];
  const parts = [Buffer.from("%PDF-1.4\n")], at = []; let n = parts[0].length;
  objs.forEach((o, i) => { const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from("\nendobj\n")]); at.push(n); n += b.length; parts.push(b); });
  parts.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, "0") + " 00000 n \n").join("")}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${n}\n%%EOF\n`));
  return Buffer.concat(parts);
}
const cases = {
  "tricky.json": asciiJson({a: 'quotes " and \\ and \n\r\n\t', b: "ñ é 漢字 🧑‍🚀 \u2028", c: "@@1 <<x>> {{y}}", d: "null"}),
  "dollar.txt": "${prompt} ${cwd} ${session_id} $HOME `date` $(date) %PATH%",
  "long.json": JSON.stringify({text: "0123456789abcdef".repeat(12800)}),
  "edges.txt": "\n  starts and ends with spaces  \n\n",
  "marks.html": "<!DOCTYPE html><p>*a* _b_ # c [d](e) &amp; 1. x - y</p>\n",
  "cv.pdf": makePdf(300 * 1024), "cv-1MB.pdf": makePdf(1024 * 1024), "cv-1.5MB.pdf": makePdf(1.5 * 1024 * 1024), "big-cv.pdf": makePdf(5 * 1024 * 1024),
};
const mimeOf = t => /\.json$/.test(t) ? "application/json" : /\.pdf$/.test(t) ? "application/pdf" : /\.html$/.test(t) ? "text/html" : "text/plain";
const firstDiff = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return `sizes ${a.length} and ${b.length}, first difference at ${i}: ${JSON.stringify(a.subarray(i, i + 24).toString())} instead of ${JSON.stringify(b.subarray(i, i + 24).toString())}`; };
let failed = 0, folder = "";
const say = (ok, what) => { if (!ok) failed++; console.log(ok ? "  ok  " : "  FAIL", what); };
try {
  folder = (await one("create_file", {title: NAME, contentMimeType: "application/vnd.google-apps.folder"})).id; assert.ok(folder);
  for (const [name, save] of [["direct", saveFile], ["swap", saveBySwap]]){
    console.log(name);
    for (const [title, content] of Object.entries(cases)){
      const data = Buffer.from(content), t = Date.now();
      try {
        const {id} = await save({title: name + "-" + title, parentId: folder, mime: mimeOf(title), data}), ms = Date.now() - t, ai = lastRun.aiStarted;
        const back = await readExact(id); say(back.equals(data), `${title} ${ms} ms, ${data.length} bytes${back.equals(data) ? "" : ", " + firstDiff(back, data)}`);
        if (/\.json$/.test(title)){ const read = parseDriveJson((await readFiles([id])).get(id).toString()); say(JSON.stringify(read) === JSON.stringify(JSON.parse(content)), `${title} read back as the same data`); }
        if (name === "direct" && ai !== (data.length > DIRECT_MAX + 4096)) say(false, ai ? "the AI started for a small file" : "a big file went the direct way");
      } catch (e){ say(false, `${title}: ${String(e.message).slice(0, 200)}`); }
    }
  }
  console.log("turned into a Google Doc");
  const line = "Built a drone for a class, 2026", dir = fs.mkdtempSync(path.join(os.tmpdir(), "wl-cv-"));
  fs.writeFileSync(dir + "/cv.txt", line + "\n"); const mac = process.platform === "darwin"; if (mac) execFileSync("/usr/bin/textutil", ["-convert", "docx", dir + "/cv.txt", "-output", dir + "/cv.docx"]); else console.log("  (the Word file is only tested on a Mac)");
  for (const [title, mime, data] of [["CV pdf", "application/pdf", makePdf(20000, line)], ...(mac ? [["CV word", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", fs.readFileSync(dir + "/cv.docx")]] : [])]){
    try { const {id} = await saveFile({title, parentId: folder, mime, data, convert: true}); say((await readFiles([id])).get(id).toString().includes(line), title + " text comes back"); } catch (e){ say(false, `${title}: ${String(e.message).slice(0, 200)}`); }
  }
  fs.rmSync(dir, {recursive: true, force: true});
  console.log("cut short, then look before saving again");
  for (const ms of [500, 1000, 1500, 2000, 2500]){
    const title = `cut-${ms}.json`, f = {title, parentId: folder, mime: "application/json", data: Buffer.from('{"n":1}')};
    let ended = "saved"; try { await saveFile({...f, killAfter: ms}); } catch { ended = "cut"; }
    const seen = (await inFolder(folder, ` and title = '${title}'`)).length; if (!seen) await saveFile(f);
    await wait(4000); const n = (await inFolder(folder, ` and title = '${title}'`)).length;
    say(n === 1, `after ${ms} ms: ${ended}, found ${seen} at once, ${n} in the end`);
  }
} finally {
  if (folder){
    await one("trash_file", {fileId: folder}); await wait(3000);
    const m = await one("get_file_metadata", {fileId: folder}); say(m.trashed === true, "the test folder is in the trash");
  }
}
console.log(failed ? `${failed} failed` : "save-test passed"); process.exit(failed ? 1 : 0);
