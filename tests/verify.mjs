import assert from "node:assert/strict";
import net from "node:net";
import crypto from "node:crypto";

const HTTP_BASE = "http://127.0.0.1:8080";
const WS_HOST = "127.0.0.1";
const WS_PORT = 8080;

async function checkHttp() {
  const routes = ["/", "/app.js", "/dsp-processor.js", "/style.css", "/manifest.json", "/api/health", "/api/network", "/api/devices"];
  for (const route of routes) {
    const res = await fetch(`${HTTP_BASE}${route}`);
    assert.equal(res.status, 200, `Expected 200 for ${route}, got ${res.status}`);
  }
  const health = await (await fetch(`${HTTP_BASE}/api/health`)).json();
  assert.equal(health.status, "ok");
  const netInfo = await (await fetch(`${HTTP_BASE}/api/network`)).json();
  assert.ok(netInfo.lanUrl && netInfo.lanUrl.startsWith("http://"), "Invalid lanUrl");
  const devs = await (await fetch(`${HTTP_BASE}/api/devices`)).json();
  assert.ok(Array.isArray(devs.devices), "Invalid /api/devices");
  const disc = await (await fetch(`${HTTP_BASE}/api/discover`)).json();
  assert.ok(Array.isArray(disc.lanDevices) && Array.isArray(disc.webDevices), "Invalid /api/discover");
  const res0 = await fetch(`${HTTP_BASE}/`);
  assert.equal(res0.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res0.headers.get("x-frame-options"), "DENY");
  assert.ok(res0.headers.get("content-security-policy"), "Missing CSP header");
  assert.ok((res0.headers.get("cache-control") || "").includes("no-store"), "Missing no-store Cache-Control");

  const clampRes = await (await fetch(`${HTTP_BASE}/api/state?room=sec_test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voiceGain: 999, __proto__: { polluted: true } })
  })).json();
  assert.equal(clampRes.state.voiceGain, 2.5, "voiceGain must be clamped to 2.5");

  const postRes = await (await fetch(`${HTTP_BASE}/api/state`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voiceGain: 1.5 })
  })).json();
  assert.equal(postRes.ok, true);
  assert.equal(postRes.state.voiceGain, 1.5);
  const codeRes = await (await fetch(`${HTTP_BASE}/api/code?room=tv_sala`)).json();
  assert.match(String(codeRes.code), /^\d{4}$/, "Expected 4-digit pairing code");
  const joinRes = await (await fetch(`${HTTP_BASE}/api/code/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: codeRes.code })
  })).json();
  assert.equal(joinRes.room, "tv_sala");

  const mediaRes = await (await fetch(`${HTTP_BASE}/api/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "play" })
  })).json();
  assert.equal(mediaRes.ok, true);

  const upnpRes = await fetch(`${HTTP_BASE}/api/upnp/control`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ controlUrl: "http://8.8.8.8/ctl", action: "Play" })
  });
  assert.equal(upnpRes.status, 403, "Expected 403 for public IP SSRF check");

  console.log("HTTP_OK:", routes.join(", "));
}

function connectWsClient() {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString("base64");
    const socket = net.createConnection({ host: WS_HOST, port: WS_PORT }, () => {
      socket.write(
        [
          "GET / HTTP/1.1",
          `Host: ${WS_HOST}:${WS_PORT}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${key}`,
          "Sec-WebSocket-Version: 13",
          "",
          ""
        ].join("\r\n")
      );
    });

    let upgraded = false;
    let buf = Buffer.alloc(0);
    const queue = [];
    const listeners = [];

    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf("\r\n\r\n");
        if (idx === -1) return;
        upgraded = true;
        buf = buf.subarray(idx + 4);
        resolve({
          socket,
          sendJson(obj) {
            const payload = Buffer.from(JSON.stringify(obj), "utf8");
            const mask = crypto.randomBytes(4);
            const len = payload.length;
            let header;
            if (len < 126) {
              header = Buffer.from([0x81, 0x80 | len]);
            } else {
              header = Buffer.alloc(4);
              header[0] = 0x81;
              header[1] = 0x80 | 126;
              header.writeUInt16BE(len, 2);
            }
            const masked = Buffer.alloc(len);
            for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i % 4];
            socket.write(Buffer.concat([header, mask, masked]));
          },
          nextMessage(timeoutMs = 1500) {
            if (queue.length > 0) return Promise.resolve(queue.shift());
            return new Promise((res, rej) => {
              const t = setTimeout(() => rej(new Error("WS message timeout")), timeoutMs);
              listeners.push((msg) => {
                clearTimeout(t);
                res(msg);
              });
            });
          },
          close() {
            socket.destroy();
          }
        });
      }

      while (buf.length >= 2) {
        const lenByte = buf[1] & 0x7f;
        let offset = 2;
        let len = lenByte;
        if (lenByte === 126) {
          if (buf.length < 4) break;
          len = buf.readUInt16BE(2);
          offset = 4;
        }
        if (buf.length < offset + len) break;
        const text = buf.subarray(offset, offset + len).toString("utf8");
        buf = buf.subarray(offset + len);
        const parsed = JSON.parse(text);
        const fn = listeners.shift();
        if (fn) fn(parsed);
        else queue.push(parsed);
      }
    });

    socket.on("error", reject);
  });
}

async function checkWsSync() {
  const clientA = await connectWsClient();
  const clientB = await connectWsClient();

  const initA = await clientA.nextMessage();
  const initB = await clientB.nextMessage();
  assert.equal(initA.type, "STATE_SYNC");
  assert.equal(initB.type, "STATE_SYNC");

  // 1. Heartbeat PING -> PONG
  clientA.sendJson({ type: "PING" });
  let pong = await clientA.nextMessage();
  while (pong.type !== "PONG") pong = await clientA.nextMessage();
  assert.equal(pong.type, "PONG");

  // 2. Register devices (Celular & Smart TV)
  clientA.sendJson({ type: "REGISTER_DEVICE", payload: { id: "phone-1", name: "Celular", kind: "Celular" } });
  let listA = await clientA.nextMessage();
  while (listA.type !== "DEVICES_LIST") listA = await clientA.nextMessage();
  assert.equal(listA.type, "DEVICES_LIST");

  clientB.sendJson({ type: "REGISTER_DEVICE", payload: { id: "tv-1", name: "Smart TV", kind: "TV" } });
  let listB = await clientB.nextMessage();
  while (listB.type !== "DEVICES_LIST") listB = await clientB.nextMessage();
  assert.equal(listB.type, "DEVICES_LIST");

  // 3. Connection Request -> Accept
  clientA.sendJson({ type: "CONNECT_REQUEST", fromId: "phone-1", fromName: "Celular", targetDeviceId: "tv-1" });
  let reqB = await clientB.nextMessage();
  while (reqB.type !== "CONNECT_REQUEST") reqB = await clientB.nextMessage();
  assert.equal(reqB.fromId, "phone-1");

  // 4. Targeted SET_PARAMS -> STATE_SYNC
  const t0 = performance.now();
  const nextBPromise = clientB.nextMessage(1000);
  clientA.sendJson({
    type: "SET_PARAMS",
    targetDeviceId: "tv-1",
    payload: { voiceGain: 1.65, sfxGain: 0.15, musicGain: 0.25, audioOutputMode: "phone", brightness: 1.2, playbackRate: 1.25, isPaused: true, nightMode: false, bypass: false }
  });

  let syncB = await nextBPromise;
  while (syncB.type !== "STATE_SYNC") syncB = await clientB.nextMessage(1000);
  const rttMs = Math.round((performance.now() - t0) * 10) / 10;

  assert.equal(syncB.type, "STATE_SYNC");
  assert.equal(syncB.payload.voiceGain, 1.65);
  assert.equal(syncB.payload.audioOutputMode, "phone");
  assert.equal(syncB.payload.brightness, 1.2);
  assert.equal(syncB.payload.playbackRate, 1.25);
  assert.equal(syncB.payload.isPaused, true);

  // 5. MEDIA_CONTROL & WEBRTC_WATCH relay
  clientA.sendJson({ type: "MEDIA_CONTROL", action: "togglePlay", targetDeviceId: "tv-1" });
  let mcB = await clientB.nextMessage();
  while (mcB.type !== "MEDIA_CONTROL") mcB = await clientB.nextMessage();
  assert.equal(mcB.action, "togglePlay");

  clientA.sendJson({ type: "WEBRTC_WATCH", fromId: "phone-1", targetDeviceId: "tv-1" });
  let rtcB = await clientB.nextMessage();
  while (rtcB.type !== "WEBRTC_WATCH") rtcB = await clientB.nextMessage();
  assert.equal(rtcB.fromId, "phone-1");

  // Restore default state
  clientA.sendJson({
    type: "SET_PARAMS",
    targetDeviceId: "all",
    payload: { voiceGain: 1.0, sfxGain: 1.0, musicGain: 1.0, audioOutputMode: "both", brightness: 1.0, playbackRate: 1.0, isPaused: false, nightMode: false, bypass: false }
  });

  clientA.close();
  clientB.close();
  console.log(`WS_SYNC_OK: 2-client broadcast verified in ${rttMs} ms`);
}

await checkHttp();
await checkWsSync();
console.log("ALL_E2E_CHECKS_PASSED");
