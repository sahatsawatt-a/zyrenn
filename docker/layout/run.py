"""Run one method (and one variant) over every page of the test set, one page at a time, nothing else running:

    python run.py <method> <variant or -> <manifest.json> <pages dir> <results dir>

Each page's answer goes to <results>/<method>[.<variant>]/<page id>.json with how long it took; a page that
fails keeps its error. The first page is read twice and only the second is timed, so loading the model is not
counted against a page.
"""
import json
import os
import re
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(1, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # docker/, for runlog
from methods import load  # noqa: E402
from runlog import RunLog, Stop  # noqa: E402



def main():
    name, variant, manifest, pages_dir, results = sys.argv[1:6]
    method = load(name)
    kwargs = {} if variant == "-" else {"variant": variant}
    out = os.path.join(results, name + ("" if variant == "-" else "." + variant))
    os.makedirs(out, exist_ok=True)
    # What this is, in the module's own words, for whoever shows the results (the Lab's Documents tab)
    json.dump({"key": name, "variant": None if variant == "-" else variant, "name": method.NAME, "about": method.ABOUT},
              open(os.path.join(out, "_about.json"), "w", encoding="utf-8"), ensure_ascii=False)

    pages = json.load(open(manifest))
    only = os.environ.get("ONLY")
    if only:
        pages = [p for p in pages if p["id"].startswith(tuple(only.split(",")))]

    todo = [p for p in pages if os.environ.get("AGAIN") or not _kept(os.path.join(out, p["id"] + ".json"))]
    log = RunLog(f"layout-{os.path.basename(out)}", total=len(todo), method=name, variant=None if variant == "-" else variant)
    warm = False
    for i, page in enumerate(pages):
        path = os.path.join(out, page["id"] + ".json")
        if page not in todo:
            continue
        image = os.path.join(pages_dir, page["image"])
        pdf = os.path.join(pages_dir, page["pdf"]) if page.get("pdf") else None
        lang = "tha+eng" if page["lang"] == "th" else "eng+tha"
        try:
            if not warm:
                method.read(image, pdf, lang, **kwargs)
                warm = True
            t = time.monotonic()
            got = method.read(image, pdf, lang, **kwargs)
            got["ms"] = round((time.monotonic() - t) * 1000)
        except Exception as e:  # one page failing is a result, not the end of the run
            got = {"error": f"{type(e).__name__}: {e}"[-500:], "trace": traceback.format_exc()[-1500:]}
            if GPU_GONE.search(got["error"] + got["trace"]):
                retry = os.path.join(out, "_gpu_retry.json")
                again = os.path.exists(retry) and json.load(open(retry)).get("page") == page["id"]
                if again:
                    # The same page failed on the GPU twice, a fresh process each time and the GPU checked in
                    # between: the page's own doing (one too big for the card), so it is that page's result
                    got["gpu_page_fault"] = True
                    os.remove(retry)
                else:
                    # ...unless the GPU failed under it: not the page's fault, and this process's CUDA is spent.
                    # Nothing is saved, so the page is read again when the run is started again (run_rest.sh
                    # waits for the GPU); a second failure on this same page is then kept as its result
                    json.dump({"page": page["id"]}, open(retry, "w"))
                    print(f"{i + 1}/{len(pages)} {page['id']} GPU LOST: {got['error'][:160]}", flush=True)
                    log.note(f"GPU lost at {page['id']}: {got['error'][:200]}")
                    log.end("gpu-lost")
                    sys.exit(GPU_LOST_EXIT)
        got["page"] = page["id"]
        json.dump(got, open(path, "w", encoding="utf-8"), ensure_ascii=False)
        print(f"{i + 1}/{len(pages)} {page['id']} {got.get('ms', 'ERR')} ms {got.get('error', '')[:120]}", flush=True)
        try:
            log.item(page["id"], ok="error" not in got and "skip" not in got, ms=got.get("ms"), error=got.get("error"),
                     skipped=got.get("skip"))
        except Stop as e:
            print(f"stopped early: {e}", flush=True)
            return
    log.end()


# The GPU went away or ran out under a page (a suspend, a driver fault, another job taking its memory): the run
# stops with this code and is started again once the GPU answers, from the page it was on
GPU_LOST_EXIT = 75
GPU_GONE = re.compile(r"No CUDA GPUs|CUDA[ a-z]*error|CUDA out of memory|CUDA driver|cudaError|CUBLAS_STATUS|CUDNN_STATUS|NVML|"
                      r"device-side assert|Out of memory error on GPU|ResourceExhaustedError|unspecified launch failure")


def _kept(path):
    """A page counts as done once its result is saved -- except one saved with a GPU failure as its error (runs from
    before GPU_LOST_EXIT existed), which is read again. RETRY_GPU_ERRORS=0 keeps those as they are."""
    if not os.path.exists(path):
        return False
    if os.environ.get("RETRY_GPU_ERRORS", "1") == "0":
        return True
    try:
        got = json.load(open(path, encoding="utf-8"))
    except ValueError:
        return False
    if got.get("gpu_page_fault"):  # failed on the GPU twice in a row: kept, not tried for ever
        return True
    return not GPU_GONE.search(str(got.get("error", "")) + str(got.get("trace", "")))


# MinerU starts its workers by spawning, which imports this file again: only the first run goes on
if __name__ == "__main__":
    main()
