"""ToastyMallows' gallery in its published order and a print-resolution PNG adapter."""

from functools import lru_cache
import json
from pathlib import Path
import subprocess
import xml.etree.ElementTree as ET

RENDERER = Path(__file__).with_name("render-wordart.cjs")
(OUTLINE, UP, ARC, SQUEEZE, INVERTED_ARC, BASIC_STACK,
 ITALIC_OUTLINE, SLATE, MAUVE, GRAYDIENT, RED_BLUE, BROWN_STACK,
 RADIAL, PURPLE, GREEN_MARBLE, RAINBOW, AQUA, TEXTURE_STACK,
 PAPER_BAG, SUNSET, TILT, BLUES, YELLOW_DASH, GREEN_STACK,
 CHROME, MARBLE_SLAB, GRAY_BLOCK, SUPERHERO, HORIZON, STACK_3D) = STYLES = (
    "outline", "up", "arc", "squeeze", "inverted-arc", "basic-stack",
    "italic-outline", "slate", "mauve", "graydient", "red-blue", "brown-stack",
    "radial", "purple", "green-marble", "rainbow", "aqua", "texture-stack",
    "paper-bag", "sunset", "tilt", "blues", "yellow-dash", "green-stack",
    "chrome", "marble-slab", "gray-block", "superhero", "horizon", "stack-3d",
)


def capture(requests):
    payload = "".join(json.dumps({"style": style, "text": text}) + "\n" for style, text in requests)
    result = subprocess.run(["node", str(RENDERER)], input=payload, capture_output=True, text=True)
    if result.returncode:
        raise ValueError(result.stderr.strip() or "WordArt capture failed.")
    return [json.loads(line) for line in result.stdout.splitlines()]


@lru_cache(maxsize=24)
def lettering(style, lines):
    return dict(zip(lines, capture((style, line) for line in lines)))


def draw(panel, face, template):
    lines = [line.strip() for line in face["text"].split("\n")]
    if not any(lines):
        return
    artwork = lettering(face["style"], tuple(dict.fromkeys(line for line in lines if line)))
    # Use one type size for the whole block, including rows with different capture scales.
    widest = max(art["width"] / art["nominalSize"] for art in artwork.values())
    tallest = max(art["height"] / art["nominalSize"] for art in artwork.values())
    pitch = max(1.2, tallest + .12)
    block_height = tallest + (len(lines) - 1) * pitch
    size = min(face["size"], (template["width"] - 6) / widest, (template["faceHeight"] - 3) / block_height)
    for index, line in enumerate(lines):
        if not line:
            continue
        art = artwork[line]
        scale = size / art["nominalSize"]
        width, height = art["width"] * scale, art["height"] * scale
        y = (index - (len(lines) - 1) / 2) * pitch * size
        ET.SubElement(panel, "{http://www.w3.org/2000/svg}image", {
            "x": str(-width/2), "y": str(y - height/2), "width": str(width), "height": str(height),
            "{http://www.w3.org/1999/xlink}href": art["src"],
        })
