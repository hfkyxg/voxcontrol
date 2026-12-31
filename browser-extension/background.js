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
          if (msg && msg.type === "MEDIA_CONTROL" && (msg.action === "openUrl" || msg.action === "searchMedia")) {
            const rawVal = String(msg.value || "").trim();
            if (!rawVal) return;
            const targetUrl = /^https?:\/\//i.test(rawVal)
              ? rawVal
              : `https://www.google.com/search?q=${encodeURIComponent(rawVal)}`;
            chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
              if (Array.isArray(tabs) && tabs[0] && tabs[0].id) {
                chrome.tabs.update(tabs[0].id, { url: targetUrl });
              } else {
                chrome.tabs.create({ url: targetUrl });
              }
            });
            return;
          }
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
            chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "MEDIA_PROGRESS" && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  });

  connect();
          }, 2000);
        }
      });

      ws.addEventListener("error", () => {
        try { ws.close(); } catch (_) {}
      });
    } catch (_) {}
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "MEDIA_PROGRESS" && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  });

  connect();
})();
