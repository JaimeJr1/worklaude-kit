// The one script Claude may run in a page, and the lock that keeps it to that one.
//
// Some job sites (SmartRecruiters) keep the box for the resume inside a part of the page Claude in Chrome's file_upload
// can't see (a shadow root). The script puts an ordinary upload box next to each hidden one and passes the file on.
//
// Claude never chooses what runs: it may call javascript_tool, and a hook swaps in this text and this tab before the call
// reaches Chrome. javascript_tool is not on the run's allow list, so if the hook is missing, fails or hangs, the call is
// refused (tried with the real Claude Code 2.1.352, 2026-12-26). browser_batch must stay refused in the same run: a
// script inside a batch goes past the hook. The page can't change any of this: it only gives the tab's number.
import fs from "node:fs";
import path from "node:path";
import {win} from "./common.mjs";

export const JS_TOOL = "mcp__claude-in-chrome__javascript_tool";
export const REACH_SCRIPT = `(() => {
  const FILE = 'input[type="file" i]', found = [], mark = "data-workamigo-upload";
  const look = (root, d) => { for (const e of root.querySelectorAll("*")){ if (d && e.matches(FILE) && !e.disabled) found.push(e); if (e.shadowRoot && d < 12) look(e.shadowRoot, d + 1); } };
  look(document, 0);
  document.querySelectorAll("[" + mark + "]").forEach(e => e.remove());
  const words = e => { // the text right before the box, nearest first: its heading, then what comes before that
    const got = [];
    for (let x = e, i = 0; x && i < 16 && got.length < 2; i++, x = x.parentNode || x.host)
      for (let s = x.previousElementSibling; s && got.length < 2; s = s.previousElementSibling){
        const t = /^(SCRIPT|STYLE|TEMPLATE)$/.test(s.tagName) ? "" : String(s.innerText || "").replace(/\\s+/g, " ").trim();
        if (/[a-z]{3}/i.test(t.replace(/choose (a|your) file|or drop (it|them) here|browse|\\d+ ?mb size limit/gi, ""))) got.push(t.slice(-80));
      }
    return got.join(" / ") || "no heading";
  };
  const bar = document.createElement("div"); bar.setAttribute(mark, ""); bar.style.cssText = "position:fixed;left:0;bottom:0;z-index:2147483647;background:#fff;padding:4px";
  found.slice(0, 8).forEach((target, i) => {
    const p = document.createElement("input"); p.type = "file"; p.multiple = target.multiple; p.accept = target.accept;
    p.setAttribute("aria-label", "Upload box " + (i + 1) + ": " + words(target));
    p.addEventListener("change", ev => {
      ev.stopPropagation(); if (!p.files.length || !target.isConnected) return;
      const dt = new DataTransfer(); for (const f of p.files) dt.items.add(f);
      target.files = dt.files;
      for (const k of ["input", "change"]) target.dispatchEvent(new Event(k, {bubbles: true, composed: true}));
      bar.remove();
    });
    bar.append(p);
  });
  if (found.length) document.body.append(bar);
  return "Upload boxes made reachable: " + Math.min(found.length, 8);
})()`;

// Writes the lock into `dir` (a private folder of this run) and returns the file for --settings.
export function reachSettings(dir, tab, onWin = win){
  const ans = path.join(dir, "answer.json"), file = path.join(dir, "settings.json");
  fs.writeFileSync(ans, JSON.stringify({hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: {action: "javascript_exec", tabId: tab, text: REACH_SCRIPT}}}), {mode: 0o600});
  // PowerShell ends a '...' at a curly quote too, so each of them is doubled (a user folder called D\u2019Angelo).
  const show = onWin ? {type: "command", shell: "powershell", command: `[Console]::Out.Write([IO.File]::ReadAllText('${ans.replace(/['\u2018-\u201b]/g, "$&$&")}'))`} : {type: "command", command: `cat '${ans.replace(/'/g, "'\\''")}'`};
  fs.writeFileSync(file, JSON.stringify({hooks: {PreToolUse: [{matcher: JS_TOOL, hooks: [{...show, timeout: 30, onFailure: "block"}]}]}}), {mode: 0o600});
  return file;
}
