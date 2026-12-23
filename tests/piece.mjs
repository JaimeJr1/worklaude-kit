// Shared by the checks: reads worklaude.html and cuts one top-level statement out of its script by the text it
// starts with, e.g. piece(page, "function render(){"). A piece that isn't there throws.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));

// The page as one string with \n line breaks (a Windows checkout has \r\n). file: optional path to another page.
export function readPage(file) {
  return fs.readFileSync(file || path.join(here, "..", "worklaude.html"), "utf8").replace(/\r\n/g, "\n");
}

const balanced = line => line.split("{").length === line.split("}").length;

export function piece(page, start) {
  const i = page.indexOf("\n" + start);
  if (i < 0) throw new Error("not in the page: " + start);
  const line = page.slice(i + 1, page.indexOf("\n", i + 1));
  if (/^(const|let) /.test(line)) {
    if ((line.split("`").length - 1) % 2) return page.slice(i + 1, page.indexOf("`;\n", i) + 2); // a template literal over several lines
    if (/;\s*(\/\/.*)?$/.test(line)) return line; // one line; a comment may follow the ;
    if (!balanced(line)) return page.slice(i + 1, page.indexOf("};\n", i) + 2); // an object over several lines
  }
  if (balanced(line)) return line; // a function with a one-line body
  return page.slice(i + 1, page.indexOf("\n}\n", i + 1) + 2);
}

// piece with the page already filled in: const piece = piecesOf(readPage()); piece("function x(){")
export const piecesOf = page => start => piece(page, start);
