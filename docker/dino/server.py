#!/usr/bin/env python3
"""
The picture model (docker/dino): DINOv2 from Meta, brought over from AcadeSK's
tools/dino_v2. It turns a picture into a list of numbers that says how it
looks -- pictures that look alike get lists that point the same way -- which
the app keeps and compares (App\\Support\\Dino\\Dino).

POST /embed      {"images": ["<base64>", ...]} -> one vector, or why not, each
POST /attention  {"image": "<base64>"} -> where the model looks, drawn over the picture (the Lab)
GET  /healthz    the model and where it runs

The weights are in the image (Dockerfile), and it never reaches out: nothing
here fetches anything, and the hub is told it is offline.
"""

import base64
import binascii
import io
import os
from contextlib import asynccontextmanager

import numpy as np
import torch
import uvicorn
from fastapi import FastAPI, HTTPException
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel
from transformers import AutoImageProcessor, AutoModel

MODEL_ID = os.environ.get("DINO_MODEL", "facebook/dinov2-base")

# What a vector is made of, kept with the model's name: two vectors are only
# compared when both of these are the same (App\Support\Drive\PictureLooks)
MAKING = "cls+mean"

DEVICE = "cuda" if torch.cuda.is_available() and os.environ.get("DINO_DEVICE", "auto") != "cpu" else "cpu"

# More than this at once is sent again in parts by the app
MOST_AT_ONCE = 16

# A picture is made no bigger than this before the model sees it: it looks at
# 224 x 224 anyway, and a phone photo decoded whole is 50 MB of memory
LONGEST_SIDE = 1024

# The most 14 x 14 patches an attention map is drawn from. Its memory grows with the square of the
# patches: a 3000 x 600 picture at full detail took 5.4 GB of the GPU's 6 (2026-10-18), and Whisper shares it
MOST_PATCHES = 1024

# On the CPU, keep to a couple of cores: the machine runs much else
torch.set_num_threads(int(os.environ.get("DINO_THREADS", "2")))

processor = None
model = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global processor, model
    print(f"[dino] Loading {MODEL_ID} on {DEVICE} ...", flush=True)
    processor = AutoImageProcessor.from_pretrained(MODEL_ID)
    # "eager" attention, which can hand back its weights for /attention; the vectors come out the same
    model = AutoModel.from_pretrained(MODEL_ID, attn_implementation="eager").to(DEVICE)
    model.eval()
    print(f"[dino] Ready on {DEVICE}", flush=True)
    yield


app = FastAPI(title="dino", lifespan=lifespan)


class Pictures(BaseModel):
    images: list[str]


class Look(BaseModel):
    image: str


def let_go():
    """Hand the GPU back the memory a request took: PyTorch keeps it otherwise, and Whisper needs it."""
    if DEVICE == "cuda":
        torch.cuda.empty_cache()


def picture(b64: str) -> Image.Image:
    """The picture in `b64`, small enough to work on; ValueError when it is none."""
    try:
        img = Image.open(io.BytesIO(base64.b64decode(b64, validate=True)))
        img.seek(0)  # a GIF or an animated WebP: its first frame
        img.draft("RGB", (LONGEST_SIDE, LONGEST_SIDE))  # a JPEG decodes small, fast
        img = img.convert("RGB")
    except (binascii.Error, UnidentifiedImageError, OSError, Image.DecompressionBombError) as problem:
        raise ValueError(f"Not a picture this can read: {problem}") from problem

    img.thumbnail((LONGEST_SIDE, LONGEST_SIDE))

    return img


@app.get("/healthz")
def healthz():
    return {"ok": model is not None, "model": f"{MODEL_ID}:{MAKING}", "device": DEVICE, "dim": 2 * model.config.hidden_size if model else None}


