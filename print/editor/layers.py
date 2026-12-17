"""Render the layered sticker-pack design in unfolded card coordinates."""

import base64
from copy import deepcopy
import math
import re
import subprocess
import unicodedata
import xml.etree.ElementTree as ET


SVG = "{http://www.w3.org/2000/svg}"
HREF = "{http://www.w3.org/1999/xlink}href"
SVG_DATA = "data:image/svg+xml;base64,"


def blank_design(paper):
    return {"paper": paper, "gradient": None, "front": [], "back": []}


def number(obj, key, low, high):
    value = obj.get(key)
    if type(value) not in (int, float) or not low <= value <= high:
        raise ValueError(f"{key} must be between {low} and {high}.")
    return value


def color(value):
    if not isinstance(value, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        raise ValueError("Choose a six-digit hex color.")


def validate_image(layer):
    source = layer.get("src", "")
    if not isinstance(source, str) or not source.startswith(("data:image/png;base64,", "data:image/jpeg;base64,", SVG_DATA)):
        raise ValueError("Choose a PNG, JPEG, or SVG image.")
    header, encoded = source.split(",", 1)
    data = base64.b64decode(encoded, validate=True)
    if source.startswith(SVG_DATA):
        try:
            root = ET.fromstring(data)
        except (ET.ParseError, LookupError, ValueError) as exc:
            raise ValueError("The embedded SVG could not be read.") from exc
        if root.tag != SVG + "svg":
            raise ValueError("The image needs an SVG root element.")
    elif not data.startswith(b"\x89PNG\r\n\x1a\n" if "png" in header else b"\xff\xd8\xff"):
        raise ValueError("The embedded image has invalid data.")
    number(layer, "width", 1, 2000)
    number(layer, "pixelWidth", 1, 100000)
    number(layer, "pixelHeight", 1, 100000)
    crop = layer.get("crop")
    if not isinstance(crop, dict):
        raise ValueError("Missing image crop.")
    for edge in ("left", "right", "top", "bottom"):
        number(crop, edge, 0, 99)
    if crop["left"] + crop["right"] >= 100 or crop["top"] + crop["bottom"] >= 100:
        raise ValueError("Keep some of the image inside the crop.")


def validate(design, template, styles):
    if not isinstance(design, dict):
        raise ValueError("Choose a layered card design.")
    if design.get("template", template["id"]) != template["id"]:
        raise ValueError("Open this design in its matching print template.")
    color(design.get("paper"))
    grad = design.get("gradient")
    if grad is not None:
        if not isinstance(grad, dict) or not isinstance(grad.get("stops"), list) or len(grad["stops"]) < 2:
            raise ValueError("A gradient needs at least two color stops.")
        number(grad, "angle", -180, 180)
        for stop in grad["stops"]:
            if not isinstance(stop, dict):
                raise ValueError("Invalid gradient stop.")
            number(stop, "at", 0, 100)
            color(stop.get("color"))
    ids = set()
    for side in ("front", "back"):
        if not isinstance(design.get(side), list):
            raise ValueError("Choose a layered card design.")
        for layer in design[side]:
            if not isinstance(layer, dict):
                raise ValueError("Invalid layer.")
            key = layer.get("id")
            if not isinstance(key, str) or not re.fullmatch(r"[\w-]{1,80}", key) or key == "card" or key in ids:
                raise ValueError("Each layer needs its own ID.")
            ids.add(key)
            number(layer, "x", 0, template["width"])
            number(layer, "y", 0, template["faceHeight"])
            number(layer, "tilt", -180, 180)
            if layer.get("type") == "image":
                validate_image(layer)
            elif layer.get("type") == "text":
                text = layer.get("text")
                if not isinstance(text, str) or any(not c.isprintable() and c != "\n" for c in text):
                    raise ValueError("Use printable text and line breaks.")
                if layer.get("style") not in (*styles, "plain", "circular"):
                    raise ValueError("Choose a lettering style.")
                if layer["style"] == "circular":
                    number(layer, "radius", 0.01, max(template["width"], template["faceHeight"]))
                    number(layer, "arc", 1, 360)
                    if layer.get("direction") not in ("clockwise", "counterclockwise"):
                        raise ValueError("Choose a circular text direction.")
                color(layer.get("ink"))
                number(layer, "size", 4, 200)
            else:
                raise ValueError("Unknown layer type.")


def fill_paper(art, design, template):
    paper = art.find(f"{SVG}rect[@id='paper']")
    grad = design.get("gradient")
    if grad is None:
        paper.set("fill", design["paper"])
        return
    angle = math.radians(grad["angle"])
    dx, dy = math.cos(angle), math.sin(angle)
    cx, cy = template["width"] / 2, template["faceHeight"]
    radius = abs(dx)*cx + abs(dy)*cy
    defs = ET.SubElement(art, SVG + "defs")
    paint = ET.SubElement(defs, SVG + "linearGradient", id="card-gradient", gradientUnits="userSpaceOnUse",
                          x1=str(cx-dx*radius), y1=str(cy-dy*radius),
                          x2=str(cx+dx*radius), y2=str(cy+dy*radius))
    for stop in sorted(grad["stops"], key=lambda s: s["at"]):
        ET.SubElement(paint, SVG + "stop", {"offset": f"{stop['at']}%", "stop-color": stop["color"]})
    paper.set("fill", "url(#card-gradient)")


def draw_image(group, layer):
    w, h, crop = layer["pixelWidth"], layer["pixelHeight"], layer["crop"]
    cw = w * (100 - crop["left"] - crop["right"]) / 100
    ch = h * (100 - crop["top"] - crop["bottom"]) / 100
    width = layer["width"]
    height = width * ch / cw
    frame = ET.SubElement(group, SVG + "svg", x=str(-width/2), y=str(-height/2),
                          width=str(width), height=str(height), overflow="hidden",
                          viewBox=f"{w*crop['left']/100} {h*crop['top']/100} {cw} {ch}")
    ET.SubElement(frame, SVG + "image", {"width": str(w), "height": str(h), HREF: layer["src"]})


def printable_svg(art):
    """Expand embedded SVGs for Cairo, which rasterizes them inside image elements."""
    def is_svg_image(node):
        return node.tag == SVG + "image" and node.get(HREF, "").startswith(SVG_DATA)

    if not any(is_svg_image(node) for node in art.iter(SVG + "image")):
        return art
    art = deepcopy(art)
    for index, image in enumerate(node for node in art.iter(SVG + "image") if is_svg_image(node)):
        payload = base64.b64decode(image.attrib[HREF][len(SVG_DATA):], validate=True)
        # Render each source in isolation so its CSS cannot restyle the card.
        result = subprocess.run(
            ["rsvg-convert", "--format=svg", "--width", image.attrib["width"], "--height", image.attrib["height"]],
            input=payload, capture_output=True,
        )
        if result.returncode:
            raise ValueError("Could not render the embedded SVG for print.")
        vector = ET.fromstring(result.stdout)
        # Cairo generates local IDs for gradients, glyphs, clips and masks.
        ids = {n.attrib["id"]: f"import-{index}-{n.attrib['id']}" for n in vector.iter() if "id" in n.attrib}
        for node in vector.iter():
            if "id" in node.attrib:
                node.set("id", ids[node.attrib["id"]])
            for key, value in list(node.attrib.items()):
                if key in ("href", HREF) and value.startswith("#") and value[1:] in ids:
                    node.set(key, "#" + ids[value[1:]])
                elif "url(#" in value:
                    node.set(key, re.sub(r"url\(#([^)]+)\)", lambda m: f"url(#{ids[m[1]]})", value))
        del image.attrib[HREF]
        image.tag = SVG + "svg"
        image.set("viewBox", vector.attrib["viewBox"])
        image.extend(vector)
    return art


def draw_circular_text(group, layer, line, radius):
    # Explicit tangents work in both the browser preview and librsvg's PDF backend.
    letters = []
    for char in unicodedata.normalize("NFC", line):
        if letters and unicodedata.category(char).startswith("M"):
            letters[-1] += char
        else:
            letters.append(char)
    direction = 1 if layer["direction"] == "clockwise" else -1
    lettering = ET.SubElement(group, SVG + "g", {
        "font-family": "Arial, sans-serif", "font-size": str(layer["size"]),
        "text-anchor": "middle", "fill": layer["ink"],
    })
    for index, letter in enumerate(letters):
        if letter.isspace():
            continue
        angle = layer["arc"] * ((index + 0.5) / len(letters) - 0.5)
        radians = math.radians(angle)
        x = radius * math.sin(radians)
        y = -direction * radius * math.cos(radians)
        ET.SubElement(lettering, SVG + "text", {
            "transform": f"translate({x:.6f} {y:.6f}) rotate({direction * angle:.6f})",
            "y": str(layer["size"] * 0.34),
        }).text = letter


def apply_design(art, design, template, styles, draw_wordart):
    validate(design, template, styles)
    fill_paper(art, design, template)
    for side in ("front", "back"):
        panel = art.find(f"{SVG}g[@id='{side}']")
        frame = ET.SubElement(panel, SVG + "svg", width=str(template["width"]),
                              height=str(template["faceHeight"]), overflow="hidden")
        for layer in design[side]:
            group = ET.SubElement(frame, SVG + "g", {
                "data-layer": layer["id"],
                "transform": f"translate({layer['x']} {layer['y']}) rotate({layer['tilt']})",
            })
            if layer["type"] == "image":
                draw_image(group, layer)
            elif layer["style"] in ("plain", "circular"):
                lines = layer["text"].split("\n")
                spacing = layer["size"] * 1.2
                for index, line in enumerate(lines):
                    if layer["style"] == "circular":
                        ring = len(lines) - 1 - index if layer["direction"] == "clockwise" else index
                        draw_circular_text(group, layer, line, layer["radius"] + ring * spacing)
                    else:
                        baseline = layer["size"] * .34 + (index - (len(lines) - 1) / 2) * spacing
                        ET.SubElement(group, SVG + "text", {
                            "font-family": "Arial, sans-serif", "font-size": str(layer["size"]),
                            "text-anchor": "middle", "y": str(baseline), "fill": layer["ink"],
                        }).text = line
            else:
                draw_wordart(group, layer, template)
