// Shared by the app's main process: where Claude Code is, a clean environment for it, and errors with a code.
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
export const win = process.platform === "win32";
export class WlError extends Error { constructor(code, message){ super(message || code); this.code = code; } }

// A program is {cmd, pre}: pre goes before the arguments, so a test can use {cmd: process.execPath, pre: ["fake-claude.mjs"]}.
export function findClaude(home = os.homedir()){
  const list = win ? [path.join(home, ".local", "bin", "claude.exe")] : ["/opt/homebrew/bin/claude", path.join(home, ".local/bin/claude"), "/usr/local/bin/claude"];
  if (win) for (const d of String(process.env.Path || process.env.PATH || "").split(";")) if (/^[a-z]:\\/i.test(d)) list.push(path.join(d, "claude.exe")); // WinGet and others
  const cmd = list.find(p => fs.existsSync(p));
  return cmd ? {cmd, pre: []} : null;
}
// Connectors only load with a Claude login, so keys in the environment must not reach Claude Code.
export function cleanEnv(env = process.env, home = os.homedir()){
  const e = {...env};
  for (const k of Object.keys(e)) if (/^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|ELECTRON_RUN_AS_NODE|NODE_OPTIONS)$/i.test(k) || (win && /^psmodulepath$/i.test(k))) delete e[k];
  if (!win) e.PATH = [...new Set([...String(e.PATH || "").split(":"), "/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".local/bin"), "/usr/bin", "/bin"])].filter(Boolean).join(":"); // an app opened from the Dock gets a very short one
  return e;
}
