"""Typhoon OCR 1.5 (SCB 10X): a vision-language model reads the whole page and writes it as Markdown, tables as
HTML, figures as <figure>. Through Ollama (scb10x/typhoon-ocr1.5-3b, Qwen2.5-VL 3.8B, Q4_K_M), with the prompt
its model card says it needs. No boxes: it gives the page's words, not where they are.
"""
import base64
import json
import os
import re
import urllib.request

NAME = "Typhoon OCR 1.5"
ABOUT = "SCB 10X's Thai/English vision-language model: page picture to Markdown, tables as HTML."
MODEL = os.environ.get("TYPHOON_OCR_MODEL", "scb10x/typhoon-ocr1.5-3b")
OLLAMA = os.environ.get("OLLAMA_URL", "http://ollama:11434")

# From the model card (scb10x/typhoon-ocr1.5-2b): it works only with this prompt
PROMPT = """Extract all text from the image.

Instructions:
- Only return the clean Markdown.
- Do not include any explanation or extra text.
- You must include all information on the page.

Formatting Rules:
- Tables: Render tables using <table>...</table> in clean HTML format.
- Equations: Render equations using LaTeX syntax with inline ($...$) and block ($$...$$).
- Images/Charts/Diagrams: Wrap any clearly defined visual areas (e.g. charts, diagrams, pictures) in:

<figure>
Describe the image's main elements (people, objects, text), note any contextual clues (place, event, culture), mention visible text and its meaning, provide deeper analysis when relevant (especially for financial charts, graphs, or documents), comment on style or architecture if relevant, then give a concise overall summary. Describe in Thai.
</figure>

- Page Numbers: Wrap page numbers in <page_number>...</page_number> (e.g., <page_number>14</page_number>).
- Checkboxes: Use ☐ for unchecked and ☑ for checked boxes."""

# The model card trains at 1800 px on the long side, but Qwen2.5-VL's vision step grows fast with the picture:
# at 1800 it wanted 7.35 GB of a 6 GB card and Ollama fell back to the CPU (10.5 GB of RAM, then killed).
# Smaller fits; how much smaller is measured in #86.
LONGEST = int(os.environ.get("TYPHOON_LONGEST", "1280"))


def picture(image):
    from PIL import Image
    import io
    with Image.open(image) as img:
        img = img.convert("RGB")
        scale = LONGEST / max(img.size)
        if scale < 1:
            img = img.resize((round(img.width * scale), round(img.height * scale)))
        buf = io.BytesIO()
        img.save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode()


def plain(markdown):
    """The words alone: tables' cells one to a line, figures' descriptions and page numbers left out."""
    text = re.sub(r"<figure>.*?</figure>", "", markdown, flags=re.S)
    text = re.sub(r"<page_number>.*?</page_number>", "", text, flags=re.S)
    text = re.sub(r"</t[dh]>", "\n", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"^#+\s*", "", text, flags=re.M)
    text = re.sub(r"[*_`]{1,3}", "", text)
    return re.sub(r"\n{2,}", "\n", text).strip()


def read(image, pdf=None, lang="tha+eng"):
    body = json.dumps({"model": MODEL, "stream": False, "keep_alive": "10m",
                       "options": {"temperature": 0.1, "top_p": 0.6, "repeat_penalty": 1.1, "num_predict": 6144, "num_ctx": 12288, "num_gpu": 99},
                       "messages": [{"role": "user", "content": PROMPT, "images": [picture(image)]}]}).encode()
    req = urllib.request.Request(f"{OLLAMA}/api/chat", body, {"Content-Type": "application/json"})
    answer = json.load(urllib.request.urlopen(req, timeout=900))
    md = answer["message"]["content"].strip()
    md = re.sub(r"^```(?:markdown)?\s*|\s*```$", "", md)
    return {"regions": [], "text": plain(md), "markdown": md, "tables": re.findall(r"<table.*?</table>", md, re.S),
            "notes": f"{answer.get('eval_count', 0)} tokens written"}
