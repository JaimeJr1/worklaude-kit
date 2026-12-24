// Answers kept on this computer, so the app opens at once and still shows something with no internet.
// One small file per answer. The folder is 0700, files 0600, each written under a temporary name and then renamed.
// A file that can't be read counts as empty.
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";

export function createCache({dir, now = Date.now, log = () => {}}){
  const ok = () => { try { fs.mkdirSync(dir, {recursive: true, mode: 0o700}); try { fs.chmodSync(dir, 0o700); } catch {} return true; } catch (e){ log("cache folder: " + e.code); return false; } };
  const key = (server, tool, input) => crypto.createHash("sha256").update(JSON.stringify([server, tool, stable(input)])).digest("hex").slice(0, 40);
  const file = k => path.join(dir, k + ".json"), mark = tool => path.join(dir, "stale-" + String(tool).replace(/[^\w-]/g, "_") + ".mark");
  const drop = f => { try { fs.unlinkSync(f); } catch {} };
  const put = (f, text) => {
    if (!ok()) return false;
    const t = f + "." + crypto.randomBytes(4).toString("hex") + ".tmp";
    try { fs.writeFileSync(t, text, {mode: 0o600}); try { fs.renameSync(t, f); } catch { fs.rmSync(f, {force: true}); fs.renameSync(t, f); } return true; }
    catch (e){ drop(t); log("cache write: " + e.code); return false; }
  };
  const readEntry = f => { try { const e = JSON.parse(fs.readFileSync(f, "utf8")); return e && typeof e === "object" && Number.isFinite(e.storedAt) && "value" in e ? e : null; } catch { return null; } };
  const markedAt = tool => { try { const n = Number(fs.readFileSync(mark(tool), "utf8")); return Number.isFinite(n) ? n : 0; } catch { return 0; } };

  // Entries older than their gcTime are removed, and so is anything half-written or broken.
  function sweep(){
    let names; try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names){
      const f = path.join(dir, n);
      if (n.endsWith(".tmp")) drop(f);
      else if (n.endsWith(".json")){ const e = readEntry(f); if (!e || (Number.isFinite(e.expires) && e.expires <= now())) drop(f); }
    }
  }
  sweep();
  return {
    // {value, storedAt, stale} or null. stale: a save or bin happened after it was kept.
    get(server, tool, input, gcTime = Infinity){
      const f = file(key(server, tool, input)), e = readEntry(f);
      if (!e){ if (fs.existsSync(f)) drop(f); return null; }
      if (now() - e.storedAt >= gcTime){ drop(f); return null; }
      return {value: e.value, storedAt: e.storedAt, stale: e.storedAt <= markedAt(tool)};
    },
    set(server, tool, input, value, gcTime = Infinity){
      const t = now(); put(file(key(server, tool, input)), JSON.stringify({tool, storedAt: t, expires: Number.isFinite(gcTime) ? t + gcTime : null, value})); return t;
    },
    invalidate(tool){ put(mark(tool), String(now())); },
    sweep,
  };
}
function stable(v){ return Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v; }
