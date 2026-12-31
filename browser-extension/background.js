(() => {
  "use strict";

  const WS_URL = "ws://127.0.0.1:8080";
  let ws = null;
  let reconnectTimer = null;
  let pingTimer = null;

  function broadcastToTabs(msg) {
    chrome.tabs.query({}, (tabs) => {
      if (!Array.isArray(tabs)) return;
      for (const tab of tabs) {
        if (!tab.id) continue;
        chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
      }
    });
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    try {
      ws = new WebSocket(WS_URL);
      ws.addEventListener("open", () => {
        ws.send(JSON.stringify({
          type: "REGISTER_DEVICE",
          device: { id: "vox-ext-bridge", name: "Extensão Navegador", kind: "PC" }
        }));
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "PING", ts: Date.now() }));
          }
        }, 20000);
      });

      ws.addEventListener("message", (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg && (msg.type === "MEDIA_CONTROL" || msg.type === "STATE_SYNC")) {
            broadcastToTabs(msg);
          }
        } catch (_) {}
      });

      ws.addEventListener("close", () => {
        if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
        ws = null;
        if (!reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 2000);
        }
      });

      ws.addEventListener("error", () => {
        try { ws.close(); } catch (_) {}
      });
    } catch (_) {}
  }

  connect();
})();
