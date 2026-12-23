import assert from "node:assert/strict"; import {parseDriveJson, asciiJson} from "./parse.mjs";
const drive = s => s.replace(/[\\`*_{}\[\]<>~$&]/g, "\\$&"), lines = {a: "one\ntwo\r\n\n\tthree", b: 'say "hi"', c: "C:\\Users\\new", d: "\\d+\\.\\*", e: "<<x>> *a* _b_ $5"};
assert.deepEqual(parseDriveJson(drive(JSON.stringify(lines))), lines);          // as Drive gives it
assert.deepEqual(parseDriveJson(JSON.stringify({a: "one\ntwo"})), {a: "one\ntwo"}); // unchanged text
assert.deepEqual(parseDriveJson('{"a":"x"}'), {a: "x"}); assert.equal(parseDriveJson("not json"), null); assert.equal(parseDriveJson(null), null);
const u = {t: "ñ 漢字 🧑‍🚀 \u2028"}; assert.ok(/^[\x20-\x7e]*$/.test(asciiJson(u))); assert.deepEqual(JSON.parse(asciiJson(u)), u);
console.log("parse-test passed");
