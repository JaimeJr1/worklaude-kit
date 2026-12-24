// The only door between the page and the app: one function to ask, one to listen. bridge.js gives it the shapes the page knows.
const {contextBridge, ipcRenderer} = require("electron");
let hear = null;
ipcRenderer.on("wl:event", (_e, ev) => { if (hear) hear(ev); });
contextBridge.exposeInMainWorld("wlDoor", {
  start: ipcRenderer.sendSync("wl:start"),
  ask: (what, args) => ipcRenderer.invoke("wl:ask", String(what), args), // {ok, value} or {ok: false, code, message}: an Error would lose its code on the way
  listen: f => { hear = f; },
});
