"""
"""
from __future__ import annotations

from contextlib import contextmanager
import json
import os
import pathlib
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.dirname(HERE)
sys.path.insert(0, ENGINE)
sys.path.insert(0, os.path.join(ENGINE, "container"))
from embodied_engine_bridge import Sessions, build_hash  # noqa: E402
from embodied_engine_node import COMMAND_PATH, HEARTBEAT_BACKOFF_MAX_S, HEARTBEAT_PATH, HEARTBEAT_S, next_heartbeat_delay, start_node_rail  # noqa: E402
from embodied_worker import hello  # noqa: E402

FIXTURE = os.path.join(HERE, "fixtures", "recon-mini.xml")
SECRET = "t3st-secret"
TOKEN = "oshal_pat_t3st-device-credential"
KEY = "k3y-" + "c" * 40
SETPOINT = {"x": 0.6, "y": 0.6, "z": 2.075, "yaw": 0.0}


class FakeController:
    """A loopback api: records every heartbeat that carries the secret and answers the highest event seq as the ack."""

    def __init__(self) -> None:
        self.beats: list[dict] = []
        self.ack = 0
        self.lock = threading.Lock()
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):  # noqa: D102
                return

            def do_POST(self):  # noqa: N802
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n) or b"{}")
                if self.path != HEARTBEAT_PATH or self.headers.get("Authorization") != f"Bearer {TOKEN}" or self.headers.get("X-Service-Secret"):
                    code, reply = 401, {"error": "This route requires a device-bound node credential"}
                else:
                    with outer.lock:
                        outer.beats.append(body)
                        for e in body.get("events", []):
                            outer.ack = max(outer.ack, int(e["seq"]))
                        code, reply = 200, {"ok": True, "nodeId": body.get("nodeId"), "ack": outer.ack, "commandKey": KEY}
                data = json.dumps(reply).encode("utf-8")
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


@contextmanager
def _rail_context():
    controller = FakeController()
    sessions = Sessions()
    env = {"EMBODIED_NODE_ID": "plant-test", "EMBODIED_NODE_HOST": "127.0.0.1",
           "EMBODIED_NODE_PORT": "0", "OSHAL_API_URL": controller.url, "EMBODIED_NODE_TOKEN": TOKEN}
    node = start_node_rail(sessions, lambda: hello(build_hash()), env)
    assert node is not None
    # the suite drives heartbeats itself: stop the loop and wait for it so no beat races the assertions
    node.stop.set()
    for t in node.threads:
        if t.name == "embodied-node-heartbeat":
            t.join(10)
    try:
        assert node.send_heartbeat(), "the first heartbeat brings the command key"
        yield node, controller, sessions
    finally:
        node.shutdown()
        controller.close()


def post(url: str, body: dict, key: str | None = KEY, secret: str | None = None):
    headers = {"Content-Type": "application/json"}
    if key is not None:
        headers["X-Node-Command-Key"] = key
    if secret is not None:
        headers["X-Service-Secret"] = secret
    req = urllib.request.Request(url + COMMAND_PATH, data=json.dumps(body).encode("utf-8"), method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.status, json.loads(res.read())
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read() or b"{}")


def test_the_rail_needs_no_machine_secret():
    controller = FakeController()
    try:
        env = {"EMBODIED_NODE_PORT": "0", "EMBODIED_NODE_HOST": "127.0.0.1", "OSHAL_API_URL": controller.url, "EMBODIED_NODE_TOKEN": TOKEN}
        node = start_node_rail(Sessions(), lambda: {}, env)
        assert node is not None, "the device credential alone starts the rail"
        node.shutdown()
    finally:
        controller.close()


def test_the_rail_is_off_without_a_device_credential(tmp_path: pathlib.Path | None = None):
    env = {"EMBODIED_NODE_PORT": "0", "EMBODIED_NODE_HOST": "127.0.0.1"}
    assert start_node_rail(Sessions(), lambda: {}, env) is None
    with tempfile.TemporaryDirectory() as td:
        work_dir = tmp_path if tmp_path is not None else pathlib.Path(td)
        missing = work_dir / "absent-credential"
        assert start_node_rail(Sessions(), lambda: {}, {**env, "EMBODIED_NODE_TOKEN_FILE": str(missing)}) is None


def test_the_credential_can_come_from_a_file(tmp_path: pathlib.Path | None = None):
    from embodied_engine_node import read_device_credential
    with tempfile.TemporaryDirectory() as td:
        work_dir = tmp_path if tmp_path is not None else pathlib.Path(td)
        f = work_dir / "credential"
        f.write_text(TOKEN + "\n", encoding="utf-8")
        assert read_device_credential({"EMBODIED_NODE_TOKEN_FILE": str(f)}, "EMBODIED_NODE_TOKEN") == TOKEN
        assert read_device_credential({"EMBODIED_NODE_TOKEN": "direct", "EMBODIED_NODE_TOKEN_FILE": str(f)}, "EMBODIED_NODE_TOKEN") == "direct"
        try:
            start_node_rail(Sessions(), lambda: {}, {"SWARM_SERVICE_SECRET": "x", "EMBODIED_NODE_ID": "../bad", "EMBODIED_NODE_PORT": "0", "EMBODIED_NODE_HOST": "127.0.0.1"})
        except ValueError:
            pass
        else:
            raise AssertionError("expected ValueError for invalid node id")


