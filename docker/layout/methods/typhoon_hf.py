"""Typhoon OCR 1.5 2B through transformers on the GPU, in fp16 (the RTX 2060 has no bf16), with the picture's
size held by the processor (max_pixels) -- where Ollama sizes its vision step for the largest picture and
falls back to the CPU on a 6 GB card. Same prompt and Markdown out as methods.typhoon."""
import os
import re

from methods.typhoon import PROMPT, plain

NAME = "Typhoon OCR 1.5 2B (GPU)"
ABOUT = "SCB 10X's Thai/English vision-language model, 2B, on the GPU through transformers."
REPO = os.environ.get("TYPHOON_OCR_REPO", "scb10x/typhoon-ocr1.5-2b")
MAX_SIDE = int(os.environ.get("TYPHOON_LONGEST", "1280"))
# The same few tokens this many times over, back to back (a blank form's empty rows, a line said again), ends the
# answer there, one copy kept -- left alone it runs to the 6144-token cap, up to half an hour on a page
LOOP_TIMES = int(os.environ.get("TYPHOON_LOOP_TIMES", "12"))
LOOP_LONGEST = 80
_model = None


def _loop_stop(start):
    import torch
    from transformers import StoppingCriteria

    class Loop(StoppingCriteria):
        cut = None

        def __call__(self, input_ids, scores, **kwargs):
            ids = input_ids[0, start:].tolist()
            for period in range(1, LOOP_LONGEST + 1):
                span = period * LOOP_TIMES
                if len(ids) < span:
                    break
                tail = ids[-span:]
                if tail == tail[-period:] * LOOP_TIMES:
                    self.cut = len(ids) - span + period
                    break
            return torch.full((input_ids.shape[0],), self.cut is not None, dtype=torch.bool, device=input_ids.device)

    return Loop()


def read(image, pdf=None, lang="tha+eng"):
    global _model
    import torch
    from PIL import Image
    if _model is None:
        from transformers import AutoModelForImageTextToText, AutoProcessor
        proc = AutoProcessor.from_pretrained(REPO)
        model = AutoModelForImageTextToText.from_pretrained(REPO, torch_dtype=torch.float16, attn_implementation="sdpa").to("cuda").eval()
        _model = (proc, model)
    proc, model = _model
    img = Image.open(image).convert("RGB")
    scale = MAX_SIDE / max(img.size)
    if scale < 1:
        img = img.resize((round(img.width * scale), round(img.height * scale)))
    messages = [{"role": "user", "content": [{"type": "image", "image": img}, {"type": "text", "text": PROMPT}]}]
    inputs = proc.apply_chat_template(messages, tokenize=True, add_generation_prompt=True, return_dict=True, return_tensors="pt").to("cuda")
    start = inputs["input_ids"].shape[1]
    loop = _loop_stop(start)
    with torch.no_grad():
        out = model.generate(**inputs, max_new_tokens=6144, do_sample=False, repetition_penalty=1.1, stopping_criteria=[loop])
    said = out[0][start:] if loop.cut is None else out[0][start:start + loop.cut]
    md = proc.decode(said, skip_special_tokens=True).strip()
    md = re.sub(r"^```(?:markdown)?\s*|\s*```$", "", md)
    peak = torch.cuda.max_memory_allocated() / 2**30
    return {"regions": [], "text": plain(md), "markdown": md, "tables": re.findall(r"<table.*?</table>", md, re.S),
            "notes": f"fp16 on the GPU, picture at most {MAX_SIDE} px, peak {peak:.1f} GB"
                     + (f", stopped a loop after {LOOP_TIMES} repeats" if loop.cut is not None else "")}
