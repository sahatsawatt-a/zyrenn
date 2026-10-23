"""DocLayout-YOLO (OpenDataLab, trained on DocStructBench) finds the regions; Tesseract reads each one."""
from methods import kind, markdown_of, ocr_regions, reading_order, text_of

NAME = "DocLayout-YOLO + Tesseract"
ABOUT = "OpenDataLab's DocLayout-YOLO layout detector; each region it finds read by Tesseract."
_model = None


def read(image, pdf=None, lang="tha+eng"):
    global _model
    if _model is None:
        from doclayout_yolo import YOLOv10
        from huggingface_hub import hf_hub_download
        _model = YOLOv10(hf_hub_download("juliozhao/DocLayout-YOLO-DocStructBench", "doclayout_yolo_docstructbench_imgsz1024.pt"))
    det = _model.predict(image, imgsz=1024, conf=0.2, device="cuda:0", verbose=False)[0]
    names = det.names
    regions = []
    for box, cls, conf in zip(det.boxes.xyxy.tolist(), det.boxes.cls.tolist(), det.boxes.conf.tolist()):
        label = names[int(cls)]
        if label == "abandon":
            label = "footer"
        regions.append({"kind": kind(label), "label": names[int(cls)], "box": box, "score": round(conf, 3)})
    regions = reading_order(ocr_regions(image, regions, lang))
    return {"regions": regions, "text": text_of(regions), "markdown": markdown_of(regions), "tables": [], "notes": f"{len(regions)} regions"}
