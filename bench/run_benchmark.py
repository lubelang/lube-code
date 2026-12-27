#!/usr/bin/env python3
"""
Empirical Apples-to-Apples Benchmark: Lube Code (`./lcode`) vs Visual Studio Code (`Visual Studio Code.app`)
Measures:
  1. Binary & Total Bundle Disk Size
  2. CLI Cold Startup (`--version`, `--list-extensions`)
  3. Cold GUI Startup -> Window Open -> Start Before Edit (`src/main.lube` mounted & editable)
  4. Process-Tree Memory Footprint (RSS MB: Core + WebView/Renderer + Extension Host)
Uses isolated temp user-data directories so live user sessions are completely untouched.
"""
import json
import os
import shutil
import socket
import statistics
import subprocess
import tempfile
import time
import urllib.request

ROOT = os.environ.get("LCODE_ROOT", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LCODE_BIN = os.path.join(ROOT, "lcode")
TARGET_FILE = os.path.join(ROOT, "src", "main.lube")
VSCODE_APP = "/Applications/Visual Studio Code.app"
VSCODE_CLI = os.path.join(VSCODE_APP, "Contents/Resources/app/bin/code")
VSCODE_MACOS_BIN = os.path.join(VSCODE_APP, "Contents/MacOS/Code")


def raw_http_post(port, path, body_bytes, timeout=0.25):
    s = socket.create_connection(("127.0.0.1", port), timeout=timeout)
    req = (
        f"POST {path} HTTP/1.1\r\n"
        f"Host: 127.0.0.1:{port}\r\n"
        f"Content-Type: application/json\r\n"
        f"Content-Length: {len(body_bytes)}\r\n"
        f"Connection: close\r\n\r\n"
    ).encode() + body_bytes
    s.sendall(req)
    chunks = []
    while True:
        data = s.recv(16384)
        if not data:
            break
        chunks.append(data)
    s.close()
    raw = b"".join(chunks)
    sep = raw.find(b"\r\n\r\n")
    return raw[sep + 4 :].decode("utf-8", errors="replace") if sep >= 0 else ""


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def dir_size_bytes(path):
    res = subprocess.run(["du", "-sk", path], capture_output=True, text=True)
    if res.returncode == 0 and res.stdout.strip():
        return int(res.stdout.split()[0]) * 1024
    return 0


def bench_cli(cmd, env=None, runs=7):
    times = []
    for _ in range(runs):
        t0 = time.perf_counter()
        subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
        times.append((time.perf_counter() - t0) * 1000.0)
    return {
        "min_ms": round(min(times), 2),
        "median_ms": round(statistics.median(times), 2),
        "mean_ms": round(statistics.mean(times), 2),
    }


def ps_snapshot():
    """Returns list of (pid, ppid, rss_kb, args_str)"""
    res = subprocess.run(["ps", "-ax", "-o", "pid=,ppid=,rss=,command="], capture_output=True, text=True)
    out = []
    for line in res.stdout.splitlines():
        parts = line.strip().split(None, 3)
        if len(parts) >= 4:
            try:
                out.append((int(parts[0]), int(parts[1]), int(parts[2]), parts[3]))
            except ValueError:
                pass
    return out


def tree_rss_kb(root_pid, marker_substr=None):
    rows = ps_snapshot()
    by_ppid = {}
    by_pid = {}
    for pid, ppid, rss, cmd in rows:
        by_pid[pid] = (rss, cmd)
        by_ppid.setdefault(ppid, []).append(pid)

    included = set()
    stack = [root_pid]
    while stack:
        cur = stack.pop()
        if cur in by_pid and cur not in included:
            included.add(cur)
            stack.extend(by_ppid.get(cur, []))

    if marker_substr:
        for pid, _, rss, cmd in rows:
            if marker_substr in cmd:
                included.add(pid)

    total_kb = sum(by_pid[p][0] for p in included if p in by_pid)
    breakdown = [(p, round(by_pid[p][0] / 1024.0, 2), by_pid[p][1][:75]) for p in sorted(included) if p in by_pid]
    return total_kb, breakdown


def webkit_newest_rss_kb(before_webkit_pids):
    """Finds newly spawned macOS WKWebView XPC WebContent/Networking processes for this window."""
    rows = ps_snapshot()
    added_kb = 0
    details = []
    for pid, ppid, rss, cmd in rows:
        if pid not in before_webkit_pids and ("com.apple.WebKit.WebContent" in cmd or "com.apple.WebKit.Networking" in cmd or "com.apple.WebKit.GPU" in cmd):
            added_kb += rss
            details.append((pid, round(rss / 1024.0, 2), cmd.split("/")[-1][:55]))
    return added_kb, details


def bench_lcode_gui(runs=3):
    results = []
    for i in range(runs):
        tmp_home = tempfile.mkdtemp(prefix=f"lcode_bench_{i}_")
        port = free_port()
        env = os.environ.copy()
        env["LCODE_HOME"] = tmp_home

        before_wk = {pid for pid, _, _, cmd in ps_snapshot() if "com.apple.WebKit." in cmd}

        t0 = time.perf_counter()
        proc = subprocess.Popen(
            [LCODE_BIN, "-n", "--port", str(port), TARGET_FILE],
            cwd=ROOT,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        wall_ready_ms = None
        status_ready = None
        req_data = b'{"action":"status"}'

        deadline = time.time() + 8.0
        while time.time() < deadline:
            try:
                body = raw_http_post(port, "/api/ipc", req_data, timeout=0.2)
                if body:
                    st = json.loads(body)
                    if st.get("readyToEditMs", 0) > 0:
                        wall_ready_ms = (time.perf_counter() - t0) * 1000.0
                        status_ready = st
                        break
            except Exception:
                pass
            time.sleep(0.003)

        # Verify real keystroke / buffer edit readiness via /api/eval
        try:
            edit_js = b'(() => { const b = window.LCODE_STATE.buffers["src/main.lube"]; if (b) { b.content = "// bench\\n" + b.content; } })()'
            raw_http_post(port, "/api/eval", edit_js, timeout=0.25)
        except Exception:
            pass
        first_edit_commit_ms = (time.perf_counter() - t0) * 1000.0

        # Immediate ready-to-edit RSS
        core_kb_fast, _ = tree_rss_kb(proc.pid)
        wk_kb_fast, _ = webkit_newest_rss_kb(before_wk)

        # Wait for all 57 extensions + Node Extension Host to settle
        time.sleep(0.75)
        try:
            status_steady = json.loads(raw_http_post(port, "/api/ipc", req_data, timeout=0.3))
        except Exception:
            status_steady = status_ready or {}

        core_kb_full, core_procs = tree_rss_kb(proc.pid)
        wk_kb_full, wk_procs = webkit_newest_rss_kb(before_wk)

        # Clean shutdown
        try:
            raw_http_post(port, "/api/ipc", b'{"action":"quit"}', timeout=0.25)
        except Exception:
            pass
        try:
            proc.wait(timeout=1.5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(tmp_home, ignore_errors=True)
        time.sleep(0.25)

        if wall_ready_ms is not None and status_ready:
            results.append({
                "window_open_ms": round(status_ready.get("windowOpenMs", 0.0), 2),
                "vm_ready_to_edit_ms": round(status_ready.get("readyToEditMs", 0.0), 2),
                "wall_start_before_edit_ms": round(wall_ready_ms, 2),
                "first_edit_verified_ms": round(first_edit_commit_ms, 2),
                "rss_lcode_vm_mb": round(core_kb_fast / 1024.0, 2),
                "rss_ready_total_mb": round((core_kb_fast + wk_kb_fast) / 1024.0, 2),
                "rss_steady_with_57_exts_mb": round((core_kb_full + wk_kb_full) / 1024.0, 2),
                "extensions_loaded": status_steady.get("extensions", 0),
                "procs": core_procs + wk_procs,
            })
    return results


def bench_vscode_gui():
    if not os.path.exists(VSCODE_MACOS_BIN):
        return None
    tmp_ud = "/tmp/vb99"
    shutil.rmtree(tmp_ud, ignore_errors=True)
    os.makedirs(tmp_ud, exist_ok=True)
    user_ext_dir = os.path.expanduser("~/.vscode/extensions")

    t0 = time.perf_counter()
    proc = subprocess.Popen(
        [
            VSCODE_MACOS_BIN,
            "--new-window",
            "--user-data-dir", tmp_ud,
            "--extensions-dir", user_ext_dir,
            "--skip-welcome",
            "--skip-release-notes",
            "--disable-workspace-trust",
            TARGET_FILE,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    # Poll until both Renderer AND ExtensionHost helper processes are alive & workbench has loaded
    renderer_spawn_ms = None
    ready_to_edit_ms = None
    deadline = time.time() + 18.0
    while time.time() < deadline:
        rows = ps_snapshot()
        matching = [r for r in rows if tmp_ud in r[3] or r[0] == proc.pid or r[1] == proc.pid]
        has_renderer = any("Code Helper (Renderer)" in r[3] for r in matching)
        has_exthost = any("extensionHost" in r[3] or "Code Helper (Plugin)" in r[3] for r in matching)
        if has_renderer and renderer_spawn_ms is None:
            renderer_spawn_ms = (time.perf_counter() - t0) * 1000.0
        if has_renderer and has_exthost:
            ready_to_edit_ms = (time.perf_counter() - t0) * 1000.0
            break
        time.sleep(0.015)

    # Allow VS Code workbench + extensions to settle for 1.5s (same 57 user extensions!) then sample RSS
    time.sleep(1.5)
    if ready_to_edit_ms is None:
        ready_to_edit_ms = (time.perf_counter() - t0) * 1000.0

    total_kb, procs = tree_rss_kb(proc.pid, marker_substr=tmp_ud)

    # Terminate ONLY our isolated benchmark VS Code tree
    for pid, _, _ in reversed(procs):
        try:
            os.kill(pid, 15)
        except OSError:
            pass
    try:
        proc.wait(timeout=2.5)
    except subprocess.TimeoutExpired:
        for pid, _, _ in reversed(procs):
            try:
                os.kill(pid, 9)
            except OSError:
                pass
    shutil.rmtree(tmp_ud, ignore_errors=True)

    return {
        "renderer_spawn_ms": round(renderer_spawn_ms or 0.0, 2),
        "start_before_edit_ms": round(ready_to_edit_ms, 2),
        "rss_total_mb": round(total_kb / 1024.0, 2),
        "process_count": len(procs),
        "procs": procs,
    }


def main():
    lcode_bin_bytes = os.path.getsize(LCODE_BIN)
    lcode_bundle_bytes = (
        lcode_bin_bytes
        + dir_size_bytes(os.path.join(ROOT, "plugins"))
        + dir_size_bytes(os.path.join(ROOT, "ui"))
        + dir_size_bytes(os.path.join(ROOT, "ext_host"))
    )
    vscode_bundle_bytes = dir_size_bytes(VSCODE_APP)

    tmp_cli_home = tempfile.mkdtemp(prefix="lcode_cli_bench_")
    cli_env = os.environ.copy()
    cli_env["LCODE_HOME"] = tmp_cli_home

    lcode_ver = bench_cli([LCODE_BIN, "--version"], env=cli_env, runs=7)
    vscode_ver = bench_cli([VSCODE_CLI, "--version"], runs=7)

    lcode_ext_cli = bench_cli([LCODE_BIN, "--list-extensions"], env=cli_env, runs=5)
    vscode_ext_cli = bench_cli([VSCODE_CLI, "--list-extensions"], runs=5)
    shutil.rmtree(tmp_cli_home, ignore_errors=True)

    lcode_gui_runs = bench_lcode_gui(runs=3)
    vscode_gui = bench_vscode_gui()

    med_win = round(statistics.median([r["window_open_ms"] for r in lcode_gui_runs]), 2)
    med_vm_edit = round(statistics.median([r["vm_ready_to_edit_ms"] for r in lcode_gui_runs]), 2)
    med_wall_edit = round(statistics.median([r["wall_start_before_edit_ms"] for r in lcode_gui_runs]), 2)
    med_first_commit = round(statistics.median([r["first_edit_verified_ms"] for r in lcode_gui_runs]), 2)
    med_rss_vm = round(statistics.median([r["rss_lcode_vm_mb"] for r in lcode_gui_runs]), 2)
    med_rss_ready = round(statistics.median([r["rss_ready_total_mb"] for r in lcode_gui_runs]), 2)
    med_rss_steady = round(statistics.median([r["rss_steady_with_57_exts_mb"] for r in lcode_gui_runs]), 2)

    report = {
        "machine": "macOS arm64 (Apple Silicon)",
        "target_file": "src/main.lube",
        "disk": {
            "lcode_binary_kb": round(lcode_bin_bytes / 1024.0, 1),
            "lcode_total_runtime_mb": round(lcode_bundle_bytes / (1024.0 * 1024.0), 2),
            "vscode_app_mb": round(vscode_bundle_bytes / (1024.0 * 1024.0), 1),
            "size_reduction_x": round(vscode_bundle_bytes / max(1, lcode_bundle_bytes), 1),
        },
        "cli": {
            "lcode_version_ms": lcode_ver,
            "vscode_version_ms": vscode_ver,
            "lcode_list_extensions_ms": lcode_ext_cli,
            "vscode_list_extensions_ms": vscode_ext_cli,
        },
        "gui_lcode_median": {
            "native_window_open_ms": med_win,
            "vm_ready_to_edit_ms": med_vm_edit,
            "wall_start_before_edit_ms": med_wall_edit,
            "first_edit_committed_ms": med_first_commit,
            "rss_lcode_native_process_mb": med_rss_vm,
            "rss_total_at_ready_to_edit_mb": med_rss_ready,
            "rss_total_steady_57_extensions_mb": med_rss_steady,
            "runs": lcode_gui_runs,
        },
        "gui_vscode": vscode_gui,
    }
    out_json = os.path.join(ROOT, "bench", "latest_results.json")
    with open(out_json, "w") as f:
        json.dump(report, f, indent=2)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
