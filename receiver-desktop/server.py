import asyncio
import json
import os
import socket
from aiohttp import web
import qrcode
import sounddevice as sd
import websockets

from dsp_engine import VoxDspEngine

WEB_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "web-pwa"))
HTTP_PORT = 8080
WS_PORT = 8765

dsp = VoxDspEngine(sample_rate=48000)
clients = set()


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def state_sync_message() -> str:
    return json.dumps({
        "type": "STATE_SYNC",
        "device": "VoxControl Receiver (Desktop)",
        "channels": 2,
        "sampleRate": 48000,
        "payload": {
            "voiceGain": dsp.voice_gain,
            "musicGain": dsp.music_gain,
            "clarityDb": dsp.clarity_db,
            "compressorRatio": dsp.compressor_ratio,
            "bypass": dsp.bypass,
        },
    })


async def ws_handler(websocket):
    clients.add(websocket)
    await websocket.send(state_sync_message())
    try:
        async for raw in websocket:
            msg = json.loads(raw)
            if msg.get("type") == "SET_PARAMS" and "payload" in msg:
                dsp.update_params(msg["payload"])
                sync = state_sync_message()
                await asyncio.gather(
                    *(c.send(sync) for c in clients if c != websocket),
                    return_exceptions=True,
                )
    finally:
        clients.discard(websocket)


async def start_http():
    app = web.Application()
    app.router.add_get("/", lambda _r: web.FileResponse(os.path.join(WEB_DIR, "index.html")))
    app.router.add_static("/", WEB_DIR)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "0.0.0.0", HTTP_PORT)
    await site.start()


async def main():
    lan_ip = get_lan_ip()
    url = f"http://{lan_ip}:{HTTP_PORT}"
    print(f"VoxControl Desktop Receiver: {url}")
    qr = qrcode.QRCode(border=1)
    qr.add_data(url)
    qr.print_ascii(invert=True)

    await start_http()
    async with websockets.serve(ws_handler, "0.0.0.0", WS_PORT):
        with sd.Stream(
            samplerate=48000,
            blocksize=256,
            channels=2,
            dtype="float32",
            callback=lambda indata, outdata, _frames, _time, _status: outdata.__setitem__(
                slice(None), dsp.process_block(indata)
            ),
        ):
            await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
