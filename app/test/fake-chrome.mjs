// A stand-in for Chrome (WL_CHROME in app/main.mjs): "prints" the page it is given as a small made-up PDF.
import fs from "node:fs"; import {fileURLToPath} from "node:url";
const out = process.argv.find(a => a.startsWith("--print-to-pdf=")), page = process.argv.at(-1);
if (out && page.startsWith("file:")) fs.writeFileSync(out.slice(15), "%PDF-1.4\n% " + fs.readFileSync(fileURLToPath(page), "utf8").replace(/<style[\s\S]*?<\/style>|<[^>]+>|\s+/g, " ").trim().slice(0, 2000) + "\n1 0 obj<</Type /Page>>endobj\n%%EOF\n");
