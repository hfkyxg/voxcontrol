import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import dgram from "node:dgram";
import net from "node:net";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "../web-pwa");
const STATE_FILE = path.join(__dirname, "state.json");
const HTTP_PORT = Number(process.env.PORT || 8080);
const WS_PORT = Number(process.env.WS_PORT || 8765);

const MAX_HTTP_BODY = 16 * 1024;
const MAX_WS_PAYLOAD = 64 * 1024;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 180;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

const DEFAULT_STATE = Object.freeze({
  voiceGain: 1.0,
  sfxGain: 1.0,
  musicGain: 1.0,
  masterGain: 1.0,
  brightness: 1.0,
  contrast: 1.0,
  saturation: 1.0,
  playbackRate: 1.0,
  audioOutputMode: "both",
  isPaused: false,
  nightMode: false,
  activePreset: "default",
  bypass: false
});

const rooms = new Map();
const ipRateMap = new Map();
const pairingCodes = new Map();
const roomCodes = new Map();

function getOrCreatePairingCode(roomId) {
  const id = sanitizeRoomId(roomId);
  if (roomCodes.has(id)) return roomCodes.get(id);
  let code;
  do {
    code = String(crypto.randomInt(1000, 10000));
  } while (pairingCodes.has(code));
  pairingCodes.set(code, id);
  roomCodes.set(id, code);
  return code;
}

function sanitizeRoomId(raw) {
  const s = String(raw || "local").trim();
  return /^[a-zA-Z0-9_-]{1,32}$/.test(s) ? s : "local";
}

function sanitizeText(raw, maxLen = 32) {
  return String(raw || "")
    .replace(/[<>&"'`]/g, "")
    .trim()
    .slice(0, maxLen);
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function sanitizeStatePatch(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  if ("voiceGain" in raw) out.voiceGain = clampNum(raw.voiceGain, 0, 2.5, 1.0);
  if ("sfxGain" in raw) out.sfxGain = clampNum(raw.sfxGain, 0, 2.0, 1.0);
  if ("musicGain" in raw) out.musicGain = clampNum(raw.musicGain, 0, 2.0, 1.0);
  if ("masterGain" in raw) out.masterGain = clampNum(raw.masterGain, 0, 2.0, 1.0);
  if ("brightness" in raw) out.brightness = clampNum(raw.brightness, 0.5, 1.5, 1.0);
  if ("contrast" in raw) out.contrast = clampNum(raw.contrast, 0.7, 1.4, 1.0);
  if ("saturation" in raw) out.saturation = clampNum(raw.saturation, 0.5, 1.5, 1.0);
  if ("playbackRate" in raw) out.playbackRate = clampNum(raw.playbackRate, 0.5, 2.0, 1.0);
  if ("audioOutputMode" in raw && ["phone", "pc", "both"].includes(raw.audioOutputMode)) {
    out.audioOutputMode = raw.audioOutputMode;
  }
  if ("isPaused" in raw) out.isPaused = Boolean(raw.isPaused);
  if ("nightMode" in raw) out.nightMode = Boolean(raw.nightMode);
  if ("bypass" in raw) out.bypass = Boolean(raw.bypass);
  if ("activePreset" in raw) {
    out.activePreset = raw.activePreset === null ? null : sanitizeText(raw.activePreset, 24) || null;
  }
  return out;
}

function getRoom(roomId) {
  const id = sanitizeRoomId(roomId);
  if (!rooms.has(id)) {
    let initialState = { ...DEFAULT_STATE };
    if (id === "local") {
      try {
        if (fs.existsSync(STATE_FILE)) {
          const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
          initialState = { ...initialState, ...sanitizeStatePatch(saved) };
        }
      } catch (_) {}
    }
    rooms.set(id, {
      id,
      state: initialState,
      wsClients: new Set(),
      deviceRegistry: new Map()
    });
  }
  return rooms.get(id);
}

function saveLocalState(room) {
  if (room.id !== "local") return;
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(room.state, null, 2), "utf8");
  } catch (_) {}
}

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = ipRateMap.get(ip);
  if (!entry || now - entry.start > RATE_LIMIT_WINDOW_MS) {
    ipRateMap.set(ip, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= RATE_LIMIT_MAX;
}

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://api.qrserver.com; connect-src 'self' ws: wss:; media-src 'self' blob: mediastream:; object-src 'none'; frame-ancestors 'none'"
  );
}

