"""Tries a voice's whole learning through a running tts service (#87), with no one to record: F5 says the first
sentences of the recording script in a voice it copies, those are sent as the recordings, the voice learns for
a few minutes, and then speaks at the point it saved -- so every step the Lab's Voice tab takes is seen working.

    python try_learning.py <tts url> <reference wav> "<its words>" <sentences.json> [minutes] [count]
"""
import json
import sys
import time
import urllib.parse
import urllib.request
import uuid

tts, ref_wav, ref_text, sentences = sys.argv[1:5]
minutes = float(sys.argv[5]) if len(sys.argv) > 5 else 4
count = int(sys.argv[6]) if len(sys.argv) > 6 else 30


def multipart(fields, files):
    boundary = uuid.uuid4().hex
    body = b""
    for k, v in fields.items():
        body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode()
    for k, (name, data) in files.items():
        body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"; filename=\"{name}\"\r\nContent-Type: audio/wav\r\n\r\n".encode() + data + b"\r\n"
    return body + f"--{boundary}--\r\n".encode(), f"multipart/form-data; boundary={boundary}"


def call(path, method="GET", form=None, files=None):
    if files is not None:
        data, kind = multipart(form or {}, files)
    elif form is not None:
        data, kind = urllib.parse.urlencode(form).encode(), "application/x-www-form-urlencoded"
    else:
        data, kind = None, None
    req = urllib.request.Request(tts + path, data, {"Content-Type": kind} if kind else {}, method=method)
    with urllib.request.urlopen(req, timeout=600) as r:
        body = r.read()
        return body if r.headers.get("Content-Type", "").startswith("audio") else json.loads(body)


voice = call("/voices", "POST", {"text": ref_text, "name": "Learning try"}, {"audio": ("ref.wav", open(ref_wav, "rb").read())})["id"]
print("voice", voice, flush=True)
script = json.load(open(sentences, encoding="utf-8"))["sentences"][:count]
for s in script:
    wav = call("/speak", "POST", {"text": s["text"], "engine": "f5_thai", "voice": voice, "lang": s["lang"]})
    took = call(f"/voices/{voice}/takes/{s['n']}", "PUT", {"text": s["text"]}, {"audio": (f"{s['n']}.wav", wav)})
print("takes sent:", took["takes"], flush=True)

print(call(f"/voices/{voice}/train", "POST", {"until": time.time() + minutes * 60}), flush=True)
while True:
    time.sleep(20)
    state = call(f"/voices/{voice}/train")
    print(json.dumps({k: state.get(k) for k in ("state", "update", "saved", "running", "error")}), flush=True)
    if not state.get("running"):
        break

saved = state.get("saved") or []
if saved:
    wav = call("/speak", "POST", {"text": "สวัสดีครับ นี่คือเสียงที่เรียนรู้แล้ว", "engine": "f5_thai", "voice": f"{voice}@{saved[-1]}", "lang": "th"})
    open("/tmp/learnt.wav", "wb").write(wav)
    print("spoke at saved point", saved[-1], len(wav), "bytes -> /tmp/learnt.wav", flush=True)
print(json.dumps({"voice": voice, "saved": saved, "state": state.get("state"), "error": state.get("error")}))
