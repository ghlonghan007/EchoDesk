"""Run after cargo build --release with Echo closed. Only uses temporary data."""
import http.client
import json
import os
import pathlib
import socket
import subprocess
import tempfile
import time

exe = pathlib.Path(__file__).resolve().parents[1] / "target/release/echo-desktop"
address = ("127.0.0.1", 17875 if os.getenv("ECHO_ISOLATED") else 17873)
origin = "http://%s:%d" % address


def request(path, data=None, expected=200, **extra):
    conn = http.client.HTTPConnection(*address, timeout=3)
    headers = {"Content-Type": "application/json", "X-Echo-Local": "1"}
    if path == "/api":
        headers["Origin"] = origin
    headers.update(extra)
    try:
        conn.request("POST" if data else "GET", path, json.dumps(data) if data else None, headers)
        res = conn.getresponse()
        body = res.read()
        assert res.status == expected, (path, res.status, body[:100])
        if expected == 200:
            return json.loads(body) if "json" in res.getheader("Content-Type") else body
    finally:
        conn.close()


def run(directory, restart=False):
    with socket.socket() as s:
        if not s.connect_ex(address):
            raise SystemExit("Close Echo and its local service before running this test.")
    env = dict(os.environ, ECHO_DATA_DIR=directory)
    with subprocess.Popen([exe, "--serve"], env=env) as proc:
        try:
            for _ in range(60):
                if proc.poll() is not None:
                    raise RuntimeError("Service failed to start")
                try:
                    assert request("/health")["service"] == "echo-local"
                    break
                except ConnectionRefusedError:
                    time.sleep(.1)
            else:
                raise TimeoutError()
            snap = {"cmd": "snapshot"}
            client = "/desktop/api"
            if restart:
                assert request("/api", snap)["board"]["tasks"][0]["s"] == 4
                return
            for path in ("/", "/admin.js", "/client.js", "/admin.css", "/workspace.css", "/sales", "/sales.js", "/sales.css"):
                assert request(path)
            request("/api", snap, 403, Origin="https://example.org")
            request(client, snap, 403, Origin=origin)
            request("/api", {"cmd": "change", "request": {"action": "reset"}}, 403)
            assert not request("/api", snap)["connected"]
            state = request(client, snap)["board"]
            assert request("/api", snap)["connected"]
            t = state["tasks"][0]
            request("/api", {"cmd": "focus", "id": t["id"]})
            monitor = request(client, {"cmd": "monitor_snapshot"})
            assert monitor["board"]["tasks"][0]["id"] == t["id"]
            assert monitor["samples"]
            request("/api", {"cmd": "monitor_snapshot"}, 409)
            assert request(client, dict(snap, revision=state["revision"]))["focus"] == t["id"]
            review = {"cmd": "change", "request": {"action": "review", "id": t["id"],
                      "attempt": t["attempt"], "approve": True}}
            request(client, review, 409)
            assert request("/api", review)["tasks"][0]["approved"]
            request("/api", review, 409)
            time.sleep(2.4)
            assert request(client, snap)["board"]["tasks"][0]["s"] == 4
        finally:
            if proc.poll() is None:
                try:
                    subprocess.run([exe, "--stop"], env=env, check=True, timeout=4)
                    proc.wait(timeout=3)
                finally:
                    if proc.poll() is None:
                        proc.terminate()


with tempfile.TemporaryDirectory() as tmp:
    run(tmp)
    run(tmp, restart=True)
print("Web, desktop synchronization, approval, persistence and restart passed")
