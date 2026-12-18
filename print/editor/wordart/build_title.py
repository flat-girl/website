"""Render both storefront titles with the print editor's WordArt presets."""

import base64
from io import BytesIO
from pathlib import Path
import xml.etree.ElementTree as ET

from PIL import Image

from on_demand import STYLES, capture

WEB = Path(__file__).resolve().parents[3] / "web"
ET.register_namespace("", "http://www.w3.org/2000/svg")


def webp_url(art, title):
    png = base64.b64decode(art["src"].split(",", 1)[1])
    output = BytesIO()
    # Match each original lossless WebP encoder's compression settings.
    quality, method = (75, 4) if title == "flatspace" else (80, 6)
    with Image.open(BytesIO(png)) as image:
        image.save(output, "WEBP", lossless=True, quality=quality, method=method)
    return "data:image/webp;base64," + base64.b64encode(output.getvalue()).decode("ascii")


def render(title):
    source = WEB / "wordart" / f"{title}-title.svg"
    svg = ET.parse(source).getroot()
    layers = svg.findall(".//{*}image[@data-wordart]")
    if not layers:
        raise ValueError(f"No WordArt layers in {source.name}")
    requests = []
    for layer in layers:
        style = layer.attrib.pop("data-wordart")
        text = layer.attrib.pop("data-text", "")
        if style not in STYLES or not text.strip():
            raise ValueError(f"Invalid WordArt in {source.name}: {style!r}, {text!r}")
        requests.append((style, text))

    for layer, art in zip(layers, capture(requests), strict=True):
        layer.set("href", webp_url(art, title))
    result = ET.tostring(svg, encoding="unicode") + "\n"
    if title == "flatspace":
        result = result.replace(" />", "/>")
    return result


def build(title):
    destination = WEB / "app" / "assets" / "images" / f"{title}-title.svg"
    result = render(title)
    if destination.exists() and destination.read_text() == result:
        print(f"{destination.name} unchanged")
    else:
        destination.write_text(result)
        print(f"Updated {destination.relative_to(WEB.parent)}")


if __name__ == "__main__":
    build("flatspace")
    build("plush-blanket")
