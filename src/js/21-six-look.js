// --- the six setup screens: how they look (the app only) ---------------------------------------------------------------
// sixDraw(box, v) draws screen v and changes only what differs; sixEnd(box) takes it all away. The helpers stay inside this block.
const {sixDraw, sixEnd, sixMark} = (() => {
const ST = new WeakMap(), NAMES = ["Sign in", "Drive", "CV", "Answers", "Search"];
const SCR = {
  welcome: {f: "#b84424", h: "Internships that fit you, with the forms filled in", sub: "Every day it finds open internships that match your CV. You pick, Claude fills in each form, and you press Submit.", note: "<b>You need</b> a paid Claude plan and a Google account."},
  signin: {f: "#6d3790", h: "Sign in to Claude", sub: "Your browser opens. Sign in there, then come back here.", note: `This also installs <b>Claude Code</b>, Anthropic's free helper program. ${esc(APP_NAME)} uses it to work with your account.`},
  drive: {f: "#1f4f8f", h: "Connect Google Drive", sub: "Your CV and results are kept in your own Drive.", note: "Press <b>Connect</b>. In the Claude page that opens, press Connect next to <b>Google Drive</b> and allow it."},
  cv: {f: "#1c7060", h: "Add your CV", sub: "Claude reads it, so you type less."},
  answers: {f: "#a02c5a", h: "Check your answers", sub: "Your CV filled in the first two. Add the last two."},
  search: {f: "#b84424", h: "Finding internships that fit you", sub: "The first search usually takes 15 to 30 minutes. You can close the app: it keeps going."},
};
const FOUND = {h: "Your first internships are here", sub: "They are in your list now."};
// ---- pictures: 400 by 400, white paper on a coloured field, light from the top left. k="kind start" makes a part appear at that % of a loop.
const INK = "#191614", GREY = "#77706a", OR = "#ff7a52", GRN = "#1d7a4c";
const MARK = `<path d="M352 246 H588 L716 374 V722 a56 56 0 0 1 -56 56 H364 a56 56 0 0 1 -56 -56 V290 a44 44 0 0 1 44 -44 Z" fill="#fff"/><path d="M588 246 L716 374 H632 a44 44 0 0 1 -44 -44 Z" fill="#bfe3cf"/><circle cx="430" cy="470" r="34" fill="#17392a"/><circle cx="594" cy="470" r="34" fill="#17392a"/><path d="M416 604 L492 676 L622 562" fill="none" stroke="#f0653a" stroke-width="54" stroke-linecap="round" stroke-linejoin="round"/>`;
const TILE = id => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f8f63"/><stop offset="1" stop-color="#1d6b45"/></linearGradient></defs><rect x="100" y="100" width="824" height="824" rx="186" fill="url(#${id})"/>${MARK}`;
const t = (x, y, s, size = 15, c = INK, w = 600, more = "") => `<text x="${x}" y="${y}" font-size="${size}" fill="${c}" font-weight="${w}" ${more}>${s}</text>`;
const card = (x, y, w, h, inner, k = "", rot = 0, c = "#fff") => `<g transform="translate(${x} ${y}) rotate(${rot})"><g ${k}><rect x="7" y="10" width="${w}" height="${h}" rx="14" fill="#0003"/><rect width="${w}" height="${h}" rx="14" fill="${c}"/>${inner}</g></g>`;
const bar = (x, y, w, c = "#e6e1dc", k = "", h = 9) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${c}" ${k}/>`;
const tick = (x, y, k = "", r = 12) => `<g transform="translate(${x} ${y})"><g ${k}><circle r="${r}" fill="${GRN}"/><path d="M${-r * .42} ${r * .04}l${r * .3} ${r * .32} ${r * .56}-${r * .66}" fill="none" stroke="#fff" stroke-width="${r / 4.6}" stroke-linecap="round" stroke-linejoin="round"/></g></g>`;
const tile = (x, y, s) => `<g transform="translate(${x} ${y})"><g class="six-bob"><g transform="scale(${s / 824}) translate(-100 -100)"><rect x="155" y="182" width="824" height="824" rx="186" fill="#0003"/>${TILE("six-gp")}</g></g></g>`;
const hand = (x, y, k) => `<g transform="translate(${x} ${y})"><g ${k}><path d="M0 0l0 25 6.500-6 4.500 10 5-2.200-4.500-9.800 9 0z" fill="${INK}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></g></g>`;
const job = (y, l, c, name, role, k) => `<rect x="16" y="${y}" width="34" height="34" rx="9" fill="${c}"/>${t(33, y + 23, l, 17, "#fff", 700, 'text-anchor="middle"')}${t(60, y + 14, name, 14)}${t(60, y + 31, role, 13, GREY, 500)}${k ? tick(212, y + 17, k) : ""}`;
const cut = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
const QS = ["Looking for", "Where", "Allowed to work in", "Visa sponsor"];
const line = (y, i, vals) => { const x = vals[i]; return t(20, y, QS[i], 14, GREY, 500) + (x ? t(20, y + 22, esc(cut(x, 23)), 18) + tick(250, y + 12) : t(20, y + 22, "Waiting for your answer", 16, "#a5470f", 500)); };
const LY = [92, 150, 208, 266];
const PIC = {
 welcome: () => card(24, 30, 240, 206, t(16, 32, "Today's internships", 17) + job(48, "R", "#7a3e9d", "Example Robotics", "Software intern", 'k="pop 12"') + job(98, "C", "#1f4f8f", "Made-up Cloud", "Data intern", "") + job(148, "M", "#1c7060", "Sample Motors", "Mechanical intern", 'k="pop 18"'), "", -3)
  + card(146, 172, 228, 196, t(16, 32, "Application form", 17) + bar(16, 48, 54, "#cfc7c0", "", 7) + `<rect x="16" y="60" width="196" height="24" rx="6" fill="#f3efeb"/>` + bar(24, 68, 112, INK, 'k="fill 26"', 8) + bar(16, 94, 70, "#cfc7c0", "", 7) + `<rect x="16" y="106" width="196" height="24" rx="6" fill="#f3efeb"/>` + bar(24, 114, 158, INK, 'k="fill 34"', 8) + `<rect x="16" y="146" width="104" height="34" rx="8" fill="${OR}"/>` + t(68, 169, "Submit", 16, INK, 700, 'text-anchor="middle"') + tick(196, 163, 'k="pop 60"', 14), "", 2)
  + hand(238, 344, 'k="come 48"') + tile(306, 60, 62),
 signin: () => `<path d="M200 262V330" stroke="#fff" stroke-width="4" stroke-dasharray="1 11" stroke-linecap="round"/>` + [0, .9, 1.8].map(b => `<circle r="6" fill="#fff" cx="200"><animate attributeName="cy" from="258" to="318" dur="2.7s" begin="${b}s" repeatCount="indefinite"/></circle>`).join("")
  + card(56, 40, 288, 214, `<path d="M0 38V14A14 14 0 0 1 14 0H274A14 14 0 0 1 288 14V38Z" fill="#eee9e4"/><g fill="#c9c0b8"><circle cx="18" cy="19" r="5"/><circle cx="34" cy="19" r="5"/><circle cx="50" cy="19" r="5"/></g><rect x="70" y="8" width="180" height="22" rx="11" fill="#fff"/>${t(160, 24, "claude.ai", 14, GREY, 500, 'text-anchor="middle"')}<circle cx="144" cy="84" r="26" fill="#e3d3ee"/><circle cx="144" cy="76" r="9" fill="#7a3e9d"/><path d="M126 101a18 18 0 0 1 36 0" fill="#7a3e9d"/>${t(144, 136, "Is this you?", 17, INK, 600, 'text-anchor="middle"')}<rect x="84" y="152" width="120" height="38" rx="9" fill="${INK}"/>${t(144, 177, "Approve", 16, "#fff", 600, 'text-anchor="middle"')}${tick(172, 62, 'k="pop 52"', 14)}`)
  + hand(232, 226, 'k="come 26"') + tile(166, 318, 66),
 drive: () => { const p = "M96 118C150 40 270 60 276 214", paper = b => `<g><g transform="translate(-19 -25)"><rect x="3" y="4" width="38" height="50" rx="5" fill="#0003"/><rect width="38" height="50" rx="5" fill="#fff"/>${bar(7, 10, 24, "#1f4f8f", "", 5)}${bar(7, 21, 24, "#d8d1ca", "", 4)}${bar(7, 30, 18, "#d8d1ca", "", 4)}</g><animateMotion dur="5.400s" begin="${b}s" repeatCount="indefinite" path="${p}" calcMode="spline" keyTimes="0;1" keySplines=".45 0 .3 1"/></g>`;
  return `<path d="${p}" fill="none" stroke="#fff8" stroke-width="4" stroke-dasharray="1 12" stroke-linecap="round"/><path d="M186 190a14 14 0 0 1 14-14h48l18 20h84a14 14 0 0 1 14 14v126H186Z" fill="#e0a92e"/>` + [-.1, -1.9, -3.700].map(paper).join("") + `<path d="M186 236h178v100a14 14 0 0 1-14 14H200a14 14 0 0 1-14-14Z" fill="#ffcf5c"/>${t(275, 292, "Your Google", 18, INK, 700, 'text-anchor="middle"')}${t(275, 314, "Drive", 18, INK, 700, 'text-anchor="middle"')}` + tile(44, 76, 96) + `<g transform="translate(66 262)"><rect x="4" y="30" width="76" height="60" rx="12" fill="#0003"/><path d="M14 34V20a24 24 0 0 1 48 0v14" fill="none" stroke="#fff" stroke-width="9"/><rect y="28" width="76" height="58" rx="12" fill="#fff"/><circle cx="38" cy="52" r="7" fill="#1f4f8f"/><rect x="35" y="54" width="6" height="16" rx="3" fill="#1f4f8f"/></g>`; },
 cv: () => card(92, 38, 216, 296, `<circle cx="44" cy="46" r="22" fill="#d3e8e2"/><circle cx="44" cy="40" r="8" fill="#1c7060"/><path d="M29 61a15 15 0 0 1 30 0" fill="#1c7060"/>${t(78, 44, "Sam Lee", 18, INK, 700)}${t(78, 62, "Student", 14, GREY, 500)}${[88, 104, 120].map((y, i) => bar(22, y, [172, 150, 164][i])).join("")}${bar(22, 146, 70, INK)}${[164, 180].map((y, i) => bar(22, y, [160, 172][i])).join("")}${bar(22, 206, 90, INK)}${[224, 240, 256].map((y, i) => bar(22, y, [172, 130, 152][i])).join("")}<g class="six-scan"><rect x="-10" y="26" width="236" height="5" rx="2.500" fill="${OR}"/><rect x="0" y="31" width="216" height="20" fill="${OR}" opacity=".16"/></g>`)
  + [[16, 104, 106, "Python", 14, -4], [262, 158, 122, "Third year", 34, 4], [10, 222, 138, "Two projects", 54, 3], [236, 268, 146, "Speaks French", 72, -3]].map(([x, y, w, s, at, r]) => card(x, y, w, 40, t(16, 26, s, 16), `k="pop ${at}"`, r, "#ffd9cc")).join("") + tile(306, 34, 58),
 answers: vals => card(60, 48, 280, 312, `<path d="M0 62V14A14 14 0 0 1 14 0H266A14 14 0 0 1 280 14V62Z" fill="#ffd9cc"/>${t(20, 39, "Your search", 22, INK, 700)}<g fill="#a02c5a"><circle cy="62" r="9"/><circle cx="280" cy="62" r="9"/></g>` + LY.map((y, i) => `<g data-ln="${i}">${line(y, i, vals)}</g>`).join(""), "", -2) + tile(298, 30, 64),
 search: () => { const hot = {0: 5, 5: 27, 6: 49, 11: 71}, cs = ["#7a3e9d", "#1f4f8f", "#1c7060", "#a02c5a"]; let s = "";
  for (let i = 0; i < 12; i++){ const x = i % 3 * 118 + 28, y = (i / 3 | 0) * 84 + 34, on = [0, 5, 6, 11].includes(i); s += card(x, y, 104, 68, `<rect x="12" y="14" width="24" height="24" rx="6" fill="${on ? cs[i % 4] : "#d8d1ca"}"/>${bar(44, 16, 46, on ? INK : "#d8d1ca", "", 7)}${bar(44, 29, 32, "#d8d1ca", "", 6)}${bar(12, 50, 78, "#e6e1dc", "", 6)}` + (on ? tick(98, 6, `k="pop ${hot[i] + 5}"`, 13) : ""), "", 0, on ? "#fff" : "#f0d9d0"); }
  return s + `<g class="six-look"><g transform="translate(66 62)"><path d="M34 34L62 62" stroke="${INK}" stroke-width="14" stroke-linecap="round"/><circle r="44" fill="#fff3" stroke="${INK}" stroke-width="9"/><path d="M-26-16a30 30 0 0 1 18-14" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/></g></g>`; },
 found: () => card(76, 46, 250, 306, t(16, 34, "Internships for you", 19, INK, 700) + [["R", "#7a3e9d", "Example Robotics", "Software intern"], ["C", "#1f4f8f", "Made-up Cloud", "Data intern"], ["M", "#1c7060", "Sample Motors", "Firmware intern"], ["F", "#a02c5a", "Fake Finance", "Web intern"]].map((j, n) => job(56 + n * 50, ...j, "") + tick(224, 73 + n * 50)).join("") + t(16, 282, "and more", 15, GREY, 500), "", -3) + tile(312, 6, 62),
};
const FROM = {pop: "opacity:0;transform:scale(.8)", up: "opacity:0;transform:translateY(26px)", come: "opacity:0;transform:translate(50px,34px)", fill: "transform:scaleX(0)"};
// k="kind start" becomes a class and, the first time, a keyframe named six-k<kind>-<start> in the style element inside the box
const kify = (s, svg) => svg.replace(/k="(\w+) (\d+)"/g, (_, kind, at) => { at = +at; const n = `six-k${kind}-${at}`;
  if (!s.made.has(n)){ s.made.add(n); const end = `${kind === "fill" ? "" : "opacity:1;"}transform:none`; s.sheet.textContent += `@keyframes ${n}{0%,${at}%{${FROM[kind]}}${at + 5}%,94%{${end}}100%{${FROM[kind]}}}.six .${n}{animation:${n} 10s var(--six-out) infinite}`; }
  return `class="six-k six-k${kind} ${n}"`; });
const SVG = (a, d, c, w) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${a}">${d}</svg>`;
const ICON = {
  ok: SVG("Done", `<circle cx="12" cy="12" r="9.5"/><path pathLength="1" d="M8 12.3l2.7 2.7L16 9.6"/>`, 0, 2.2),
  wait: SVG("Working on it", `<path d="M12 3a9 9 0 1 1-9 9"/>`, 0, 2.4),
  idle: SVG("Not yet", `<circle cx="12" cy="12" r="9.5"/>`, 0, 2),
  err: SVG("Problem", `<circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v5.5M12 16.4v.1"/>`, 0, 2.4),
};
const num = (x, a = 0, b = 1) => Math.min(b, Math.max(a, +x || 0));
const str = x => x == null ? "" : String(x);
const btn = (cls, act) => { const e = document.createElement("button"); e.type = "button"; e.className = cls; e.dataset.six = act; return e; };
const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };
const make = html => { const e = document.createElement("template"); e.innerHTML = html; return e.content.firstElementChild; };

function build(box){
  box.replaceChildren();
  box.className = (box.className.replace(/(^| )six( |$)/g, " ") + " six").trim();
  box.innerHTML = `<style></style><section class="six-left" aria-label="${esc(APP_NAME)} setup"><div class="six-brand"><svg viewBox="100 100 824 824" aria-hidden="true">${TILE("six-gb")}</svg>${esc(APP_NAME)}</div>
<div class="six-prog" hidden><div class="six-pct" role="progressbar" aria-label="Setup done" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><b>0%</b><span></span></div><ol class="six-steps" aria-label="Setup steps">${NAMES.map((n, k) => `<li><button type="button" data-six="go" data-key="${k}" disabled>${n}<span class="six-vh"></span></button></li>`).join("")}</ol></div>
<div class="six-body"><h1 class="six-h"></h1><p class="six-sub"></p><p class="six-note"></p><div class="six-rows" aria-live="polite"></div><div class="six-dropbox"></div><div class="six-fields"></div><details class="six-more"><summary></summary><div></div></details><div class="six-errbox"></div><div class="six-links"></div></div>
<div class="six-foot"></div></section><div class="six-pic" aria-hidden="true"></div>`;
  const q = c => box.querySelector(c), s = {box, key: "", screen: "", pic: "", vals: "", party: false, shown: null, frame: 0, timers: new Set(), made: new Set(), sheet: q("style"), left: q(".six-left"),
    prog: q(".six-prog"), pct: q(".six-pct"), num: q(".six-pct b"), more: q(".six-pct span"), steps: [...box.querySelectorAll(".six-steps li")], body: q(".six-body"), picEl: q(".six-pic"), foot: q(".six-foot"), q: null, m: null, fk: ""};
  s.b = {h: q(".six-h"), sub: q(".six-sub"), note: q(".six-note"), rows: q(".six-rows"), drop: q(".six-dropbox"), fields: q(".six-fields"), more: q(".six-more"), err: q(".six-errbox"), links: q(".six-links")};
  s.b.more.addEventListener("focusout", e => { if (s.pending && !s.b.more.contains(e.relatedTarget)) later(s, () => { if (s.pending && !s.b.more.contains(document.activeElement)){ s.key = ""; sixDraw(box, s.v); } }, 0); });
  return s;
}
const later = (s, fn, ms) => { const id = setTimeout(() => { s.timers.delete(id); fn(); }, ms); s.timers.add(id); };
// whatever has the keyboard keeps it (by its id or its data-six hook) when its element is replaced
function keep(s, fn){
  const a = document.activeElement, mine = a && a !== s.box && s.box.contains(a);
  const sel = !mine ? "" : a.id ? "#" + CSS.escape(a.id) : a.dataset.six ? `[data-six=${JSON.stringify(a.dataset.six)}]` + (a.dataset.key != null ? `[data-key=${JSON.stringify(a.dataset.key)}]` : "") : "";
  fn();
  if (sel && document.activeElement !== a && !a.isConnected){ const b = s.box.querySelector(sel); if (b && !b.disabled) b.focus({preventScroll: true}); }
}
function put(parent, i, html){ // child i is this html: a child that already is stays, so a tick or spinner doesn't start again
  const old = parent.children[i];
  if (old && old._h === html) return;
  const e = make(html); e._h = html;
  if (old) old.replaceWith(e); else parent.append(e);
}
const trim = (parent, n) => { while (parent.children.length > n) parent.lastElementChild.remove(); };

function progress(s, got, show, lock){
  const now = Math.round(got.reduce((a, b) => a + b, 0) * 20), left = got.filter(g => g < 1).length, was = s.shown;
  s.prog.hidden = !show; s.prog.classList.toggle("six-full", now === 100); s.pct.setAttribute("aria-valuenow", now);
  const more = left ? `done, ${left} ${left === 1 ? "step" : "steps"} left` : "Setup complete"; setText(s.more, more); s.pct.setAttribute("aria-valuetext", now + "% " + more);
  const cur = s.cur;
  s.steps.forEach((li, k) => { const b = li.firstElementChild, ok = got[k] === 1; li.className = (k === cur ? "six-now " : "") + (ok ? "six-done" : "");
    b.style.setProperty("--w", got[k] * 100 + "%"); b.disabled = !ok || k === cur || lock; setText(b.lastElementChild, ok ? ", done" : "");
    if (k === cur) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
  if (now === was) return; s.shown = now; cancelAnimationFrame(s.frame);
  if (was == null || calm() || now < was || !show) return void setText(s.num, now + "%");
  const t0 = performance.now(), run = t => { const k = Math.min(1, Math.max(0, (t - t0) / 600)); setText(s.num, Math.round(was + (now - was) * (1 - (1 - k) ** 3)) + "%"); if (k < 1) s.frame = requestAnimationFrame(run); };
  s.frame = requestAnimationFrame(run); later(s, () => setText(s.num, s.shown + "%"), 700);
  s.num.animate([{transform: "none"}, {transform: "scale(1.18)", offset: .3}, {transform: "none"}], {duration: 450, easing: "cubic-bezier(.23,1,.32,1)"});
  s.pct.querySelectorAll(".six-plus").forEach(e => e.remove());
  const plus = document.createElement("i"); plus.className = "six-plus"; plus.setAttribute("aria-hidden", "true"); plus.textContent = `+${now - was}%`; s.pct.append(plus);
  plus.animate([{opacity: 0, transform: "translateY(4px)"}, {opacity: 1, transform: "translateY(-14px)", offset: .25}, {opacity: 1, transform: "translateY(-18px)", offset: .7}, {opacity: 0, transform: "translateY(-26px)"}], {duration: 1100, easing: "ease-out"}).onfinish = () => plus.remove();
  later(s, () => plus.remove(), 1300);
}
function party(s){
  if (calm()) return;
  for (let n = 0; n < 34; n++){ const b = document.createElement("i"), a = Math.random() * 6.3, d = 90 + Math.random() * 190; b.className = "six-bit"; b.style.background = ["#fff", OR, "#ffcf5c", "#e3d3ee"][n % 4]; s.picEl.append(b);
    b.animate([{opacity: 1, transform: "none"}, {opacity: 1, transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d - 60}px) rotate(${a * 90}deg)`, offset: .45, easing: "ease-in"}, {opacity: 0, transform: `translate(${Math.cos(a) * d * 1.2}px,${Math.sin(a) * d + 200}px) rotate(${a * 260}deg)`}], {duration: 1500 + Math.random() * 700, easing: "cubic-bezier(.23,1,.32,1)"}).onfinish = () => b.remove(); }
}
function fields(s, fl){
  const el = s.b.fields, fk = JSON.stringify(fl.map(f => [f.id, f.label, f.ph, !!f.app]));
  if (fk !== s.fk){
    s.fk = fk; const a = document.activeElement, i = [...el.querySelectorAll("input")].indexOf(a), typed = i >= 0 ? {v: a.value, s: a.selectionStart, e: a.selectionEnd} : null;
    const one = f => `<label class="six-fld" for="six-${esc(f.id)}"><span>${esc(f.label)}</span><input id="six-${esc(f.id)}" data-six-f="${esc(f.id)}"${f.app ? ' data-six-app="1"' : ""} autocomplete="off" placeholder="${esc(f.ph || "Type here")}" value="${esc(f.value)}"></label>`;
    const two = fl.length > 2 ? fl.length - 2 : fl.length;
    el.innerHTML = fl.slice(0, two).map(one).join("") + (two < fl.length ? `<div class="six-two">${fl.slice(two).map(one).join("")}</div>` : "");
    const n = el.querySelectorAll("input")[i]; if (typed && n){ n.value = typed.v; n.focus({preventScroll: true}); try { n.setSelectionRange(typed.s, typed.e); } catch {} }
  }
  el.querySelectorAll("input").forEach((inp, i) => { const v = str(fl[i].value); if (inp !== document.activeElement && inp.value !== v) inp.value = v; }); // never under somebody typing
}
function slot(s, k, spec, cls){
  let e = s[k];
  if (!spec){ if (e){ e.remove(); s[k] = null; } return; }
  if (!e){ e = s[k] = btn(cls, spec.act); if (k === "q") s.foot.prepend(e); else s.foot.append(e); }
  e.dataset.six = str(spec.act); setText(e, str(spec.label)); const off = k === "m" && !!spec.off; if (e.disabled !== off) e.disabled = off;
}

function sixDraw(box, v){
  v = v || {};
  let s = ST.get(box); if (!s || !box.contains(s.left)){ s = build(box); ST.set(box, s); }
  const key = JSON.stringify(v); if (key === s.key) return; s.key = key;
  const name = SCR[v.screen] ? v.screen : "welcome", sc = SCR[name], found = v.pic === "found", pic = PIC[v.pic] ? v.pic : name;
  const got = [0, 1, 2, 3, 4].map(i => num(Array.isArray(v.got) ? v.got[i] : 0)), b = s.b, rows = (Array.isArray(v.rows) ? v.rows : []).slice(0, 12), links = (Array.isArray(v.links) ? v.links : []).slice(0, 4);
  const fl = (Array.isArray(v.fields) ? v.fields : []).slice(0, 8).map(f => ({id: str(f && f.id).replace(/[^\w-]/g, ""), label: str(f && f.label), value: str(f && f.value), ph: str(f && f.ph), app: !!(f && f.app)}));
  const vals = [0, 1, 2, 3].map(i => str(Array.isArray(v.vals) ? v.vals[i] : "").trim());
  s.cur = name === "welcome" ? -1 : ["signin", "drive", "cv", "answers", "search"].indexOf(name);
  keep(s, () => {
    if (name !== s.screen){ // a new screen: its parts come in one after the other
      s.screen = name; s.body.classList.remove("six-enter"); void s.body.offsetWidth; s.body.classList.add("six-enter");
      s.body.classList.toggle("six-first", name === "welcome");
      let n = 0; [...s.body.children].forEach(e => e.style.setProperty("--n", n++)); later(s, () => s.body.children.length && [...s.body.children].forEach(e => e.style.removeProperty("--n")), 900);
    }
    progress(s, got, name !== "welcome", !!v.lock);
    const d = found && name === "search" ? FOUND : sc;
    setText(b.h, str(v.title) || d.h); setText(b.sub, str(v.sub) || d.sub || ""); b.sub.hidden = !b.sub.textContent;
    const note = found ? "" : sc.note || ""; if (b.note._h !== note){ b.note._h = note; b.note.innerHTML = note; } b.note.hidden = !note;
    rows.forEach((r, i) => { const st = ICON[r && r.st] ? r.st : "idle"; put(b.rows, i, `<div class="six-row ${st}">${ICON[st]}<div><b>${esc(r && r.title)}</b>${r && r.text ? `<p>${esc(r.text)}</p>` : ""}</div></div>`); }); trim(b.rows, rows.length);
    const drop = v.drop ? `<label class="six-drop"><input type="file" id="six-file" accept=".pdf,.docx,.txt,.md"><b>Drop your CV here</b><span>PDF, Word or text</span><em>Choose file</em></label>` : "";
    if (b.drop._h !== drop){ b.drop._h = drop; b.drop.innerHTML = drop; } b.drop.hidden = !drop;
    fields(s, fl); b.fields.hidden = !fl.length;
    const more = str(v.more); setText(b.more.firstElementChild, str(v.moreTitle) || "More"); s.v = v;
    if (b.more._h !== more){
      if (b.more.contains(document.activeElement)) s.pending = true; // not under somebody typing: it is drawn once the keyboard leaves
      else { const was = b.more.open, grp = new Set([...b.more.querySelectorAll("details[data-grp][open]")].map(d => d.dataset.grp)); b.more._h = more; s.pending = false;
        b.more.lastElementChild.innerHTML = more; b.more.open = was; b.more.querySelectorAll("details[data-grp]").forEach(d => d.open = grp.has(d.dataset.grp)); }
    }
    b.more.hidden = !more;
    const err = str(v.err), ek = err; if (b.err._h !== ek){ b.err._h = ek; b.err.innerHTML = err ? `<p class="six-err" role="alert">${esc(err)}</p>` : ""; if (err) requestAnimationFrame(() => b.err.scrollIntoView({block: "nearest"})); } b.err.hidden = !err;
    links.forEach((l, i) => { let e = b.links.children[i]; if (!e) e = b.links.appendChild(btn("six-link", "")); e.dataset.six = str(l && l.act); setText(e, str(l && l.label)); }); trim(b.links, links.length); b.links.hidden = !links.length;
    slot(s, "q", v.quiet, "six-quiet"); slot(s, "m", v.main, "six-go");
    // the picture: new when it changes; the answers one only changes its lines
    s.picEl.style.setProperty("--f", SCR[found ? "search" : name].f);
    if (pic !== s.pic){ s.pic = pic; s.vals = JSON.stringify(vals); s.picEl.querySelectorAll(".six-bit").forEach(e => e.remove());
      s.picEl.innerHTML = `<svg viewBox="0 0 400 400" aria-hidden="true">${kify(s, PIC[pic](vals))}</svg>`; if (calm()) s.picEl.firstChild.pauseAnimations(); }
    else if (pic === "answers" && JSON.stringify(vals) !== s.vals){ const was = JSON.parse(s.vals); s.vals = JSON.stringify(vals);
      LY.forEach((y, i) => { if (was[i] !== vals[i]){ const g = s.picEl.querySelector(`[data-ln="${i}"]`); if (g) g.innerHTML = line(y, i, vals); } }); }
    if (v.party && !s.party) party(s); s.party = !!v.party;
  });
}
function sixEnd(box){
  const s = ST.get(box);
  if (s){ cancelAnimationFrame(s.frame); s.timers.forEach(clearTimeout); s.timers.clear(); ST.delete(box); }
  box.replaceChildren(); box.classList.remove("six"); if (!box.getAttribute("class")) box.removeAttribute("class");
}
return {sixDraw, sixEnd, sixMark: `<svg viewBox="100 100 824 824" aria-hidden="true">${TILE("six-gn")}</svg>`};
})();
