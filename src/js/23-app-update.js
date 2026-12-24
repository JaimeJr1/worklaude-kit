// --- the app's own update line (the app only) ---------------------------------------------------------------------
// One quiet line above the page's first note, only when there is something to do. The app says {status, version, waiting}
// (HOST.updateState) and nothing else, but the page still takes only a plain version number and a known status. It does
// its own drawing in its own box, so the rest of the page is never redrawn and a focused button keeps its focus.
if (HOST && HOST.updateState){
  const VER = /^\d{1,4}(\.\d{1,4}){2}$/, STATES = ["none", "downloading", "ready", "manual", "failed"];
  let upd = {status: "none", version: "", waiting: false}, line = null, shown = null, going = false, pressing = false;
  const take = s => s && typeof s === "object" && STATES.includes(s.status) ? {status: s.status, version: typeof s.version === "string" && VER.test(s.version) ? s.version : "", waiting: s.waiting === true} : {status: "none", version: "", waiting: false};
  const btn = label => `<button type="button" class="btn" data-appupd="1">${label}</button>`;
  function words(){
    if (sixOn()) return ""; // the first setup screens have the whole window
    const {status, version, waiting} = upd, name = esc(APP_NAME);
    if (going) return `<p>${name} is restarting.</p>`;
    if (status === "ready" && version) return waiting ? `<p>It updates when Claude finishes the form it is on.</p>` : `<p>${name} ${version} is ready.</p>${btn("Restart to update")}`;
    if (status === "manual" && version) return `<p>${name} ${version} is here.</p>${btn("Get it")}`;
    if (status === "failed") return `<p>The update didn't arrive. ${name} tries again later.</p>`;
    return "";
  }
  function draw(){
    const n = $("notice"); if (!line && !(n && n.parentNode)) return;
    if (!line){
      line = document.createElement("div"); line.id = "appupd"; line.className = "note appupd"; line.setAttribute("role", "status"); line.setAttribute("tabindex", "-1"); line.hidden = true;
      n.parentNode.insertBefore(line, n); // first thing under the greeting, before the page's own notes
    }
    const html = words();
    if (html === shown) return; // the same words: nothing is touched, so nothing loses its place
    const had = line.contains(document.activeElement);
    shown = html; line.hidden = !html; line.innerHTML = html;
    if (had) (line.querySelector("[data-appupd]") || line).focus(); // the button was drawn again or went away
  }
  async function poll(){
    going = false;
    try { upd = take(await HOST.updateState()); } catch { return; } // the door is closed or the app is older: leave what is there
    draw();
  }
  document.addEventListener("click", async ev => {
    const b = ev.target && ev.target.closest && ev.target.closest("[data-appupd]"); if (!b || pressing) return;
    pressing = true;
    try {
      const r = await HOST.updateNow();
      if (r && r.waiting === true) upd = {...upd, waiting: true}; else if (r && r.ok === true && upd.status === "ready") going = true;
    } catch {} // the button stays; the app already said why in its own log
    pressing = false; draw();
  });
  window.addEventListener("focus", poll);
  setTimeout(poll, 0);
  setInterval(poll, 10 * 6e4);
  setInterval(draw, 2000); // the setup screens end without telling this file
}
