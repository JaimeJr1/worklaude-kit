// Checks that workamigo.html is exactly what build.mjs makes from src/, that the page's whole main script is valid
// JavaScript, and that tests/piece.mjs throws on a piece that isn't there. Prints ok / FAIL; exits 1 on a failure.
//   node tests/build-check.mjs        (exit code 1 if a check fails)
import cp from "node:child_process";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { readPage, piece } from "./piece.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const page = readPage();
let failed = 0;
function check(name, fn){
  try { fn(); console.log("ok   " + name); }
  catch (e){ failed++; console.log("FAIL " + name + "\n     " + String(e.message).split("\n").join("\n     ")); }
}

check("workamigo.html matches src/ (node build.mjs --check)", () => {
  const r = cp.spawnSync(process.execPath, [path.join(root, "build.mjs"), "--check"], {encoding: "utf8"});
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || "build.mjs failed to run").trim());
});

check("the page's main script parses as JavaScript", () => {
  const start = page.lastIndexOf("\n<script>\n") + "\n<script>\n".length, end = page.indexOf("\n</script>", start);
  if (start < 10 || end < 0) throw new Error("the main script was not found");
  new vm.Script(page.slice(start, end), {filename: "workamigo.html (main script)"});
});

// All of src/js shares one scope: a second function with the same name silently replaces the first everywhere.
check("no top-level function name is used twice", () => {
  const names = [...page.matchAll(/^(?:async )?function ([\w$]+)/gm)].map(m => m[1]), twice = names.filter((n, i) => names.indexOf(n) !== i);
  if (names.length < 300) throw new Error("only " + names.length + " functions found");
  if (twice.length) throw new Error("used twice: " + twice.join(", "));
});

check("piece() cuts a function and throws on a missing piece", () => {
  if (!piece(page, "function render(){").endsWith("\n}")) throw new Error("render() was not cut whole");
  let threw = false;
  try { piece(page, "function noSuchFunction(){"); } catch { threw = true; }
  if (!threw) throw new Error("a missing piece did not throw");
});

if (failed){ console.log(failed + " failed"); process.exit(1); }
