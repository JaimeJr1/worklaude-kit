// The settings people used to change by editing the page (spec 4.7). A missing or broken file means the defaults.
import fs from "node:fs";
import path from "node:path";
import {WlError, dataDir} from "./common.mjs";

// A picked path has to be a whole path to a file, with no ".." in it. The log is a .csv (its backups are named from it).
const goodPath = (p, kind) => typeof p === "string" && p.length > 0 && p.length <= 4096 && !/[\u0000-\u001f\u007f]/.test(p) && path.isAbsolute(p)
  && !p.split(/[\\/]/).includes("..") && (kind !== "log" || /\.csv$/i.test(p));

export function createSettings({file, pick, home}){
  const folder = home ? dataDir(home) : ".workamigo", DEFAULTS = {applicationsCsv: `~/${folder}/applications.csv`, notesFile: ""}; // the same one until the app closes
  const read = () => { try { const j = JSON.parse(fs.readFileSync(file, "utf8")); return j && typeof j === "object" && !Array.isArray(j) ? j : {}; } catch { return {}; } };
  const write = o => { // temporary name, then renamed: a half-written file can't be read
    fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
    const t = file + "." + process.pid + "." + Date.now() + ".tmp";
    fs.writeFileSync(t, JSON.stringify(o), {mode: 0o600}); fs.renameSync(t, file);
  };
  const KEY = {log: "applicationsCsv", notes: "notesFile"};
  const kindOf = k => Object.hasOwn(KEY, k) ? k : (() => { throw new WlError("bad_input", "Unknown setting."); })();
  return {
    get(){
      const j = read();
      return {
        applicationsCsv: goodPath(j.applicationsCsv, "log") ? j.applicationsCsv : DEFAULTS.applicationsCsv,
        notesFile: goodPath(j.notesFile, "notes") ? j.notesFile : DEFAULTS.notesFile,
        openChromeOnPicks: j.openChromeOnPicks === true, folder,
      };
    },
    async choose(kind){
      kindOf(kind);
      const p = await pick(kind);
      if (!goodPath(p, kind)) return ""; // cancelled, or not a path we would use
      write({...read(), [KEY[kind]]: p}); return p;
    },
    clear(kind){ kindOf(kind); const j = read(); delete j[KEY[kind]]; write(j); },
    setOpenChrome(on){
      if (typeof on !== "boolean") throw new WlError("bad_input", "Expected on or off.");
      write({...read(), openChromeOnPicks: on});
    },
  };
}
