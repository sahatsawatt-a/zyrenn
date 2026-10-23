"""The scores as one row per method (#86): mean of each measure over the pages that have it, by test set.

    python summary.py <manifest.json> <results dir> [--json]
"""
import collections
import json
import os
import statistics
import sys

manifest, results = sys.argv[1:3]
pages = {p["id"]: p for p in json.load(open(manifest))}
scores = json.load(open(os.path.join(results, "scores.json")))
MEASURES = ("cer", "cer_spaced", "found", "regions", "regions_any", "order", "table_cells", "table_shape", "ms")
rows = {}
for method, got in scores.items():
    row = collections.defaultdict(list)
    errors = 0
    for pid, s in got.items():
        if "error" in s:
            errors += 1
            continue
        group = pages[pid]["set"]
        for m in MEASURES:
            if s.get(m) is not None:
                row[(group, m)].append(s[m])
                row[("all", m)].append(s[m])
    rows[method] = {f"{g}.{m}": round(statistics.mean(v), 4) for (g, m), v in row.items()} | {"pages": len(got), "errors": errors}
if "--json" in sys.argv:
    print(json.dumps(rows, indent=1))
else:
    cols = ["thai.cer", "omni.cer", "made.cer", "thai.found", "funsd.found", "cord.found", "all.regions", "all.order",
            "all.table_cells", "all.table_shape", "all.ms"]
    print("method".ljust(26) + "".join(c.replace("all.", "").rjust(12) for c in cols) + "  err")
    for method, r in sorted(rows.items()):
        cells = []
        for c in cols:
            v = r.get(c)
            cells.append(("" if v is None else (f"{v:.0f}" if c.endswith("ms") else f"{v * 100:.1f}")).rjust(12))
        print(method.ljust(26) + "".join(cells) + f"  {r['errors']}")