@app.post("/embed")
def embed(req: Pictures):
    """
    Each picture's vector: the model's CLS token after its last layer beside
    the average of its patch tokens, each made unit length and the two then
    together, so how alike two pictures are is the dot product of theirs --
    the average of how alike their CLS tokens and their patches are (1 the
    same, near 0 nothing alike). The CLS token alone tells kinds of thing
    apart but scores two cats only ~0.35; the patches alone grade more
    evenly but score any two animals ~0.3. Measured on photos 2026-10-18:
    two cats 0.50-0.59, a cat and a dog 0.15-0.19, a pizza and either 0.05.
    One that can't be read says why, in its place, and the rest are still done.
    """
    if not req.images:
        return {"model": f"{MODEL_ID}:{MAKING}", "results": []}

    if len(req.images) > MOST_AT_ONCE:
        raise HTTPException(422, f"At most {MOST_AT_ONCE} pictures at once")

    results: list[dict] = [{} for _ in req.images]
    read: list[tuple[int, Image.Image]] = []

    for at, b64 in enumerate(req.images):
        try:
            read.append((at, picture(b64)))
        except ValueError as problem:
            results[at] = {"error": str(problem)}

    if read:
        inputs = processor(images=[img for _, img in read], return_tensors="pt").to(DEVICE)

        unit = torch.nn.functional.normalize

        with torch.inference_mode():
            out = model(**inputs)
            cls = unit(out.pooler_output.float(), dim=-1)
            patches = unit(out.last_hidden_state[:, 1:].float().mean(dim=1), dim=-1)
            vectors = unit(torch.cat([cls, patches], dim=-1), dim=-1).cpu()

        let_go()

        for (at, _), vector in zip(read, vectors):
            results[at] = {"vector": [round(x, 6) for x in vector.tolist()]}

    return {"model": f"{MODEL_ID}:{MAKING}", "dim": 2 * model.config.hidden_size, "results": results}


# The heat map's colours, cold to hot: dark blue, purple, orange, yellow
_STOPS = np.array([[13, 8, 135], [126, 3, 168], [204, 71, 120], [248, 149, 64], [240, 249, 33]], dtype=np.float32)


def heat(values: np.ndarray) -> np.ndarray:
    """0..1 values as RGB colours along _STOPS."""
    at = values * (len(_STOPS) - 1)
    low = np.clip(np.floor(at).astype(int), 0, len(_STOPS) - 2)
    part = (at - low)[..., None]

    return (_STOPS[low] * (1 - part) + _STOPS[low + 1] * part).astype(np.uint8)


def data_uri(img: Image.Image) -> str:
    out = io.BytesIO()
    img.save(out, "JPEG", quality=85)

    return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()


@app.post("/attention")
def attention(req: Look):
    """
    Where the model looks in a picture: how much its CLS token -- what the whole picture comes to --
    attends to each 14 x 14 patch in its last layer, averaged over its heads. The whole picture is
    looked at (no centre crop, unlike /embed), so the map lies over it as it is. Answers the picture
    with the map over it, the map alone, and how many patches across and down.
    """
    try:
        img = picture(req.image)
    except ValueError as problem:
        raise HTTPException(422, str(problem))

    # Small enough that it has at most MOST_PATCHES patches, its shape kept
    scale = min(1.0, (MOST_PATCHES * 14 * 14 / (img.width * img.height)) ** 0.5)
    sized = img.resize((max(14, int(img.width * scale) // 14 * 14), max(14, int(img.height * scale) // 14 * 14)), Image.BICUBIC)
    inputs = processor(images=sized, do_resize=False, do_center_crop=False, return_tensors="pt").to(DEVICE)
    _, _, height, width = inputs["pixel_values"].shape
    down, across = height // 14, width // 14

    with torch.inference_mode():
        last = model(**inputs, output_attentions=True).attentions[-1][0].float().mean(dim=0)
        seen = last[0, 1 : 1 + down * across].reshape(down, across).cpu().numpy()

    del inputs, last
    let_go()
    # The top of it stands out; a few patches the model parks attention on would wash the rest out
    seen = np.clip(seen / max(float(np.percentile(seen, 99)), 1e-8), 0, 1)
    shown = Image.fromarray(heat(seen)).resize(img.size, Image.BICUBIC)

    return {
        "over": data_uri(Image.blend(img, shown, 0.55)),
        "map": data_uri(shown),
        "grid": [across, down],
        "device": DEVICE,
    }


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 3000)), log_level="warning")