def test_commands_need_the_command_key():
    with _rail_context() as (node, _, _):
        assert post(node.endpoint_url, {"id": 1, "command": "status", "args": {}}, key=None)[0] == 401
        assert post(node.endpoint_url, {"id": 1, "command": "status", "args": {}}, key="wrong")[0] == 401
        assert post(node.endpoint_url, {"id": 1, "command": "status", "args": {}}, key=None, secret=SECRET)[0] == 401, "the machine secret is not a command key"
        code, reply = post(node.endpoint_url, {"id": 1, "command": "status", "args": {}})
        assert code == 200 and reply["ok"] and reply["id"] == 1
        assert reply["result"]["engine"] == "mujoco" and reply["result"]["protocol"] == 1 and reply["result"]["buildHash"] == build_hash()


def test_envelopes_fly_the_plant_and_the_heartbeat_reports_it():
    with _rail_context() as (node, _, sessions):
        with open(FIXTURE, encoding="utf-8") as fh:
            mjcf = fh.read()
        _, loaded = post(node.endpoint_url, {"id": 2, "command": "load", "args": {"session": "w1", "mjcf": mjcf, "seed": 3, "controller": {"kind": "pid"}}})
        assert loaded["ok"] and abs(loaded["result"]["restZ"] - 0.03) < 1e-6 and loaded["result"]["controller"] == {"kind": "pid"}
        stepped = None
        for i in range(6):  # the climb is a takeoff (the floor is no strike there), then a hover -- as the sim phases it
            _, stepped = post(node.endpoint_url, {"id": 3, "command": "step", "args": {"session": "w1", "setpoint": SETPOINT, "phase": "takeoff" if i < 3 else "hover", "dt": 1.0}})
        assert stepped["ok"] and abs(stepped["result"]["z"] - 2.075) < 0.05 and stepped["result"]["settled"]
        _, sensed = post(node.endpoint_url, {"id": 4, "command": "sense", "args": {"session": "w1", "spec": {"ring": {"azimuthCount": 450, "elevationsDeg": [0], "maxRange": 12}}}})
        assert sensed["ok"] and len(sensed["result"]["ring"]["t"]) == 450
        _, cloned = post(node.endpoint_url, {"id": 5, "command": "clone", "args": {"session": "w2", "from": "w1"}})
        assert cloned["ok"] and len(sessions.plants) == 2
        _, missing = post(node.endpoint_url, {"id": 6, "command": "step", "args": {"session": "nope", "setpoint": SETPOINT, "phase": "hover", "dt": 0.05}})
        assert missing["ok"] is False and missing["id"] == 6 and "load it first" in missing["reason"]
        _, malformed = post(node.endpoint_url, {"id": 7, "command": 42})
        assert malformed["ok"] is False and "envelope" in malformed["reason"]
        body = node.heartbeat_body()
        assert body["nodeId"] == "plant-test" and body["kind"] == "plant" and body["endpointUrl"] == node.endpoint_url
        assert body["engine"] == "mujoco" and body["protocol"] == 1 and body["buildHash"] == build_hash() and body["sessions"] == 2
        assert body["telemetry"]["session"] == "w1" and body["telemetry"]["phase"] == "hover" and abs(body["telemetry"]["z"] - 2.075) < 0.05
        assert [e["kind"] for e in body["events"]] == ["load", "clone"]
        _, dropped = post(node.endpoint_url, {"id": 8, "command": "drop", "args": {"session": "w2"}})
        assert dropped["ok"] and len(sessions.plants) == 1


def test_heartbeats_reach_the_controller_and_the_ack_trims_the_events():
    with _rail_context() as (node, controller, _):
        before = len(controller.beats)
        assert node.send_heartbeat() and node.heartbeats_acked >= 1
        assert len(controller.beats) == before + 1
        assert controller.beats[-1]["nodeId"] == "plant-test" and controller.beats[-1]["endpointUrl"] == node.endpoint_url
        node.event("load", "w1")
        node.event("drop", "w1")
        assert node.send_heartbeat()
        assert [e["seq"] for e in controller.beats[-1]["events"]] == [1, 2] and node.ack == 2
        assert node.send_heartbeat() and controller.beats[-1]["events"] == []
        with urllib.request.urlopen(node.endpoint_url + "/health", timeout=5) as res:
            health = json.loads(res.read())
        assert health["ok"] and health["nodeId"] == "plant-test" and health["credential"] is True and "oshal_pat" not in json.dumps(health)
        assert health["heartbeats"]["acked"] >= 3 and health["heartbeats"]["lastStatus"] == 200 and health["heartbeats"]["rejected"] == 0


def test_a_refused_node_backs_off_and_an_acknowledged_one_keeps_pace():
    delay = HEARTBEAT_S
    seen = []
    for _ in range(8):
        delay = next_heartbeat_delay(delay, False)
        seen.append(delay)
    assert seen == [4.0, 8.0, 16.0, 32.0, 60.0, 60.0, 60.0, 60.0] and seen[-1] == HEARTBEAT_BACKOFF_MAX_S
    assert next_heartbeat_delay(60.0, True) == HEARTBEAT_S


if __name__ == "__main__":
    import traceback

    names = sorted(name for name, val in list(globals().items()) if name.startswith("test_") and callable(val))
    if not names:
        print("FAIL: no test_* function was discovered in this module", file=sys.stderr)
        raise SystemExit(2)
    failures = 0
    for name in names:
        try:
            globals()[name]()
        except BaseException:
            failures += 1
            print(f"FAIL {name}")
            traceback.print_exc()
        else:
            print(f"PASS {name}")
    print(f"{len(names) - failures} passed, {failures} failed")
    raise SystemExit(1 if failures else 0)
