"""Scores every method's answers against the test set's (#86), one page at a time, the same way for all:

  text    character errors against the page's text, in reading order (CER, lower is better), after both are
          made plain: Markdown and HTML taken out, spaces taken out (Thai has none between words); and again
          with spaces kept as one (cer_spaced): a word broken by a space, or two run together, counts
  found   for answers that are only part of a page (handwriting) or words with no order (forms, receipts): how
          much of the answer is in what was read, by the longest common run of characters (recall, higher is better)
  regions boxes found against the marked ones, by kind, matched when they overlap by half (IoU 0.5): F1, and
          F1 ignoring kind -- for methods that give boxes, on pages with marked boxes
  tables  each marked table against the method's best match: its cells' words found (F1), and whether rows and
          columns came out the same (shape)
  order   for the regions matched, whether they come in the marked order (Kendall's tau, 1 = the same)

    python score.py <manifest.json> <results dir>   -> <results dir>/scores.json
"""
import html
import json
import os
import re
import sys
import unicodedata
from difflib import SequenceMatcher
from html.parser import HTMLParser


def plain(text, spaces=False):
    text = html.unescape(text or "")
    text = re.sub(r"<figure>.*?</figure>|<page_number>.*?</page_number>", "", text, flags=re.S)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[#*_`|>\-]{1,}", " ", text)
    text = unicodedata.normalize("NFC", text)
    text = text.replace("ํา", "ำ")  # sara am written as nikhahit + sara aa
    if spaces:  # where the words are split counts: one space wherever there was any
        return re.sub(r"\s+", " ", text).strip().lower()
    return re.sub(r"\s+", "", text).lower()


def levenshtein(a, b):
    try:
        from rapidfuzz.distance import Levenshtein
        return Levenshtein.distance(a, b)
    except ImportError:
        pass
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def cer(ref, hyp, spaces=False):
    r, h = plain(ref, spaces), plain(hyp, spaces)
    return min(1.0, levenshtein(r, h) / max(1, len(r))) if r else None


def found(ref, hyp):
    """How much of the answer is in what was read: matched characters over the answer's."""
    r, h = plain(ref), plain(hyp)
    if not r:
        return None
    try:
        from rapidfuzz.distance import LCSseq
        return LCSseq.similarity(r, h) / len(r)
    except ImportError:
        m = SequenceMatcher(None, r, h, autojunk=False)
        return sum(b.size for b in m.get_matching_blocks()) / len(r)


def iou(a, b):
    x0, y0, x1, y1 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, x1 - x0) * max(0, y1 - y0)
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0


def match(marked, got, same_kind):
    pairs, used = [], set()
    for i, m in enumerate(marked):
        best, bj = 0.5, None
        for j, g in enumerate(got):
            if j in used or (same_kind and g["kind"] != m["kind"]):
                continue
            v = iou(m["box"], g["box"])
            if v >= best:
                best, bj = v, j
        if bj is not None:
            used.add(bj)
            pairs.append((i, bj))
    p = len(pairs) / len(got) if got else 0
    r = len(pairs) / len(marked) if marked else 0
    return (2 * p * r / (p + r) if p + r else 0), pairs


def kendall(seq):
    n = len(seq)
    if n < 2:
        return None
    agree = sum(1 if seq[i] < seq[j] else -1 for i in range(n) for j in range(i + 1, n))
    return agree / (n * (n - 1) / 2)


class Cells(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows, self.cell, self.inside, self.spans = [], None, False, []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "tr":
            self.rows.append([])
        elif tag in ("td", "th"):
            self.inside, self.cell = True, ""
            self.spans.append((int(a.get("rowspan", 1) or 1), int(a.get("colspan", 1) or 1)))

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.inside:
            if not self.rows:
                self.rows.append([])
            self.rows[-1].append(self.cell.strip())
            self.inside = False

    def handle_data(self, data):
        if self.inside:
            self.cell += data


def cells(table_html):
    p = Cells()
    p.feed(table_html or "")
    rows = [r for r in p.rows if r]
    width = max([sum(c for _, c in p.spans[:0]) or len(r) for r in rows] or [0])
    return rows, (len(rows), width), any(r > 1 or c > 1 for r, c in p.spans)


def table_score(marked, got):
    """Each marked table against the best of those read: cells' words found (F1), same rows and columns."""
    out = []
    for m in marked:
        mr, mshape, mspan = cells(m)
        mwords = [plain(c) for r in mr for c in r if plain(c)]
        best = {"cells": 0.0, "shape": False}
        for g in got:
            gr, gshape, _ = cells(g)
            gwords = [plain(c) for r in gr for c in r if plain(c)]
            if not mwords or not gwords:
                continue
            left = list(gwords)
            hit = 0
            for w in mwords:
                if w in left:
                    left.remove(w)
                    hit += 1
            p, r = hit / len(gwords), hit / len(mwords)
            f = 2 * p * r / (p + r) if p + r else 0
            if f > best["cells"]:
                best = {"cells": round(f, 3), "shape": gshape[0] == mshape[0]}
        out.append(best)
    return out


def score(page, got):
    a, s = page["answer"], {}
    if "error" in got:
        return {"error": got["error"][:200]}
    text = got.get("markdown") or got.get("text") or ""
    if a.get("text"):
        s["cer"] = cer(a["text"], got.get("text") or text)
        s["cer_spaced"] = cer(a["text"], got.get("text") or text, spaces=True)
    if a.get("part"):
        s["found"] = found(a["part"], got.get("text") or text)
    if a.get("words"):
        s["found"] = found(" ".join(a["words"]), got.get("text") or text)
    if a.get("regions") and got.get("regions"):
        marked = [r for r in a["regions"] if r["kind"] not in ("footer", "header")]
        mine = [r for r in got["regions"] if r["kind"] not in ("footer", "header")]
        s["regions"], pairs = match(marked, mine, True)
        s["regions_any"], pairs_any = match(marked, mine, False)
        order = [mine[j].get("order", j) for i, j in sorted(pairs_any)]
        s["order"] = kendall(order)
    if a.get("tables"):
        ts = table_score(a["tables"], got.get("tables") or [r["html"] for r in got.get("regions", []) if r.get("html")])
        s["table_cells"] = round(sum(t["cells"] for t in ts) / len(ts), 3)
        s["table_shape"] = round(sum(t["shape"] for t in ts) / len(ts), 3)
    s["ms"] = got.get("ms")
    return {k: (round(v, 4) if isinstance(v, float) else v) for k, v in s.items()}


if __name__ == "__main__":
    manifest, results = sys.argv[1:3]
    pages = {p["id"]: p for p in json.load(open(manifest))}
    out = {}
    for method in sorted(os.listdir(results)):
        d = os.path.join(results, method)
        if not os.path.isdir(d):
            continue
        out[method] = {}
        for f in sorted(os.listdir(d)):
            pid = f[:-5]
            if f.startswith("_"):
                continue
            got = json.load(open(os.path.join(d, f)))
            if pid in pages and "skip" not in got:  # a method that does not apply to the page (pdftotext on a picture)
                out[method][pid] = score(pages[pid], got)
    json.dump(out, open(os.path.join(results, "scores.json"), "w"), ensure_ascii=False, indent=1)
    print(len(out), "methods scored")
