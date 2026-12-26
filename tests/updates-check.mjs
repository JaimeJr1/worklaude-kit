// Updates: each saved line becomes a row with the employer, what happened and what is new in the line. The lines come from
// the page's own fillLine, so a change to its wording that the rows no longer understand fails here.
//   node tests/updates-check.mjs        (exit code 1 if a check fails)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { piece } from "./piece.mjs";

const page = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "workamigo.html"), "utf8").replace(/\r\n/g, "\n");
function cut(start, end){
  const i = page.indexOf("\n" + start); if (i < 0) throw new Error("not in the page: " + start);
  const j = page.indexOf(end, i + 1); if (j < 0) throw new Error("no end for: " + start);
  return page.slice(i + 1, j + end.length);
}
const T = new Function(`${piece(page, "const attachOf = ")}\n${piece(page, "const fileDone = ")}\n${cut("function fillLine(", "\n}\n")}\n${cut("const UPDATE_SAYS = ", "\n];\n")}\n${cut("const yourWords = ", "\nfunction updateRows(").replace(/function updateRows\($/, "")}\n${cut("function updateRows(", "\n}\n")}\nreturn {fillLine, updateRows};`)();

let failed = 0;
const check = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " — got " + JSON.stringify(got)}`); if (!ok) failed++; };
const it = {n:3, company:"Sample Motors"};
const own = text => T.updateRows({own:true, t:1, text}).map(u => [u.who, u.says, u.tone, u.more]);
const line = s => own(T.fillLine(it, s))[0];

check("a filled form", line({status:"review"}), ["Sample Motors", "Ready for you to submit", "you", ""]);
check("a filled form keeps its note", line({status:"review", note:"The salary box is empty."}), ["Sample Motors", "Ready for you to submit", "you", "The salary box is empty."]);
check("submitted", line({status:"submitted"}), ["Sample Motors", "Submitted", "ok", ""]);
check("crossed off, with why", line({status:"skipped", note:"The posting is closed."}), ["Sample Motors", "Crossed off", "", "The posting is closed."]);
check("a question", line({status:"question", question:"When do you graduate?"}), ["Sample Motors", "Has a question for you", "you", "When do you graduate?"]);
check("a sign-in", line({status:"signin"}), ["Sample Motors", "Needs your sign-in", "you", ""]);
check("a sign-in on a site with dots in its name", line({status:"signin", site:"jobs.example.com"}), ["Sample Motors", "Needs your sign-in on jobs.example.com", "you", ""]);
check("a resume to add", line({status:"signin", wait:"file", attach:["resume"]}), ["Sample Motors", "Needs your resume", "you", ""]);
check("a cover letter to add keeps its note", line({status:"signin", wait:"file", attach:["cover"], note:"The box is hidden."}), ["Sample Motors", "Needs your cover letter", "you", "The box is hidden."]);
check("both files to add", line({status:"signin", wait:"file", attach:["resume", "cover"]}), ["Sample Motors", "Needs your resume and cover letter", "you", ""]);
check("a file line never talks about signing in", /sign/i.test(T.fillLine(it, {status:"signin", wait:"file", attach:["resume"], site:"Workday"})), false);
check("still on the sign-in page", line({status:"signin", wait:"signin"}), ["Sample Motors", "Still on the sign-in page", "you", ""]);
check("a bot check keeps what to do", line({status:"signin", wait:"check"}), ["Sample Motors", "Stopped at a bot check", "you", "Do it yourself in its Chrome tab, then press I did it under the job."]);
check("a sign-in job that failed", line({status:"signin", wait:"failed", note:"The page didn't load."}), ["Sample Motors", "Not done", "bad", "The page didn't load. Press Try again under the job."]);
check("not done", line({status:"failed", note:"The page didn't load."}), ["Sample Motors", "Not done", "bad", "The page didn't load. Press Apply to try again."]);
check("several jobs in one line of text", own("1. Example Robotics: submitted ✓\n\n4. Fake Fintech: crossed off. The posting is closed.").map(r => r[0]), ["Example Robotics", "Fake Fintech"]);
check("wording it does not know is shown as it is", own("2. Made-up Cloud: something new."), [["Made-up Cloud", "", "", "something new."]]);
check("what you answered", T.updateRows({me:true, t:1, text:"2. Made-up Cloud: May 2028"}), [{who:"Made-up Cloud", says:"You answered", tone:"", more:"May 2028"}]);
const you = text => T.updateRows({me:true, t:1, text})[0].text;
check("Apply says how many jobs", you("Apply to 1, 2, 3."), "Apply to 3 jobs.");
check("one job", you("I applied to 12."), "I applied to 1 job.");
check("other jobs instead", you("Find 2 other jobs instead of 4, 5. Why: too far."), "Find 2 other jobs instead. Why: too far.");
check("a run's own words are left alone", T.updateRows({me:false, t:1, text:"1. Tip: read this.\n\nBye"}), [{text:"1. Tip: read this.\n\nBye"}]);
process.exit(failed ? 1 : 0);