function getDevicesList(room) {
  const unique = new Map();
  for (const dev of room.deviceRegistry.values()) {
    unique.set(dev.id, dev);
  }
  return Array.from(unique.values());
}

function buildStateSync(room) {
  return JSON.stringify({
    type: "STATE_SYNC",
    room: room.id,
    device: "VoxControl Receiver (Node)",
    channels: 2,
    sampleRate: 48000,
    clients: room.wsClients.size,
    payload: room.state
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

function broadcastDevicesList(room) {
  const frame = encodeWsText(JSON.stringify({ type: "DEVICES_LIST", devices: getDevicesList(room) }));
  for (const sock of room.wsClients) {
    if (!sock.destroyed) sock.write(frame);
  }
}

function broadcastState(room, excludeSocket = null, targetDeviceId = "all") {
  const frame = encodeWsText(buildStateSync(room));
  for (const sock of room.wsClients) {
    if (sock === excludeSocket || sock.destroyed) continue;
    if (targetDeviceId && targetDeviceId !== "all") {
      const info = room.deviceRegistry.get(sock);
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

    if (payloadLen > MAX_WS_PAYLOAD) {
      return { remaining: Buffer.alloc(0), closed: true };
    }

    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;

    if (opcode === 0x8) return { remaining: Buffer.alloc(0), closed: true };
    if (opcode === 0x9) {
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

    if (opcode === 0x1) onMessage(payload.toString("utf8"), false);
    offset += totalLen;
  }
  return { remaining: buffer.subarray(offset), closed: false };
}

function isPrivateLanHost(hostname) {
  return /^(127\.0\.0\.1|localhost|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname);
}

async function fetchUpnpInfo(locationUrl, fallbackLabel, ip) {
  try {
    const u = new URL(locationUrl);
    if (!isPrivateLanHost(u.hostname)) return { ip, label: fallbackLabel, controlUrl: "" };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 900);
    const res = await fetch(locationUrl, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return { ip, label: fallbackLabel, controlUrl: "" };
    const xml = await res.text();
    const nameMatch = xml.match(/<friendlyName>([^<]+)<\/friendlyName>/i);
    const rcMatch = xml.match(/RenderingControl[\s\S]*?<controlURL>([^<]+)<\/controlURL>/i);
    const avMatch = xml.match(/AVTransport:1[\s\S]*?<controlURL>([^<]+)<\/controlURL>/i);
    const controlUrl = rcMatch ? new URL(rcMatch[1].trim(), u.origin).toString() : "";
    const avTransportUrl = avMatch ? new URL(avMatch[1].trim(), u.origin).toString() : "";
    return {
      ip,
      label: sanitizeText(nameMatch ? nameMatch[1] : fallbackLabel, 36) || fallbackLabel,
      controlUrl,
      avTransportUrl
    };
  } catch (_) {
    return { ip, label: fallbackLabel, controlUrl: "" };
  }
}

function probePort(ip, port, timeoutMs = 260) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch (_) {}
      resolve(ok);
    };
    sock.setTimeout(timeoutMs);
    sock.once("connect", () => finish(true));
    sock.once("timeout", () => finish(false));
    sock.once("error", () => finish(false));
    sock.connect(port, ip);
  });
}

async function probeSubnetTvs(lanIp) {
  const parts = lanIp.split(".");
  if (parts.length !== 4 || lanIp === "127.0.0.1") return [];
  const prefix = parts.slice(0, 3).join(".");
  const targets = [
    { port: 8008, label: "Android TV / Chromecast", protocol: "cast" },
    { port: 5555, label: "TV Box Android / Fire Stick", protocol: "adb" },
    { port: 8001, label: "Samsung Smart TV", protocol: "samsung" },
    { port: 3000, label: "LG WebOS Smart TV", protocol: "webos" },
    { port: 8060, label: "Roku TV", protocol: "roku" },
    { port: 7000, label: "Apple TV / AirPlay", protocol: "airplay" },
    { port: 1925, label: "Philips Smart TV", protocol: "philips" },
    { port: 50000, label: "Sony Bravia TV", protocol: "sony" }
  ];
  const found = [];
  const batch = [];
  for (let i = 1; i <= 254; i++) {
    const ip = `${prefix}.${i}`;
    if (ip === lanIp) continue;
    batch.push(
      (async () => {
        for (const t of targets) {
          if (await probePort(ip, t.port, 240)) {
            let label = t.label;
            if (t.port === 8008) {
              const info = await fetchUpnpInfo(`http://${ip}:8008/ssdp/device-desc.xml`, t.label, ip);
              label = info.label;
            }
            found.push({ ip, label, controlUrl: "", protocol: t.protocol });
            break;
          }
        }
      })()
    );
  }
  await Promise.all(batch);
  return found;
}

function discoverArpDevices(lanIp) {
  return new Promise((resolve) => {
    const parts = lanIp.split(".");
    if (parts.length !== 4 || lanIp === "127.0.0.1") {
      resolve([]);
      return;
    }
    const prefix = parts.slice(0, 3).join(".");
    execFile("arp", ["-a"], { timeout: 1200 }, (err, stdout) => {
      if (err || !stdout) {
        resolve([]);
        return;
      }
      const list = [];
      const lines = stdout.split(/\r?\n/);
      for (const line of lines) {
        const m = line.match(/(\d{1,3}(?:\.\d{1,3}){3})\s+([0-9a-f-]{17})/i);
        if (!m) continue;
        const ip = m[1];
        const mac = m[2].toLowerCase();
        if (!ip.startsWith(prefix + ".") || ip === lanIp || ip.endsWith(".1") || ip.endsWith(".255")) continue;
        if (mac === "ff-ff-ff-ff-ff-ff") continue;
        list.push({ ip, label: `TV Box / Wi-Fi (${mac.slice(0, 8)})`, controlUrl: "", protocol: "lan" });
      }
      resolve(list);
    });
  });
}

function discoverLanDevices(timeoutMs = 1400) {
  return new Promise((resolve) => {
    const rawFound = new Map();
    let socket;
    try {
      socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    } catch (_) {
      probeSubnetTvs(getLanIp()).then(resolve);
      return;
    }

    const targets = [
      "ssdp:all",
      "urn:dial-multiscreen-org:service:dial:1",
      "urn:schemas-upnp-org:device:MediaRenderer:1"
    ];

    socket.on("message", (buf, rinfo) => {
      const text = buf.toString("utf8");
      const serverMatch = text.match(/^SERVER:\s*(.+)$/im);
      const locMatch = text.match(/^LOCATION:\s*(.+)$/im);
      const server = serverMatch ? serverMatch[1].trim() : "Dispositivo UPnP/DLNA";
      if (!rawFound.has(rinfo.address)) {
        rawFound.set(rinfo.address, {
          ip: rinfo.address,
          location: locMatch ? locMatch[1].trim() : "",
          label: sanitizeText(server.split("/")[0], 36) || "TV / UPnP"
        });
      }
    });

    socket.on("error", () => {
      try { socket.close(); } catch (_) {}
      probeSubnetTvs(getLanIp()).then(resolve);
    });

    socket.bind(0, () => {
      try {
        socket.setMulticastTTL(2);
        targets.forEach((st) => {
          const msg = Buffer.from(
            "M-SEARCH * HTTP/1.1\r\n" +
              "HOST: 239.255.255.250:1900\r\n" +
              'MAN: "ssdp:discover"\r\n' +
              "MX: 1\r\n" +
              `ST: ${st}\r\n\r\n`
          );
          socket.send(msg, 0, msg.length, 1900, "239.255.255.250");
        });
      } catch (_) {}
    });

    setTimeout(async () => {
      try { socket.close(); } catch (_) {}
      const lanIp = getLanIp();
      const [ssdpEnriched, subnetHits, arpHits] = await Promise.all([
        Promise.all(
          Array.from(rawFound.values()).map((d) =>
            d.location ? fetchUpnpInfo(d.location, d.label, d.ip) : Promise.resolve({ ip: d.ip, label: d.label, controlUrl: "" })
          )
        ),
        probeSubnetTvs(lanIp),
        discoverArpDevices(lanIp)
      ]);
      const merged = new Map();
      ssdpEnriched.forEach((d) => merged.set(d.ip, d));
      subnetHits.forEach((d) => {
        if (!merged.has(d.ip)) merged.set(d.ip, d);
      });
      arpHits.forEach((d) => {
        if (!merged.has(d.ip)) merged.set(d.ip, d);
      });
      resolve(Array.from(merged.values()));
    }, timeoutMs);
  });
}

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "127.0.0.1";
}

