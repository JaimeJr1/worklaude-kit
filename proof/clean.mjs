// Bins every leftover "Workamigo test (delete me)" folder that a test made, and removes the run folders Claude Code kept for the tests.
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import {driveCalls} from "./drive.mjs";
const NAME = "Workamigo test (delete me)", q = {query: `title = '${NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and owner = 'me'`, excludeContentSnippets: true};
const list = async () => ((await driveCalls([{tool: "search_files", input: q}])).answers[0].value.files || []).filter(f => f.title === NAME && Date.parse(f.createdTime) > Date.parse("2026-12-23T18:00:00Z"));
const found = await list(); if (found.length) await driveCalls(found.map(f => ({tool: "trash_file", input: {fileId: f.id}})));
await new Promise(r => setTimeout(r, 4000)); console.log(`binned ${found.length}, still there ${(await list()).length}`);
const root = path.join(os.homedir(), ".claude", "projects"); let n = 0;
for (const d of fs.readdirSync(root)) if (/-T-wl-proof-[A-Za-z0-9]+$/.test(d)){ fs.rmSync(path.join(root, d), {recursive: true, force: true}); n++; }
console.log(`removed ${n} run folders`);
