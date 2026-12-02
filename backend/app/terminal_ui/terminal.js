"use strict";
const element = id => document.getElementById(id);
const form = element("login");
let socket, terminal, observer;
const server = new URLSearchParams(location.search).get("server");
const statusText = text => { element("status").textContent = text; };
const stop = () => socket?.close();
window.addEventListener("pagehide", stop);
element("disconnect").onclick = stop;
statusText("VM: " + (new URLSearchParams(location.search).get("name") || server));

form.onsubmit = event => {
  event.preventDefault();
  if (socket) return;
  const token = localStorage.getItem("np_token");
  if (!token || location.protocol !== "https:") {
    statusText("Buka dashboard melalui HTTPS dan login sebagai admin.");
    return;
  }
  if (!window.Terminal || !window.FitAddon) {
    statusText("Aset terminal belum tersedia. Build ulang image backend.");
    return;
  }
  const endpoint = new URL("../" + encodeURIComponent(server), location.href);
  endpoint.protocol = "wss:";
  const ws = socket = new WebSocket(endpoint);
  element("connect").disabled = true;
  statusText("Menghubungkan ke VM…");
  ws.onopen = () => ws.send(JSON.stringify({token}));
  ws.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (msg.type === "target") {
      ws.send(JSON.stringify({username: element("username").value, password: element("password").value}));
      element("password").value = "";
    } else if (msg.type === "ready") {
      form.hidden = true;
      element("disconnect").hidden = false;
      statusText("SSH terhubung");
      terminal = new Terminal({cursorBlink: true, theme: {background: "#020617"}});
      const fit = new FitAddon.FitAddon();
      terminal.loadAddon(fit);
      terminal.open(element("screen"));
      terminal.onData(data => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({type: "input", data}));
      });
      terminal.onResize(size => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({type: "resize", ...size}));
      });
      observer = new ResizeObserver(() => fit.fit());
      observer.observe(element("screen"));
      fit.fit();
      terminal.focus();
    } else if (msg.type === "output") {
      terminal?.write(msg.data);
    }
  };
  ws.onclose = event => {
    socket = null;
    observer?.disconnect();
    terminal?.dispose();
    terminal = undefined;
    element("password").value = "";
    form.hidden = false;
    element("connect").disabled = false;
    element("disconnect").hidden = true;
    statusText(event.reason || "Koneksi ditutup. Periksa konfigurasi terminal dan proxy HTTPS.");
  };
};
