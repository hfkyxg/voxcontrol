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
  const postRes = await (await fetch(`${HTTP_BASE}/api/state`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voiceGain: 1.5 })
  })).json();
  assert.equal(postRes.ok, true);
  assert.equal(postRes.state.voiceGain, 1.5);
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

  // Register devices (Celular & Smart TV)
  clientA.sendJson({ type: "REGISTER_DEVICE", payload: { id: "phone-1", name: "Celular", kind: "Celular" } });
  let listA = await clientA.nextMessage();
  while (listA.type !== "DEVICES_LIST") listA = await clientA.nextMessage();
  assert.equal(listA.type, "DEVICES_LIST");

  clientB.sendJson({ type: "REGISTER_DEVICE", payload: { id: "tv-1", name: "Smart TV", kind: "TV" } });
  let listB = await clientB.nextMessage();
  if (listB.type === "STATE_SYNC") listB = await clientB.nextMessage();
  assert.equal(listB.type, "DEVICES_LIST");

  const t0 = performance.now();
  const nextBPromise = clientB.nextMessage(1000);
  clientA.sendJson({
    type: "SET_PARAMS",
    targetDeviceId: "tv-1",
    payload: { voiceGain: 1.65, sfxGain: 0.15, musicGain: 0.25, nightMode: false, bypass: false }
  });

  let syncB = await nextBPromise;
  while (syncB.type !== "STATE_SYNC") syncB = await clientB.nextMessage(1000);
  const rttMs = Math.round((performance.now() - t0) * 10) / 10;

  assert.equal(syncB.type, "STATE_SYNC");
  assert.equal(syncB.payload.voiceGain, 1.65);
  assert.equal(syncB.payload.sfxGain, 0.15);
  assert.equal(syncB.payload.musicGain, 0.25);

  // Restore default state
  clientA.sendJson({
    type: "SET_PARAMS",
    targetDeviceId: "all",
    payload: { voiceGain: 1.0, sfxGain: 1.0, musicGain: 1.0, nightMode: false, bypass: false }
  });

  clientA.close();
  clientB.close();
  console.log(`WS_SYNC_OK: 2-client broadcast verified in ${rttMs} ms`);
}

await checkHttp();
await checkWsSync();
console.log("ALL_E2E_CHECKS_PASSED");