// 1. HTTP Server (Self-Hosted PWA + Isolated Room APIs)
const httpServer = http.createServer((req, res) => {
  setSecurityHeaders(res);
  const ip = req.socket.remoteAddress || "unknown";
  if (!checkRateLimit(ip)) {
    res.writeHead(429, { "Content-Type": "text/plain" });
    res.end("Too Many Requests");
    return;
  }

  const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const urlPath = parsedUrl.pathname;
  const room = getRoom(parsedUrl.searchParams.get("room"));

  if (urlPath === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ status: "ok", room: room.id, device: "VoxControl Receiver (Node)", clients: room.wsClients.size, state: room.state }));
    return;
  }

  if (urlPath === "/api/state" && req.method === "POST") {
    let body = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_HTTP_BODY) {
        res.writeHead(413);
        res.end("Payload Too Large");
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on("end", () => {
      if (size > MAX_HTTP_BODY) return;
      try {
        const patch = sanitizeStatePatch(JSON.parse(body || "{}"));
        room.state = { ...room.state, ...patch };
        saveLocalState(room);
        broadcastState(room, null, "all");
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, state: room.state }));
      } catch (_) {
        res.writeHead(400);
        res.end("Bad JSON");
      }
    });
    return;
  }

  if (urlPath === "/api/media" && req.method === "POST") {
    let body = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_HTTP_BODY) { res.writeHead(413); res.end("Payload Too Large"); req.destroy(); return; }
      body += chunk;
    });
    req.on("end", () => {
      if (size > MAX_HTTP_BODY) return;
      try {
        const msg = JSON.parse(body || "{}");
        if (msg.action) {
          const frame = encodeWsText(JSON.stringify({
            type: "MEDIA_CONTROL",
            action: sanitizeText(msg.action, 20),
            value: clampNum(msg.value, -36000, 36000, 0)
          }));
          for (const sock of room.wsClients) {
            if (!sock.destroyed) sock.write(frame);
          }
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true }));
      } catch (_) {
        res.writeHead(400);
        res.end("Bad JSON");
      }
    });
    return;
  }

  if (urlPath === "/api/devices") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ room: room.id, devices: getDevicesList(room) }));
    return;
  }

  if (urlPath === "/api/tv/command" && req.method === "POST") {
    let body = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_HTTP_BODY) { res.writeHead(413); res.end("Payload Too Large"); req.destroy(); return; }
      body += chunk;
    });
    req.on("end", async () => {
      if (size > MAX_HTTP_BODY) return;
      try {
        const { ip: tvIp, protocol, key } = JSON.parse(body || "{}");
        if (!isPrivateLanHost(String(tvIp || ""))) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        const safeKey = sanitizeText(key, 24);
        if (protocol === "roku" && ["VolumeUp", "VolumeDown", "VolumeMute", "Play"].includes(safeKey)) {
          await fetch(`http://${tvIp}:8060/keypress/${safeKey}`, { method: "POST" });
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true }));
      } catch (_) {
        res.writeHead(400);
        res.end("TV Command Error");
      }
    });
    return;
  }

  if (urlPath === "/api/upnp/volume" && req.method === "POST") {
    let body = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_HTTP_BODY) { res.writeHead(413); res.end("Payload Too Large"); req.destroy(); return; }
      body += chunk;
    });
    req.on("end", async () => {
      if (size > MAX_HTTP_BODY) return;
      try {
        const { controlUrl, volume, mute } = JSON.parse(body || "{}");
        const u = new URL(String(controlUrl || ""));
        if (!isPrivateLanHost(u.hostname)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        const isMute = typeof mute === "boolean";
        const action = isMute ? "SetMute" : "SetVolume";
        const soapBody = isMute
          ? `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:SetMute xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1"><InstanceID>0</InstanceID><Channel>Master</Channel><DesiredMute>${mute ? 1 : 0}</DesiredMute></u:SetMute></s:Body></s:Envelope>`
          : `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:SetVolume xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1"><InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>${Math.round(clampNum(volume, 0, 100, 50))}</DesiredVolume></u:SetVolume></s:Body></s:Envelope>`;
        await fetch(u.toString(), {
          method: "POST",
          headers: {
            "Content-Type": 'text/xml; charset="utf-8"',
            SOAPACTION: `"urn:schemas-upnp-org:service:RenderingControl:1#${action}"`
          },
          body: soapBody
        });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true }));
      } catch (_) {
        res.writeHead(400);
        res.end("UPnP Error");
      }
    });
    return;
  }

  if (urlPath === "/api/upnp/control" && req.method === "POST") {
    let body = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_HTTP_BODY) { res.writeHead(413); res.end("Payload Too Large"); req.destroy(); return; }
      body += chunk;
    });
    req.on("end", async () => {
      if (size > MAX_HTTP_BODY) return;
      try {
        const { avTransportUrl, controlUrl, action } = JSON.parse(body || "{}");
        const u = new URL(String(avTransportUrl || controlUrl || ""));
        if (!isPrivateLanHost(u.hostname)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        if (!["Play", "Pause", "Stop"].includes(action)) {
          res.writeHead(400);
          res.end("Invalid Action");
          return;
        }
        const speedTag = action === "Play" ? "<Speed>1</Speed>" : "";
        const soapBody = `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><InstanceID>0</InstanceID>${speedTag}</u:${action}></s:Body></s:Envelope>`;
        await fetch(u.toString(), {
          method: "POST",
          headers: {
            "Content-Type": 'text/xml; charset="utf-8"',
            SOAPACTION: `"urn:schemas-upnp-org:service:AVTransport:1#${action}"`
          },
          body: soapBody
        });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true }));
      } catch (_) {
        res.writeHead(400);
        res.end("UPnP Control Error");
      }
    });
    return;
  }

  if (urlPath === "/api/code" && req.method === "GET") {
    const code = getOrCreatePairingCode(room.id);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ code, room: room.id }));
    return;
  }

  if (urlPath === "/api/code/join" && req.method === "POST") {
    let body = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_HTTP_BODY) { res.writeHead(413); res.end("Payload Too Large"); req.destroy(); return; }
      body += chunk;
    });
    req.on("end", () => {
      if (size > MAX_HTTP_BODY) return;
      try {
        const { code } = JSON.parse(body || "{}");
        const targetRoom = pairingCodes.get(String(code || "").trim());
        if (!targetRoom) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "Invalid code" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, room: targetRoom }));
      } catch (_) {
        res.writeHead(400);
        res.end("Bad JSON");
      }
    });
    return;
  }

  if (urlPath === "/api/discover") {
    discoverLanDevices(1400).then((lanDevices) => {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ room: room.id, lanDevices, webDevices: getDevicesList(room) }));
    });
    return;
  }

  if (urlPath === "/api/network") {
    const lanIp = getLanIp();
    const roomQuery = room.id !== "local" ? `?room=${encodeURIComponent(room.id)}` : "";
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      room: room.id,
      lanIp,
      lanUrl: `http://${lanIp}:${HTTP_PORT}/${roomQuery}`,
      wsUrl: `ws://${lanIp}:${HTTP_PORT}/${roomQuery}`,
      clients: room.wsClients.size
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
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "Pragma": "no-cache"
    });
    res.end(data);
  });
});

