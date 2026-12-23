// Reads a JSON file's text as Drive's text reader gives it. The reader puts a backslash before punctuation, backslashes
// included, so in its text a backslash is never followed by a letter. If one is, the text wasn't changed: use it as it is.
// It also sometimes reads UTF-8 as Latin-1 / Windows-1252.
const MARK = /\\([\\`*_{}\[\]()#+\-.!|>~<&$%',:;=?@^])/g;
const tryJson = s => { try { const o = JSON.parse(s.trim()); return o && typeof o === "object" ? o : null; } catch { return null; } };
export function parseDriveJson(s){
  if (typeof s !== "string") return null;
  const plain = s.replace(MARK, "$1"), changed = !(s.replace(MARK, "").includes("\\"));
  return (changed ? tryJson(plain) || tryJson(s) : tryJson(s) || tryJson(plain));
}
export const asciiJson = v => JSON.stringify(v).replace(/[\u007f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")); // the same JSON, without a character the reader could get wrong
