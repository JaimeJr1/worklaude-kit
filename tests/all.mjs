// The full test suite, for before every push and merge: every tests/*-check.mjs (the built page matches src/, its pieces,
// the whole page in a real Chrome, this computer's Claude Code), the app's tests and the job scanner's checks. It stops at nothing and
// lists what failed at the end. os-check only lists your routines through Claude Code: it changes nothing.
//   node tests/all.mjs        (exit code 1 if anything fails)
import cp from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), failed = [];
function run([name, cmd, ...args]){ // a promise: what one group holds runs at the same time
  const t = Date.now(), c = cp.spawn(cmd, args, {env: {...process.env, PYTHONDONTWRITEBYTECODE: "1"}, stdio: ["ignore", "pipe", "pipe"]}); let said = "";
  for (const o of [c.stdout, c.stderr]) o.setEncoding("utf8").on("data", d => said += d);
  return new Promise(end => { c.on("error", e => { said += e; end(1); }); c.on("close", end); }).then(code => {
    console.log(`${code === 0 ? "PASS" : "FAIL"} ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    if (code !== 0){ failed.push(name); console.log(said.split("\n").filter(l => !/^(ok|PASS)\b/.test(l)).join("\n")); }
  });
}
async function group(list, atOnce){ const todo = list.slice(); await Promise.all(Array.from({length: atOnce}, async () => { while (todo.length) await run(todo.shift()); })); }
const win = process.platform === "win32", appTests = path.join(here, "..", "app", "test"), app = f => ["app/" + f, process.execPath, path.join(appTests, f)]; // the downloadable app; app-test opens it, so it needs: npm ci --prefix app
await group([...fs.readdirSync(here).filter(f => f.endsWith("-check.mjs")).sort().map(f => [f, process.execPath, path.join(here, f)]), ["test_scanner.py", win ? "py" : "python3", ...(win ? ["-3"] : []), path.join(here, "test_scanner.py")]], 6);
await group(["computer-test.mjs", "drive-test.mjs", "page-test.mjs", "setup-test.mjs", "update-test.mjs"].map(app), 4);
await group([app("apply-test.mjs")], 1); await group([app("app-test.mjs")], 1); // on its own: it measures how long closing takes
console.log(failed.length ? `\n${failed.length} failed: ${failed.join(", ")}` : "\neverything passed");
process.exit(failed.length ? 1 : 0);
