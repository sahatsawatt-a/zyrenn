"""Measures each text-to-speech engine (#83) the same way: it speaks the same sentences -- 40 Thai and 40 English
from FLEURS, 20 mixed Thai and English written about the app -- and speech-to-text (the whisper service:
Thai by Pathumma, English by turbo) writes back what it heard. Character errors for Thai and mixed, word errors
for English: how understandable it is. Also how fast (seconds of speech made per second) and the GPU it took.

    python bench.py speak <engine> <voice key> <sets dir> <out dir>    one engine, one voice: wavs + times
    python bench.py hear <out dir> <whisper url>                       every wav made, to text, scored

Speaking and hearing never run together: each wants the GPU to itself.
"""
import csv
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(1, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # docker/, for runlog
from runlog import RunLog, Stop  # noqa: E402

MIXED = [
    "เปิดหน้า Drive แล้วกดปุ่ม Upload เพื่อเพิ่มไฟล์ใหม่",
    "ใน Lab ให้เลือกแท็บ Speech แล้วกด Transcribe",
    "ระบบจะส่ง notification ไปที่ LINE ทุกเช้าเวลาแปดโมงครึ่ง",
    "กด Publish แล้วเปิดสวิตช์ On เพื่อให้ workflow ทำงาน",
    "ถ้า token หมดอายุ ให้ไปที่ Settings แล้วเชื่อมต่อใหม่",
    "บน board ให้ลากกล่องข้อความมาวางข้าง frame แรก",
    "note นี้มี table ที่แสดงเป็น chart และ calendar ได้",
    "เราใช้ Whisper กับ Pathumma เพื่อถอดเสียงภาษาไทย",
    "เลือก template ชื่อ Roadmap แล้วกด Create",
    "คลิก Find similar เพื่อหารูปที่คล้ายกันใน Drive",
    "ทีมขายจะ review รายงานประจำสัปดาห์ทุกวันศุกร์",
    "ให้ export note เป็นไฟล์ Markdown แล้วส่งให้ลูกค้า",
    "ตอนนี้ server ใช้ GPU ไปแล้วสี่กิกะไบต์",
    "ช่วยตรวจ ticket ที่มีสถานะ In progress ให้หน่อย",
    "ก่อน deploy ต้องรัน test ให้ผ่านทั้งหมดก่อน",
    "ในหน้า Checks สามารถดู film ของการทดสอบแต่ละครั้งได้",
    "เปลี่ยนภาษาเป็น English only ได้จากเมนู Voice",
    "ข้อความจาก customer จะเข้ามาที่ Inbox ของโปรเจกต์",
    "ตั้งเวลา schedule ให้รันทุกวันจันทร์ตอนเก้าโมงเช้า",
    "ไฟล์ PDF นี้มีตารางที่รวมเซลล์ไว้หลายแถว",
]


def sentences(sets):
    """{set: [(id, text)]}: FLEURS Thai and English (the test split's own words), and the mixed ones -- never the
    sentence whose recording is the voice F5 copies."""
    voices = json.load(open(os.path.join(sets, "voices.json"), encoding="utf-8"))
    kept_back = {v["sentence"] for v in voices.values() if isinstance(v, dict) and v.get("sentence")}
    out = {"mixed": [(f"mixed-{i:02d}", t) for i, t in enumerate(MIXED)]}
    for lang, tsv in (("th", "fleurs_th/test.tsv"), ("en", "fleurs_en/test.tsv")):
        seen, rows = set(), []
        for row in csv.reader(open(os.path.join(sets, tsv), encoding="utf-8"), delimiter="\t"):
            if row[0] not in seen and row[0] not in kept_back and len(row) > 2:
                seen.add(row[0])
                rows.append((f"{lang}-{row[0]}", row[2].strip()))
        out[lang] = rows[:40]
    return out


def speak(engine_name, voice_key, sets, out):
    import numpy as np
    import soundfile as sf
    import torch
    from engines import load
    engine = load(engine_name)
    voices = json.load(open(os.path.join(sets, "voices.json")))
    voice = voices.get(voice_key, voice_key)
    folder = os.path.join(out, f"{engine_name}.{voice_key}")
    os.makedirs(folder, exist_ok=True)
    done = {}
    todo = [(lang, sid, text) for lang, items in sentences(sets).items() if lang in engine.LANGS for sid, text in items]
    log = RunLog(f"tts-speak-{engine_name}.{voice_key}", total=len(todo))
    warm = set()
    try:
        for lang, sid, text in todo:
            try:
                if lang not in warm:  # the first of each is said once before timing, so loading is not counted
                    engine.speak(text, voice, lang)
                    warm.add(lang)
                t = time.monotonic()
                wav, sr = engine.speak(text, voice, lang)
                took = time.monotonic() - t
            except Exception as e:  # one sentence failing is a result
                log.item(sid, ok=False, error=f"{type(e).__name__}: {e}")
                continue
            sf.write(os.path.join(folder, f"{sid}.wav"), np.asarray(wav, dtype=np.float32), sr)
            done[sid] = {"lang": lang, "text": text, "took": round(took, 3), "seconds": round(len(wav) / sr, 3)}
            print(f"{engine_name}.{voice_key} {sid} {took:.2f}s for {len(wav) / sr:.1f}s", flush=True)
            log.item(sid, ms=round(took * 1000), seconds=round(len(wav) / sr, 2))
    except Stop as e:
        print(f"stopped early: {e}", flush=True)
    log.end()
    peak = torch.cuda.max_memory_allocated() / 2**30 if torch.cuda.is_available() else 0
    json.dump({"engine": engine_name, "name": engine.NAME, "about": engine.ABOUT, "voice": voice_key, "gpu_gb": round(peak, 2),
               "said": done}, open(os.path.join(folder, "_made.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def hear(out, whisper):
    import requests
    from rapidfuzz.distance import Levenshtein
    norm = lambda s: "".join(s.lower().replace(",", " ").replace(".", " ").split())
    words = lambda s: [w.strip(".,!?\"'()") for w in s.lower().split() if w.strip(".,!?\"'()")]
    for folder in sorted(os.listdir(out)):
        made = os.path.join(out, folder, "_made.json")
        if not os.path.exists(made):
            continue
        info = json.load(open(made))
        log = RunLog(f"tts-hear-{folder}", total=sum("heard" not in s for s in info["said"].values()))
        for sid, s in info["said"].items():
            if "heard" in s:
                continue
            with open(os.path.join(out, folder, f"{sid}.wav"), "rb") as fh:
                r = requests.post(f"{whisper}/transcribe", files={"file": (f"{sid}.wav", fh)},
                                  data={"language": "en" if s["lang"] == "en" else "th"}, stream=True, timeout=600)
            heard = ""
            for line in r.iter_lines():
                m = json.loads(line) if line else {}
                if m.get("type") == "result":
                    heard = m.get("text", "")
            s["heard"] = heard
            if s["lang"] == "en":
                ref, hyp = words(s["text"]), words(heard)
                s["wer"] = round(min(1.0, Levenshtein.distance(ref, hyp) / max(1, len(ref))), 4)
            else:
                s["cer"] = round(min(1.0, Levenshtein.distance(norm(s["text"]), norm(heard)) / max(1, len(norm(s["text"])))), 4)
            try:
                log.item(sid, ok=bool(heard), error=None if heard else "nothing heard", cer=s.get("cer"), wer=s.get("wer"))
            except Stop as e:
                print(f"stopped early: {e}", flush=True)
                break
        log.end()
        json.dump(info, open(made, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(folder, "heard", flush=True)


if __name__ == "__main__":
    if sys.argv[1] == "speak":
        speak(*sys.argv[2:6])
    else:
        hear(*sys.argv[2:4])
