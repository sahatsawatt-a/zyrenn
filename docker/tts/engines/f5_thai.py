"""F5-TTS Thai (VIZINTZOR's fine-tune of SWivid's F5-TTS on about 300 h of Thai and 40 h of English): speaks in
the voice of a short reference clip -- 2 to 8 seconds and the words said in it -- Thai, English, or both in one
sentence. What a voice of your own is trained from, later (#87)."""
import os

NAME = "F5-TTS Thai"
ABOUT = "Copies a voice from a few seconds of it; Thai, English and both mixed. VIZINTZOR's fine-tune of F5-TTS."
LANGS = ("th", "en", "mixed")
CKPT = os.environ.get("F5_THAI_CKPT", "/models/f5-thai/model_1000000.pt")
VOCAB = os.environ.get("F5_THAI_VOCAB", "/models/f5-thai/vocab.txt")
# Its arch is F5-TTS's first base (text padding unmasked); v1 loads it too but reads it a little worse
CONFIG = os.environ.get("F5_THAI_CONFIG", "F5TTS_Base")
STEPS = int(os.environ.get("F5_STEPS", "32"))
# How long to speak for. F5 itself scales the clip's length by the text's length in UTF-8 bytes, where a Thai letter
# is 3 and an English one 1 -- so with a Thai voice it gave English a third of the time it needs and the words were
# dropped (#83: English 68% wrong). "sounds" corrects its speed so the time follows what is said instead: a Thai letter that takes a beat (not the
# marks written above or below) once, an English letter or a digit LATIN of that. "bytes" is F5's own way.
DURATION = os.environ.get("F5_DURATION", "sounds")
_SILENT = set(chr(c) for c in [0x0E31, *range(0x0E34, 0x0E3B), *range(0x0E47, 0x0E4F)])
_model = None
_loaded = None


def speak(text, voice, lang="th", speed=1.0, seed=7):
    """voice: {"audio", "text"} -- a clip to copy -- and, for a voice learnt from recordings (#87), "ckpt": the
    weights it was taught, to speak with in place of the base model's."""
    global _model, _loaded
    ckpt = voice.get("ckpt") or CKPT
    if _model is None or _loaded != ckpt:
        from f5_tts.api import F5TTS
        _model = None
        _model = F5TTS(model=CONFIG, ckpt_file=ckpt, vocab_file=VOCAB, device="cuda")
        _loaded = ckpt
    wav, sr, _ = _model.infer(ref_file=voice["audio"], ref_text=voice["text"], gen_text=text, nfe_step=STEPS,
                              speed=_speed(voice, text, speed), seed=seed, remove_silence=False,
                              show_info=lambda *a: None, progress=None)
    return wav, sr


# An English letter goes by quicker than a Thai one. Measured on FLEURS (#83, English word errors): 0.6 gave 26%,
# 0.85 gave 15%, and Thai stayed at 18% either way
LATIN = float(os.environ.get("F5_LATIN_WEIGHT", "0.85"))


def _sounds(text):
    thai = sum(1 for ch in text if "\u0e01" <= ch <= "\u0e5b" and ch not in _SILENT)
    latin = sum(1 for ch in text if ch.isascii() and ch.isalnum())
    return thai + LATIN * latin + 0.5 * sum(1 for ch in text if ch in ",.;:!?")


def _speed(voice, text, speed):
    """The speed to hand F5 so its byte-count timing comes out as the sound count would: unchanged for Thai said
    in a Thai voice (both counts agree), slower -- more time -- for English and mixed. Not fix_duration: F5 cuts long
    text into pieces and gives that length to each one, so they ran long and said the clip's words again."""
    if DURATION != "sounds":
        return speed
    ref, gen = voice["text"], text
    by_bytes = len(gen.encode("utf-8")) / max(1, len(ref.encode("utf-8")))
    by_sounds = _sounds(gen) / max(1.0, _sounds(ref))
    return speed * by_bytes / max(0.01, by_sounds)
