// Which characters does Drive's text reader change, and does the page's own code (parseJsonText) put them back?
import fs from "node:fs"; import {driveCalls, readFiles, saveFile, readExact} from "./drive.mjs";
const pageParse = new Function(fs.readFileSync(new URL("../src/js/02-basics.js", import.meta.url), "utf8").match(/function parseJsonText[\s\S]*?\n}/)[0] + "; return parseJsonText")();
const one = async (tool, input) => { const a = (await driveCalls([{tool, input}])).answers[0]; if (!a.ok) throw Error(a.error); return a.value; };
const samples = {quote: 'say "hi" now', backslash: "C:\\Users\\sam", newline: "one\ntwo", crlf: "one\r\ntwo", tab: "a\tb", blank: "one\n\ntwo", accents: "ñ é 漢字", emoji: "🧑‍🚀", linesep: "a\u2028b", marks: "*a* _b_ # c [d](e) `f` ~g~ | h", angle: "<<x>> <b> & &amp; ©", braces: "{{y}} @@1", dashes: "- a -- b --- c + d 1. e", url: "https://a.co/x_y_z?a=1&b=2#k", spaces: "a  b   c", nullword: "null", long: "word ".repeat(400), regex: "\\d+\\.\\*", unicodeEsc: "\\u00e9"};
const folder = (await one("create_file", {title: "Worklaude test (delete me)", contentMimeType: "application/vnd.google-apps.folder"})).id;
try {
  const ids = {}; for (const [k, v] of Object.entries(samples)) ids[k] = (await saveFile({title: k + ".json", parentId: folder, mime: "application/json", data: Buffer.from(JSON.stringify({v}))})).id;
  await new Promise(r => setTimeout(r, 3000));
  const got = await readFiles(Object.values(ids));
  for (const [k, v] of Object.entries(samples)){
    const raw = got.get(ids[k]).toString(), sent = JSON.stringify({v}), p = pageParse(raw), ok = p && p.v === v;
    console.log(ok ? "ok  " : "BAD ", k, raw === sent ? "(unchanged)" : "", ok ? "" : `\n     sent  ${sent.slice(0, 90)}\n     Drive ${JSON.stringify(raw.slice(0, 110))}\n     page  ${JSON.stringify(p && p.v)?.slice(0, 90)}`);
  }
} finally { await one("trash_file", {fileId: folder}); console.log("binned"); }
process.exit(0);
