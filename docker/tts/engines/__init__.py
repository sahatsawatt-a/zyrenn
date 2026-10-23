"""Ways of turning text into speech (#83), each on its own, all answering the same shape:

    speak(text, voice, lang) -> (samples: float32 numpy array, sample_rate: int)

An engine is a module here with NAME, ABOUT, LANGS ("th", "en", "mixed") and speak(); one that copies a voice
from a clip (F5-TTS) takes the voice as {"audio": path, "text": what is said in it}. The measurements
(bench.py) and the service (server.py) call them the same way.
"""
import importlib

NAMES = ("f5_thai", "kokoro", "mms_thai")


def load(name):
    return importlib.import_module(f"engines.{name}")
