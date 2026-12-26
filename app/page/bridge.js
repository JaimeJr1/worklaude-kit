// Gives the page what it uses on claude.ai (window.claude) and the app's own functions (window.wlHost). It only passes
// things on: every check is in the main process.
(() => {
  const door = window.wlDoor, {name, platform, home, tmp, settings} = door.start, heard = new Map();
  let onNeeds = null, needsWaiting = !!door.start.needs; // a click on a "needs you" alert before the page asked: told once when it does
  let n = Date.now(); // a page loaded again never uses a number of the page before
  const ask = async (what, ...args) => { const r = await door.ask(what, args); if (r.ok) return r.value; throw Object.assign(new Error(r.message), {code: r.code}); };
  const all = (area, names) => Object.fromEntries(names.map(k => [k, (...a) => ask(area + "." + k, ...a)]));
  const tellNeeds = () => { if (onNeeds && needsWaiting){ needsWaiting = false; try { onNeeds(); } catch {} } };
  door.listen(ev => { if (ev && ev.open === "needs"){ needsWaiting = true; return tellNeeds(); } const f = heard.get(ev.id); if (f) f(ev); });

  const mcp = {
    callTool: (server, tool, input, opts) => ask("drive.callTool", server, tool, input, opts),
    listTools: () => ask("drive.listTools"),
    watchTool(server, tool, input, cb, opts){
      const id = ++n; heard.set(id, m => cb(m.ev.type === "error" ? {type: "error", error: Object.assign(new Error(m.ev.error.message), {code: m.ev.error.code})} : m.ev));
      ask("drive.watch", id, server, tool, input, opts).catch(error => { if (heard.has(id)) cb({type: "error", error}); });
      return () => { heard.delete(id); ask("drive.unwatch", id).catch(() => {}); };
    },
  };
  function spawn(program, args, opts){
    const id = ++n, on = {out: [], err: [], close: [], exit: [], error: []}, tell = (k, ...a) => { for (const f of on[k]) f(...a); };
    heard.set(id, ev => {
      if (ev.type === "out" || ev.type === "err") return tell(ev.type, ev.text);
      heard.delete(id);
      if (ev.type === "error") tell("error", new Error(ev.message)); else { tell("exit", ev.code, ev.signal); tell("close", ev.code, ev.signal); }
    });
    const pid = ask("computer.spawn", id, program, args || [], {cwd: opts && opts.cwd});
    pid.catch(e => { heard.delete(id); tell("error", e); });
    const then = f => pid.then(f, () => false); // a start that failed has already been told as "error"
    return {pid, kill: () => then(() => ask("computer.kill", id)), stdout: {on: (_e, f) => on.out.push(f)}, stderr: {on: (_e, f) => on.err.push(f)},
      stdin: {write: t => pid.then(() => ask("computer.write", id, String(t))), end: () => then(() => ask("computer.end", id))}, on: (e, f) => { if (on[e]) on[e].push(f); }};
  }
  const perms = {state: async () => "granted", request: async () => "granted", manage: async () => {}}; // installing the app was the permission
  window.wlHost = {name, platform, settings, reach: true, ...all("host", ["has", "hasClaudeExt", "openInChrome", "openFile", "dragFile", "openLink", "logo", "quote", "chooseFile", "clearFile", "setOpenChrome", "claudeState", "installClaude", "signIn", "stopSignIn", "signInOther", "driveState", "openConnectors", "notify", "updateState", "updateNow"]),
    onOpenNeeds(cb){ onNeeds = typeof cb === "function" ? () => cb() : null; tellNeeds(); }}; // one listener, the latest wins; called with nothing
  const desk = {
    host: window.wlHost, permissions: perms,
    os: {platform: async () => platform, homedir: async () => home, tmpdir: async () => tmp},
    fs: all("fs", ["exists", "readFile", "writeFile", "rm", "mkdir", "readdir", "copyFile"]),
    childProcess: {spawn},
    app: {dock: all("dock", ["setBadge"])}, window: {place: async () => {}}, // the app opens at a good size by itself
  };
  window.claude = {use: async what => ({mcp, permissions: perms, desktop: desk})[what] || null};
})();
