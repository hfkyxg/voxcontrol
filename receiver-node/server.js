import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import dgram from "node:dgram";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "../web-pwa");
const STATE_FILE = path.join(__dirname, "state.json");
const HTTP_PORT = Number(process.env.PORT || 8080);
const WS_PORT = Number(process.env.WS_PORT || 8765);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

let currentState = {
  voiceGain: 1.0,
  sfxGain: 1.0,
  musicGain: 1.0,
  masterGain: 1.0,
  brightness: 1.0,
  playbackRate: 1.0,
  audioOutputMode: "both",
  nightMode: false,
  activePreset: "default",
  bypass: false
};

try {
  if (fs.existsSync(STATE_FILE)) {
    const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    currentState = { ...currentState, ...saved };
  }
} catch (_) {}

function saveStateToDisk() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(currentState, null, 2), "utf8");
  } catch (_) {}
}

const wsClients = new Set();
const deviceRegistry = new Map();

function discoverLanDevices(timeoutMs = 1500) {
  return new Promise((resolve) => {
    const found = new Map();
    let socket;
    try {
      socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    } catch (_) {
      resolve([]);
      return;
    }

    const msg = Buffer.from(
      "M-SEARCH * HTTP/1.1\r\n" +
        "HOST: 239.255.255.250:1900\r\n" +
        'MAN: "ssdp:discover"\r\n' +
        "MX: 1\r\n" +
        "ST: ssdp:all\r\n\r\n"
    );

    socket.on("message", (buf, rinfo) => {
      const text = buf.toString("utf8");
      const serverMatch = text.match(/^SERVER:\s*(.+)$/im);
      const stMatch = text.match(/^ST:\s*(.+)$/im);
      const locMatch = text.match(/^LOCATION:\s*(.+)$/im);
      const server = serverMatch ? serverMatch[1].trim() : "Dispositivo UPnP/DLNA";
      const st = stMatch ? stMatch[1].trim() : "";
      const key = `${rinfo.address}`;
      if (!found.has(key)) {
        found.set(key, {
          ip: rinfo.address,
          server,
          st,
          location: locMatch ? locMatch[1].trim() : "",
          label: server.split("/")[0].slice(0, 36)
        });
      }
    });

    socket.on("error", () => {
      try { socket.close(); } catch (_) {}
      resolve(Array.from(found.values()));
    });

    socket.bind(0, () => {
      try {
        socket.setMulticastTTL(2);
        socket.send(msg, 0, msg.length, 1900, "239.255.255.250");
      } catch (_) {}
    });

    setTimeout(() => {
      try { socket.close(); } catch (_) {}
      resolve(Array.from(found.values()));
    }, timeoutMs);
  });
}
function getDevicesList() {
  const unique = new Map();
  for (const dev of deviceRegistry.values()) {
    unique.set(dev.id, dev);
  }
  return Array.from(unique.values());
}

function broadcastDevicesList() {
  const frame = encodeWsText(JSON.stringify({ type: "DEVICES_LIST", devices: getDevicesList() }));
  for (const sock of wsClients) {
    if (!sock.destroyed) sock.write(frame);
  }
}

function buildStateSync() {
  return JSON.stringify({
    type: "STATE_SYNC",
    device: "VoxControl Receiver (Node)",
    channels: 2,
    sampleRate: 48000,
    clients: wsClients.size,
    payload: currentState
  });
}

function encodeWsText(text) {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function broadcastState(excludeSocket = null, targetDeviceId = "all") {
  const frame = encodeWsText(buildStateSync());
  for (const sock of wsClients) {
    if (sock === excludeSocket || sock.destroyed) continue;
    if (targetDeviceId && targetDeviceId !== "all") {
      const info = deviceRegistry.get(sock);
      if (!info || info.id !== targetDeviceId) continue;
    }
    sock.write(frame);
  }
}

function decodeWsFrames(buffer, onMessage) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const byte1 = buffer[offset];
    const byte2 = buffer[offset + 1];
    const opcode = byte1 & 0x0f;
    const masked = (byte2 & 0x80) !== 0;
    let payloadLen = byte2 & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }

    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;

    if (opcode === 0x8) {
      return { remaining: Buffer.alloc(0), closed: true };
    }
    if (opcode === 0x9) {
      // Reply to WebSocket ping with pong (0x8A)
      onMessage(null, true);
      offset += totalLen;
      continue;
    }

    const dataStart = offset + headerLen + maskLen;
    const payload = Buffer.alloc(payloadLen);
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = buffer[dataStart + i] ^ mask[i % 4];
      }
    } else {
      buffer.copy(payload, 0, dataStart, dataStart + payloadLen);
    }

    if (opcode === 0x1) {
      onMessage(payload.toString("utf8"));
    }
    offset += totalLen;
  }
  return { remaining: buffer.subarray(offset), closed: false };
}