// 2. WebSocket Server (Isolated per Room)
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

  const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const room = getRoom(parsedUrl.searchParams.get("room"));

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

  socket.lastSeen = Date.now();
  room.wsClients.add(socket);
  broadcastState(room);

  let rxBuffer = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    socket.lastSeen = Date.now();
    if (rxBuffer.length + chunk.length > MAX_WS_PAYLOAD * 2) {
      socket.destroy();
      return;
    }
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
          const devId = sanitizeText(msg.payload.id || `dev-${room.wsClients.size}`, 24) || `dev-${room.wsClients.size}`;
          for (const [oldSock, info] of room.deviceRegistry.entries()) {
            if (oldSock !== socket && info.id === devId) room.deviceRegistry.delete(oldSock);
          }
          room.deviceRegistry.set(socket, {
            id: devId,
            name: sanitizeText(msg.payload.name || "Dispositivo", 24) || "Dispositivo",
            kind: sanitizeText(msg.payload.kind || "PC", 16) || "PC"
          });
          broadcastDevicesList(room);
        } else if (msg.type === "SET_PARAMS" && msg.payload) {
          const patch = sanitizeStatePatch(msg.payload);
          room.state = { ...room.state, ...patch };
          saveLocalState(room);
          broadcastState(room, socket, "all");
        } else if (msg.type === "MEDIA_CONTROL" && msg.action) {
          const frame = encodeWsText(JSON.stringify({
            type: "MEDIA_CONTROL",
            action: sanitizeText(msg.action, 20),
            value: clampNum(msg.value, -36000, 36000, 0)
          }));
          for (const sock of room.wsClients) {
            if (sock === socket || sock.destroyed) continue;
            sock.write(frame);
          }
        } else if (["WEBRTC_WATCH", "WEBRTC_OFFER", "WEBRTC_ANSWER", "WEBRTC_ICE"].includes(msg.type)) {
          const frame = encodeWsText(text);
          for (const sock of room.wsClients) {
            if (sock === socket || sock.destroyed) continue;
            if (msg.targetDeviceId && msg.targetDeviceId !== "all") {
              const info = room.deviceRegistry.get(sock);
              if (!info || info.id !== msg.targetDeviceId) continue;
            }
            sock.write(frame);
          }
        } else if ((msg.type === "CONNECT_REQUEST" || msg.type === "CONNECT_ACCEPT") && msg.targetDeviceId) {
          const frame = encodeWsText(JSON.stringify({
            type: msg.type,
            fromId: sanitizeText(msg.fromId, 24),
            fromName: sanitizeText(msg.fromName || "Dispositivo", 24),
            targetDeviceId: sanitizeText(msg.targetDeviceId, 24)
          }));
          for (const [sock, info] of room.deviceRegistry.entries()) {
            if (info.id === msg.targetDeviceId && !sock.destroyed) sock.write(frame);
          }
        }
      } catch (_) {}
    });
    rxBuffer = result.remaining;
    if (result.closed) {
      room.wsClients.delete(socket);
      room.deviceRegistry.delete(socket);
      socket.end();
    }
  });

  socket.on("close", () => {
    room.wsClients.delete(socket);
    room.deviceRegistry.delete(socket);
    broadcastState(room);
    broadcastDevicesList(room);
  });
  socket.on("error", () => {
    room.wsClients.delete(socket);
    room.deviceRegistry.delete(socket);
  });
}

httpServer.on("upgrade", handleWsUpgrade);
const wsServer = http.createServer();
wsServer.on("upgrade", handleWsUpgrade);

// Watchdog: close dead/powered-off TV or mobile connections after 45s of silence
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    let changed = false;
    for (const sock of room.wsClients) {
      if (now - (sock.lastSeen || 0) > 45_000) {
        try { sock.destroy(); } catch (_) {}
        room.wsClients.delete(sock);
        room.deviceRegistry.delete(sock);
        changed = true;
      }
    }
    if (changed) {
      broadcastState(room);
      broadcastDevicesList(room);
    }
  }
}, 20_000);

httpServer.listen(HTTP_PORT, "0.0.0.0", () => {
  const lanIp = getLanIp();
  console.log(`VoxControl HTTP UI: http://localhost:${HTTP_PORT}  (LAN: http://${lanIp}:${HTTP_PORT})`);
});

wsServer.listen(WS_PORT, "0.0.0.0", () => {
  console.log(`VoxControl WebSocket: ws://localhost:${WS_PORT}`);
});
