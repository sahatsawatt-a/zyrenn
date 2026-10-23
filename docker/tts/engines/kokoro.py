"""Kokoro-82M (hexgrad, Apache-2.0): a small English voice model with its own voices -- quick, even on the CPU,
and it copies no one. The English-only option (#83, RQ-75)."""
import numpy as np

NAME = "Kokoro"
ABOUT = "A small English model with its own voices: quick, Apache-2.0, copies no one."
LANGS = ("en",)
VOICES = ("af_heart", "af_bella", "am_michael", "bf_emma", "bm_george")
_pipes = {}


def speak(text, voice="af_heart", lang="en", speed=1.0):
    from kokoro import KPipeline
    code = "b" if str(voice).startswith("b") else "a"  # British or American English
    if code not in _pipes:
        _pipes[code] = KPipeline(lang_code=code, repo_id="hexgrad/Kokoro-82M")
    parts = [audio.numpy() if hasattr(audio, "numpy") else np.asarray(audio)
             for _, _, audio in _pipes[code](text, voice=voice, speed=speed)]
    return (np.concatenate(parts) if parts else np.zeros(0, dtype=np.float32)), 24000
