"""A log of a long run, to check while it goes and to stop it early (RQ-85): every item it does -- a page, a
sentence, a training update -- one JSON line, with snapshots of memory and the GPU now and then. One copy, used by
every runner under docker/ (layout/run.py, tts/bench.py, tts/train.py, tts/narrate.py ...).

Switched by the environment:

    RUN_LOG=0                  no log (on by default)
    RUN_LOG_DIR=runlogs        where the logs go: <dir>/<run name>-<YYYYmmdd-HHMMSS>.jsonl
    RUN_FAIL_FAST=N            stop after N items have failed one after another (1: at the first); off when unset or 0
    RUN_SMOKE=N                do only the first N items, then stop -- a quick try before the long run
    RUN_SNAPSHOT_SECONDS=30    how often memory and the GPU are noted

In a runner:

    from runlog import RunLog, Stop
    log = RunLog("layout-pp_layout", total=len(pages))
    for page in pages:
        log.item(page["id"], ok=..., ms=..., error=...)   # raises Stop when it should end early
    log.end()

Checking a run, mid-run or after, from the host:

    python docker/runlog.py status runlogs/          every run in there, latest first
    python docker/runlog.py status runlogs/x.jsonl   one run, with its last errors
    python docker/runlog.py status runlogs/ --watch  the same, again every 10 s
"""
import datetime as dt
import json
import os
import subprocess
import sys
import time


class Stop(Exception):
    """The run should end now: it failed fast, or its smoke try is done. The log says which."""


def _env_int(name, default=0):
    try:
        return int(os.environ.get(name, default) or 0)
    except ValueError:
        return default


def snapshot():
    """Memory available and swap free (MiB), and the GPU's memory used and how busy it is, where there is one."""
    out = {}
    try:
        info = dict(line.split(":", 1) for line in open("/proc/meminfo"))
        out["mem_available_mib"] = int(info["MemAvailable"].split()[0]) // 1024
        out["swap_free_mib"] = int(info["SwapFree"].split()[0]) // 1024
    except (OSError, KeyError, ValueError):
        pass
    try:
        used, busy = subprocess.run(["nvidia-smi", "--query-gpu=memory.used,utilization.gpu", "--format=csv,noheader,nounits"],
                                    capture_output=True, text=True, timeout=5).stdout.split("\n")[0].split(",")
        out["gpu_used_mib"], out["gpu_busy_pct"] = int(used), int(busy)
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return out


class RunLog:
    def __init__(self, name, total=None, **about):
        self.on = os.environ.get("RUN_LOG", "1") not in ("0", "", "off", "false")
        self.fail_fast = _env_int("RUN_FAIL_FAST")
        self.smoke = _env_int("RUN_SMOKE")
        self.every = _env_int("RUN_SNAPSHOT_SECONDS", 30) or 30
        self.name, self.total = name, total
        self.done = self.failed = self.in_a_row = 0
        self.started = self.last_snapshot = time.time()
        self.path = None
        if self.on:
            folder = os.environ.get("RUN_LOG_DIR", "runlogs")
            try:
                os.makedirs(folder, exist_ok=True)
                self.path = os.path.join(folder, f"{name}-{dt.datetime.now():%Y%m%d-%H%M%S}.jsonl")
                open(self.path, "a").close()
            except OSError as e:  # a log that cannot be written is no reason to stop the run
                print(f"[runlog] not logging: {e}", file=sys.stderr, flush=True)
                self.on = False
        self._write("start", total=total, fail_fast=self.fail_fast or None, smoke=self.smoke or None, pid=os.getpid(), **about, **snapshot())

    def _write(self, kind, **fields):
        if not self.on:
            return
        with open(self.path, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"t": round(time.time(), 3), "kind": kind, **{k: v for k, v in fields.items() if v is not None}},
                                ensure_ascii=False) + "\n")

    def item(self, key, ok=True, ms=None, error=None, **extra):
        """One thing done; raises Stop when the run should end early (and has logged why)."""
        self.done += 1
        if ok:
            self.in_a_row = 0
        else:
            self.failed += 1
            self.in_a_row += 1
        self._write("item", key=key, ok=ok, ms=ms, error=(error or "")[-400:] or None, n=self.done, **extra)
        if time.time() - self.last_snapshot >= self.every:
            self.last_snapshot = time.time()
            self._write("snapshot", **snapshot())
        if self.fail_fast and self.in_a_row >= self.fail_fast:
            self.end("failed fast", reason=f"{self.in_a_row} failed one after another; the last: {(error or '')[:200]}")
            raise Stop(f"failed fast after {self.in_a_row} failures in a row")
        if self.smoke and self.done >= self.smoke:
            self.end("smoke done", reason=f"the first {self.smoke} done (RUN_SMOKE)")
            raise Stop(f"smoke try done: {self.smoke} items")

    def note(self, text, **fields):
        self._write("note", text=text, **fields)

    def end(self, state="done", **fields):
        if getattr(self, "_ended", False):
            return
        self._ended = True
        self._write("end", state=state, done=self.done, failed=self.failed, seconds=round(time.time() - self.started, 1), **fields, **snapshot())


# --- Checking a run ----------------------------------------------------------------------------------------

def read(path):
    lines = []
    for raw in open(path, encoding="utf-8"):
        try:
            lines.append(json.loads(raw))
        except json.JSONDecodeError:
            pass  # a line half written as it is read
    return lines


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except (OSError, TypeError):
        return False


def summary(path, errors=3):
    lines = read(path)
    if not lines:
        return f"{os.path.basename(path)}: empty"
    start = lines[0]
    items = [x for x in lines if x["kind"] == "item"]
    end = next((x for x in reversed(lines) if x["kind"] == "end"), None)
    snap = next((x for x in reversed(lines) if x["kind"] in ("snapshot", "start", "end") and "mem_available_mib" in x), {})
    failed = [x for x in items if not x.get("ok")]
    now = end["t"] if end else time.time()
    rate = len(items) / max(1e-6, now - start["t"])
    total = start.get("total")
    state = end["state"] if end else ("running" if alive(start.get("pid")) or now - (items[-1]["t"] if items else start["t"]) < 120 else "stopped (no end written)")
    left = f", about {((total - len(items)) / rate / 60):.0f} min left" if total and not end and rate > 0 else ""
    out = [f"{os.path.basename(path)} -- {state}",
           f"  {len(items)}{'/' + str(total) if total else ''} done, {len(failed)} failed, {rate * 60:.1f} a minute{left}"]
    ms = [x["ms"] for x in items if isinstance(x.get("ms"), (int, float))]
    if ms:
        out.append(f"  {sum(ms) / len(ms) / 1000:.2f} s an item on average")
    if snap:
        out.append("  " + ", ".join(f"{k} {v}" for k, v in snap.items() if k.endswith(("_mib", "_pct"))))
    if end and end.get("reason"):
        out.append(f"  why it ended: {end['reason']}")
    for x in failed[-errors:]:
        out.append(f"  ! {x.get('key')}: {(x.get('error') or '')[:160]}")
    return "\n".join(out)


def status(target, watch=False):
    while True:
        paths = [target] if os.path.isfile(target) else sorted(
            (os.path.join(target, f) for f in os.listdir(target) if f.endswith(".jsonl")), key=os.path.getmtime, reverse=True)
        print("\n\n".join(summary(p) for p in paths[:12]) or "no runs logged yet", flush=True)
        if not watch:
            return
        time.sleep(10)
        print("\n" + "-" * 60, flush=True)


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "status":
        status(sys.argv[2], "--watch" in sys.argv)
    else:
        print(__doc__)