// 1. HTTP Server (Self-Hosted PWA + /api/health)
const httpServer = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  if (urlPath === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ status: "ok", device: "VoxControl Receiver (Node)", clients: wsClients.size, state: currentState }));
    return;
  }

  if (urlPath === "/api/state" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const patch = JSON.parse(body || "{}");
        currentState = { ...currentState, ...patch };
        saveStateToDisk();
        broadcastState(null, "all");
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, state: currentState }));
      } catch (_) {
        res.writeHead(400);
        res.end("Bad JSON");
      }
    });
    return;
  }

  if (urlPath === "/api/devices") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ devices: getDevicesList() }));
    return;
  }

  if (urlPath === "/api/discover") {
    discoverLanDevices(1400).then((lanDevices) => {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ lanDevices, webDevices: getDevicesList() }));
    });
    return;
  }

  if (urlPath === "/api/network") {
    const lanIp = getLanIp();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      lanIp,
      lanUrl: `http://${lanIp}:${HTTP_PORT}`,
      wsUrl: `ws://${lanIp}:${WS_PORT}`,
      clients: wsClients.size
    }));
    return;
  }

  const safePath = urlPath === "/" ? "/index.html" : urlPath;
  const fullPath = path.normalize(path.join(WEB_DIR, safePath));
  if (!fullPath.startsWith(WEB_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }
    const ext = path.extname(fullPath);
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(data);
  });
});

// 2. WebSocket Server on both HTTP port (8080) and WS port (8765)
const wsServer = http.createServer();
function handleWsUpgrade(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash("sha1")
    .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");

  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "",
      ""
    ].join("\r\n")
  );

  wsClients.add(socket);
  broadcastState();

  let rxBuffer = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    rxBuffer = Buffer.concat([rxBuffer, chunk]);
    const result = decodeWsFrames(rxBuffer, (text, isPing = false) => {
      if (isPing) {
        socket.write(Buffer.from([0x8a, 0x00]));
        return;
      }
      try {
        const msg = JSON.parse(text);
        if (msg.type === "PING") {
          socket.write(encodeWsText(JSON.stringify({ type: "PONG" })));
        } else if (msg.type === "REGISTER_DEVICE" && msg.payload) {
          const devId = String(msg.payload.id || `dev-${wsClients.size}`);
          for (const [oldSock, info] of deviceRegistry.entries()) {
            if (oldSock !== socket && info.id === devId) {
              deviceRegistry.delete(oldSock);
            }
          }
          deviceRegistry.set(socket, {
            id: devId,
            name: String(msg.payload.name || "Dispositivo"),
            kind: String(msg.payload.kind || "PC")
          });
          broadcastDevicesList();
        } else if (msg.type === "SET_PARAMS" && msg.payload) {
          currentState = { ...currentState, ...msg.payload };
          saveStateToDisk();
          broadcastState(socket, msg.targetDeviceId || "all");
        } else if (msg.type === "MEDIA_CONTROL" && msg.action) {
          const frame = encodeWsText(JSON.stringify({
            type: "MEDIA_CONTROL",
            action: msg.action,
            value: msg.value
          }));
          for (const sock of wsClients) {
            if (sock === socket || sock.destroyed) continue;
            if (msg.targetDeviceId && msg.targetDeviceId !== "all") {
              const info = deviceRegistry.get(sock);
              if (!info || info.id !== msg.targetDeviceId) continue;
            }
            sock.write(frame);
          }
        } else if (["WEBRTC_WATCH", "WEBRTC_OFFER", "WEBRTC_ANSWER", "WEBRTC_ICE"].includes(msg.type)) {
          const frame = encodeWsText(text);
          for (const sock of wsClients) {
            if (sock === socket || sock.destroyed) continue;
            if (msg.targetDeviceId && msg.targetDeviceId !== "all") {
              const info = deviceRegistry.get(sock);
              if (!info || info.id !== msg.targetDeviceId) continue;
            }
            sock.write(frame);
          }
        } else if (msg.type === "CONNECT_REQUEST" && msg.targetDeviceId) {
          const frame = encodeWsText(JSON.stringify({
            type: "CONNECT_REQUEST",
            fromId: msg.fromId,
            fromName: msg.fromName || "Dispositivo",
            targetDeviceId: msg.targetDeviceId
          }));
          for (const [sock, info] of deviceRegistry.entries()) {
            if (info.id === msg.targetDeviceId && !sock.destroyed) sock.write(frame);
          }
        } else if (msg.type === "CONNECT_ACCEPT" && msg.targetDeviceId) {
          const frame = encodeWsText(JSON.stringify({
            type: "CONNECT_ACCEPT",
            fromId: msg.fromId,
            fromName: msg.fromName || "Dispositivo",
            targetDeviceId: msg.targetDeviceId
          }));
          for (const [sock, info] of deviceRegistry.entries()) {
            if (info.id === msg.targetDeviceId && !sock.destroyed) sock.write(frame);
          }
        }
      } catch (_) {}
    });
    rxBuffer = result.remaining;
    if (result.closed) {
      wsClients.delete(socket);
      socket.end();
    }
  });

  socket.on("close", () => {
    wsClients.delete(socket);
    deviceRegistry.delete(socket);
    broadcastState();
    broadcastDevicesList();
  });
  socket.on("error", () => {
    wsClients.delete(socket);
    deviceRegistry.delete(socket);
  });
}

httpServer.on("upgrade", handleWsUpgrade);
wsServer.on("upgrade", handleWsUpgrade);

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "127.0.0.1";
}

httpServer.listen(HTTP_PORT, "0.0.0.0", () => {
  const lanIp = getLanIp();
  console.log(`VoxControl HTTP UI: http://localhost:${HTTP_PORT}  (LAN: http://${lanIp}:${HTTP_PORT})`);
});

wsServer.listen(WS_PORT, "0.0.0.0", () => {
  console.log(`VoxControl WebSocket: ws://localhost:${WS_PORT}`);
});
