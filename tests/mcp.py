"""Exercise the stdio adapter. --live-demo only drives the reviewed local sales example."""
import json
import select
import subprocess
import sys
import time

server = subprocess.Popen(["target/release/echo-desktop", "--mcp"],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)


def rpc(method, params=None, notification=False):
    msg = dict(jsonrpc="2.0", method=method, params=params or {})
    if not notification:
        msg["id"] = 1
    print(json.dumps(msg), file=server.stdin, flush=True)
    if notification:
        return
    assert select.select([server.stdout], [], [], 5)[0], "MCP timeout"
    res = json.loads(server.stdout.readline())
    assert res["id"] == 1 and res["jsonrpc"] == "2.0"
    return res["result"]


def call(tool, args=None, denied=False):
    res = rpc("tools/call", dict(name="echo_" + tool, arguments=args or {}))
    assert res["isError"] == denied, res
    if not denied:
        return json.loads(res["content"][0]["text"])


def wait(phase):
    end = time.monotonic() + 10
    while time.monotonic() < end:
        res = call("status")
        if not res["queued"] and res["state"]["phase"] == phase:
            print(res["state"])
            return
        time.sleep(0.1)
    raise RuntimeError(res["state"])


try:
    version = "2025-11-25"
    assert rpc("initialize", dict(protocolVersion=version, capabilities={},
                                  clientInfo=dict(name="test", version="1")))["protocolVersion"] == version
    rpc("notifications/initialized", notification=True)
    tools = {tool["name"]: tool["inputSchema"] for tool in rpc("tools/list")["tools"]}
    assert len(tools) == 9 and tools["echo_fill"]["required"] == ["id", "value"]
    assert tools["echo_click"]["required"] == ["id"]
    if "--live-demo" in sys.argv:
        program = call("program")
        assert program["demo"] and program["name"].startswith("销售明细 ")
        assert program["inputs"] in ([], ["input1"])
        value = "{{input1}}" if program["inputs"] else "[local]"
        assert program["steps"] == ["fill #region | " + value, "click #search", "click #export"]
        args = {"inputs": {"input1": "杭州"}} if program["inputs"] else {}
        call("run", {"inputs": {"other": "x"}}, denied=True)
        for control in ("stop", "pause"):
            assert call("run", args)["accepted"]
            wait("running")
            call(control)
            if control == "stop":
                wait("stopped")
            else:
                wait("paused")
                call("resume")
                wait("completed")
    if "--disconnected" in sys.argv:
        for name in ("status", "controls", "click", "fill"):
            call(name, denied=True)
    print("MCP OK")
finally:
    server.stdin.close()
    server.wait(timeout=5)
