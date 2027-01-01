"""Echo live. One volatile session per loopback server. No transcript or image logs."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import Quartz
import json
import secrets
import subprocess
import sys
import threading
import time

import Foundation
import Vision
import objc
import numpy as np
import sherpa_onnx

ROOT = Path(__file__).resolve().parent
MODEL = ROOT.parent / "target/live/model"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"


class Speech:
    def __init__(self):
        self.engine = sherpa_onnx.OnlineRecognizer.from_transducer(
            tokens=str(MODEL / "tokens.txt"),
            encoder=str(MODEL / "encoder-epoch-99-avg-1.int8.onnx"),
            decoder=str(MODEL / "decoder-epoch-99-avg-1.onnx"),
            joiner=str(MODEL / "joiner-epoch-99-avg-1.int8.onnx"),
            num_threads=2, enable_endpoint_detection=True,
            rule2_min_trailing_silence=0.55, rule3_min_utterance_length=7,
        )
        self.stream = None

    def accept(self, pcm, finish=False):
        if self.stream is None:
            self.stream = self.engine.create_stream()
        data = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
        if data.size:
            self.stream.accept_waveform(16000, data)
        if finish:
            self.stream.accept_waveform(16000, np.zeros(8000, dtype=np.float32))
            self.stream.input_finished()
        while self.engine.is_ready(self.stream):
            self.engine.decode_stream(self.stream)
        text = self.engine.get_result(self.stream).strip()
        final = finish or self.engine.is_endpoint(self.stream)
        if finish:
            self.stream = None
        elif final:
            self.engine.reset(self.stream)
        return {"text": text, "final": final}


def recognize(png):
    if png[:8] != b'\x89PNG\r\n\x1a\n' or not all(
        0 < int.from_bytes(png[i:i+4], "big") <= 1800 for i in (16, 20)
    ):
        raise ValueError("invalid crop")
    with objc.autorelease_pool():
        req = Vision.VNRecognizeTextRequest.alloc().init()
        req.setRecognitionLanguages_(["zh-Hans", "en-US"])
        req.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
        req.setUsesLanguageCorrection_(False)
        data = Foundation.NSData.dataWithBytes_length_(png, len(png))
        src = Quartz.CGImageSourceCreateWithData(data, None)
        image = Quartz.CGImageSourceCreateImageAtIndex(src, 0, None)
        handler = Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(image, Foundation.NSDictionary.dictionary())
        ok, err = handler.performRequests_error_([req], None)
        if not ok:
            raise ValueError("OCR unavailable")
        rows = []
        for item in req.results() or []:
            candidates = item.topCandidates_(1)
            if candidates:
                box = item.boundingBox()
                rows.append((box.origin.y + box.size.height/2, box.size.height,
                             box.origin.x, str(candidates[0].string())[:180]))
        # Merge separately recognized nicknames and messages on the same baseline.
        groups = []
        for y, h, x, text in sorted(rows, reverse=True):
            if not groups or abs(y - groups[-1][0]) > h * 0.48:
                groups.append((y, []))
            groups[-1][1].append((x, text))
        return [" ".join(t for x, t in sorted(parts)) for _, parts in groups][-50:]


class LiveServer(ThreadingHTTPServer):
    def __init__(self):
        super().__init__(("127.0.0.1", 0), Handler)
        self.origin = "http://127.0.0.1:" + str(self.server_port)
        self.token = secrets.token_urlsafe(32)
        self.speech = Speech()
        self.lock = threading.Lock()
        self.vision = threading.Lock()
        self.session = None
        self.seen = time.monotonic()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(6)

    def send(self, code, content, mime="application/json"):
        if not isinstance(content, bytes):
            content = json.dumps(content, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        if self.path == "/favicon.ico":
            return self.send(204, b"")
        files = {"/": ("index.html", "text/html; charset=utf-8"),
                 "/style.css": ("style.css", "text/css"),
                 **{"/"+name: (name, "text/javascript") for name in ("app.js","rules.js","pcm.js")}}
        if self.path not in files or self.headers.get("Host") != self.server.origin[7:]:
            return self.send(404, {})
        name, mime = files[self.path]
        self.send(200, (ROOT / name).read_bytes(), mime)

    def do_POST(self):
        srv = self.server
        if (self.headers.get("Host") != srv.origin[7:] or
                self.headers.get("Origin") != srv.origin or
                not secrets.compare_digest(self.headers.get("X-Echo", "").encode(), srv.token.encode())):
            return self.send(403, {})
        srv.seen = time.monotonic()
        if self.path == "/ping":
            return self.send(200, {})
        if self.path == "/start":
            with srv.lock:
                srv.session = secrets.token_hex(12)
                srv.speech.stream = None
                return self.send(200, {"session": srv.session})
        sid = self.headers.get("X-Session")
        if not sid or sid != srv.session:
            return self.send(409, {})
        try:
            size = int(self.headers.get("Content-Length", 0))
            limit = 6500000 if self.path == "/ocr" else 64000
            if not 0 <= size <= limit:
                return self.send(413, {})
            data = self.rfile.read(size)
            if self.path == "/ocr":
                with srv.vision:
                    result = {"lines": recognize(data)}
            elif self.path in ("/pcm", "/end"):
                with srv.lock:
                    if sid != srv.session:
                        return self.send(409, {})
                    result = srv.speech.accept(data, self.path == "/end")
                    if self.path == "/end":
                        srv.session = None
            else:
                return self.send(404, {})
        except Exception:
            return self.send(422, {})
        self.send(200, result)


if __name__ == "__main__":
    with LiveServer() as server:
        url = server.origin + "/#" + server.token
        if "--test" in sys.argv:
            print(url, flush=True)
        else:
            print("Echo 直播副驾已启动。请保留此窗口，关闭副驾后服务自动退出。", flush=True)
            subprocess.Popen([CHROME, "--app="+url, "--window-size=920,850"],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        server.timeout = 2
        while time.monotonic() - server.seen < 120:
            server.handle_request()
