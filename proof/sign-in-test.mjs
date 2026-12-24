// Signs in to Claude in a folder of its own, with no terminal, and signs out again. The person approves in the browser.
// node proof/sign-in-test.mjs          the whole thing
// node proof/sign-in-test.mjs cancel   nobody approves: it has to end cleanly after 60 seconds
import assert from "node:assert/strict"; import {spawn, spawnSync} from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {claudeBin, cleanEnv} from "./drive.mjs";
const envFor = dir => dir ? {...cleanEnv(), CLAUDE_CONFIG_DIR: dir} : cleanEnv();
export const status = dir => { const r = spawnSync(claudeBin(), ["auth", "status"], {env: envFor(dir), encoding: "utf8"}); let s = {}; try { s = JSON.parse(r.stdout); } catch {} return {loggedIn: !!s.loggedIn, authMethod: s.authMethod || "", plan: s.subscriptionType || "", expires: s.loginExpiresAt || ""}; };
export function signIn({configDir, onUrl, timeoutMs = 5 * 6e4}){ // never reads or passes on a login code
  return new Promise((resolve, reject) => {
    const t = Date.now(); let out = "", told = false;
    const c = spawn(claudeBin(), ["auth", "login", "--claudeai"], {env: envFor(configDir), stdio: ["ignore", "pipe", "pipe"], windowsHide: true});
    const see = d => { out += d; const m = /https:\/\/claude\.(?:ai|com)\/\S*oauth\S*/.exec(out); if (m && !told){ told = true; onUrl && onUrl(new URL(m[0]).origin); } };
    c.stdout.on("data", see); c.stderr.on("data", see); c.on("error", reject);
    const timer = setTimeout(() => c.kill(), timeoutMs);
    c.on("close", code => { clearTimeout(timer); const s = status(configDir); resolve({signedIn: s.loggedIn && s.authMethod === "claude.ai", plan: s.plan, ms: Date.now() - t, code}); });
  });
}
export const driveConnected = ({configDir}) => /Google Drive:.*Connected/.test(spawnSync(claudeBin(), ["mcp", "list"], {env: envFor(configDir), encoding: "utf8", cwd: os.tmpdir()}).stdout || "");
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))){
  const cancel = process.argv[2] === "cancel", own = status(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "wl-signin-"));
  try {
    assert.equal(status(dir).loggedIn, false, "the test folder should start signed out");
    const r = await signIn({configDir: dir, onUrl: o => console.log("the browser page opened, at " + o), timeoutMs: cancel ? 6e4 : undefined});
    console.log("signed in:", r.signedIn, "| plan seen:", !!r.plan, "| seconds:", Math.round(r.ms / 1000));
    assert.equal(r.signedIn, !cancel);
    if (!cancel){ assert.ok(r.plan); assert.equal(driveConnected({configDir: dir}), true, "Drive isn't connected there"); console.log("Google Drive is connected there too"); }
  } finally {
    if (status(dir).loggedIn) spawnSync(claudeBin(), ["auth", "logout"], {env: envFor(dir)});
    assert.equal(status(dir).loggedIn, false, "still signed in in the test folder"); fs.rmSync(dir, {recursive: true, force: true});
    const now = status(); assert.equal(now.loggedIn, own.loggedIn); assert.equal(now.authMethod, own.authMethod); console.log("the owner's own sign-in is unchanged:", now.loggedIn);
  }
  console.log("sign-in-test passed");
}
