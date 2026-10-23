"""Docling's layout model on its own (docling-layout-heron, an RT-DETR detector) finds the regions; Tesseract
reads each one. Loaded straight through transformers, as Docling itself loads it."""
from methods import kind, markdown_of, ocr_regions, reading_order, text_of

NAME = "Docling layout + Tesseract"
ABOUT = "IBM's Docling layout model (heron, RT-DETR) alone; each region it finds read by Tesseract."
REPO = "docling-project/docling-layout-heron"
_model = None


def read(image, pdf=None, lang="tha+eng"):
    global _model
    import torch
    from PIL import Image
    if _model is None:
        from transformers import AutoImageProcessor, AutoModelForObjectDetection
        _model = (AutoImageProcessor.from_pretrained(REPO), AutoModelForObjectDetection.from_pretrained(REPO).to("cuda").eval())
    proc, model = _model
    img = Image.open(image).convert("RGB")
    inputs = proc(images=img, return_tensors="pt").to("cuda")
    with torch.no_grad():
        out = model(**inputs)
    found = proc.post_process_object_detection(out, target_sizes=torch.tensor([img.size[::-1]]), threshold=0.4)[0]
    regions = []
    for box, label, score in zip(found["boxes"].tolist(), found["labels"].tolist(), found["scores"].tolist()):
        name = model.config.id2label[int(label)]
        regions.append({"kind": kind(name), "label": name, "box": box, "score": round(score, 3)})
    regions = reading_order(ocr_regions(image, regions, lang))
    return {"regions": regions, "text": text_of(regions), "markdown": markdown_of(regions), "tables": [], "notes": f"{len(regions)} regions"}
