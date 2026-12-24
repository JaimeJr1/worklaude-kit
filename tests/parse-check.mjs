// Checks parseJsonText: files saved as plain ASCII JSON and read back through Drive's text reader (which puts a backslash
// before punctuation, backslashes included) come back the same, and text that was never escaped does too.
//   node tests/parse-check.mjs     (exit code 1 if a check fails)
import { readPage, piece } from "./piece.mjs";
const page = readPage();
const parseJsonText = new Function(page.split("\n").find(l => l.startsWith("const DRIVE_MARK = ")) /* piece() miscounts the backtick in the pattern */ + "\n" + piece(page, "function parseJsonText(s){") + "\nreturn parseJsonText;")();
const ascii = v => JSON.stringify(v).replace(/[\u007f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const reader = s => s.replace(/([\\`*_{}\[\]()#+\-.!|>~<&$%',:;=?@^])/g, "\\$1"); // what the real reader does to punctuation
let bad = 0;
const is = (name, got, want) => { const y = JSON.stringify(got) === JSON.stringify(want); console.log((y ? "ok   " : "FAIL ") + name + (y ? "" : "  got " + JSON.stringify(got))); if (!y) bad++; };
const v = {a: "München 🎉 \\ \"q\" <b> 50%_x"};
is("ASCII JSON escaped by the reader comes back the same", parseJsonText(reader(ascii(v))), v);
is("ASCII JSON never escaped comes back the same", parseJsonText(ascii(v)), v);
const w = {t: "line\nbreak \"quoted\" ü"};
is("unchanged text with \\n, \\\" and \\u00fc comes back the same", parseJsonText('{"t":"line\\nbreak \\"quoted\\" \\u00fc"}'), w);
is("not JSON gives null", parseJsonText("hello"), null);
console.log(bad ? `\n${bad} failed` : "\nall passed"); process.exit(bad ? 1 : 0);
