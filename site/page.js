// Picks the download button for the visitor's computer, and reads site/version.json if it is there.
// Without this script the page still works: both download links show and every text is readable.
// The two download links are in index.html (the list with data-os), and only there.
(() => {
  "use strict";
  const $ = s => document.querySelector(s);
  const links = {};
  document.querySelectorAll("a[data-os]").forEach(a => { links[a.dataset.os] = a; });
  const NAMES = {mac: "Mac", windows: "Windows"};

  // Which computer is this? Phones and tablets get no download. An iPad says it is a Mac, but it has a touch screen.
  const ua = navigator.userAgent || "", touch = navigator.maxTouchPoints || 0;
  let os = "other";
  if (/iPhone|iPad|iPod|Android/i.test(ua) || (/Macintosh/.test(ua) && touch > 1)) os = "phone";
  else if (/Windows/.test(ua)) os = "windows";
  else if (/Macintosh|Mac OS X/.test(ua)) os = "mac";
  document.documentElement.dataset.os = os;

  const show = which => document.querySelectorAll("[data-for]").forEach(e => { e.hidden = e.dataset.for !== which; });
  const folds = {mac: $("#open-mac"), windows: $("#open-windows")};
  for (const k in folds) if (folds[k]) folds[k].open = os === k || os === "other"; // the visitor's own one is open

  if (os === "mac" || os === "windows"){
    const other = os === "mac" ? "windows" : "mac";
    const big = $("#big"), o = $("#other");
    big.href = links[os].href; big.textContent = "Download for " + NAMES[os];
    o.href = links[other].href; o.textContent = "Download for " + NAMES[other] + " instead";
    show("one");
  } else if (os === "phone"){
    show("phone");
    const b = $("#share"), say = $("#shared");
    const canShare = typeof navigator.share === "function";
    b.textContent = canShare ? "Share this page" : "Copy the address";
    b.addEventListener("click", async () => {
      const url = location.href.split("#")[0];
      try {
        if (canShare){ await navigator.share({title: document.title, url}); return; }
        await navigator.clipboard.writeText(url);
        say.textContent = "Address copied. Open it on your computer.";
      } catch (e) {
        if (e && e.name === "AbortError") return; // closed the share window
        say.textContent = "Could not copy. The address is " + url;
      }
    });
  } else show("both");

  // version.json: {"version": "1.2.3", "size": {"mac": "98 MB", "windows": "81 MB"}, "signed": {"mac": false, "windows": false}}
  // Every part is optional. Only plain values of the right shape are used, and they are shown as text.
  const OK_VERSION = /^[0-9][0-9A-Za-z.+-]{0,23}$/, OK_SIZE = /^[0-9]{1,4}([.,][0-9]{1,2})? ?(KB|MB|GB)$/;
  const done = () => { document.documentElement.dataset.ready = "1"; };
  fetch("version.json", {cache: "no-cache"}).then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
    if (j && typeof j === "object" && !Array.isArray(j)){
      const version = typeof j.version === "string" && OK_VERSION.test(j.version) ? j.version : "";
      const size = j.size && typeof j.size === "object" ? j.size : {};
      const sizeOf = k => typeof size[k] === "string" && OK_SIZE.test(size[k]) ? size[k] : "";
      if (os === "mac" || os === "windows"){
        const bits = [version && "Version " + version, sizeOf(os)].filter(Boolean);
        if (bits.length){ const m = $("#filemeta"); m.textContent = bits.join(", "); m.hidden = false; }
      } else if (os === "other"){
        for (const k in links){ const s = sizeOf(k); if (s) links[k].textContent += " (" + s + ")"; }
      }
      // Signed copies need no "first time" help: that part goes, per system, and the whole section when both are signed.
      const signed = j.signed && typeof j.signed === "object" ? j.signed : {};
      for (const k in folds) if (signed[k] === true && folds[k]) folds[k].remove();
      if (!document.querySelector("#first-time details")){ const s = $("#first-time"); if (s) s.remove(); }
    }
    done();
  });
})();
