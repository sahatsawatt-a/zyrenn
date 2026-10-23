"""MMS-TTS Thai (Meta's VITS, CC-BY-NC) and VIZINTZOR's fine-tunes of it: one fixed voice each, Thai letters
only -- English words are dropped unless spelt in Thai. Kept as the cheap Thai-only fallback to measure against."""
import numpy as np

NAME = "MMS-TTS Thai"
ABOUT = "Meta's VITS for Thai, or VIZINTZOR's fine-tunes: one fixed voice, Thai letters only, non-commercial."
LANGS = ("th",)
VOICES = ("facebook/mms-tts-tha", "VIZINTZOR/MMS-TTS-THAI-FEMALEV2", "VIZINTZOR/MMS-TTS-THAI-MALEV2")
_models = {}


def speak(text, voice="VIZINTZOR/MMS-TTS-THAI-FEMALEV2", lang="th", seed=7):
    import torch
    from transformers import VitsModel, VitsTokenizer, set_seed
    if voice not in _models:
        _models.clear()
        _models[voice] = (VitsTokenizer.from_pretrained(voice), VitsModel.from_pretrained(voice).to("cuda").eval())
    tok, model = _models[voice]
    set_seed(seed)
    inputs = tok(text=text, return_tensors="pt").to("cuda")
    with torch.no_grad():
        wav = model(**inputs).waveform[0].float().cpu().numpy()
    return wav.astype(np.float32), model.config.sampling_rate
