"""Discover folded header templates, open the print editor and render PDFs."""

import argparse
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET

import layers
from presets import PAPER_COLOR, TEXT_INK, TEXT_SIZE
from wordart.on_demand import STYLES, draw as draw_wordart

PRINT = Path(__file__).resolve().parents[1]
SVG = "http://www.w3.org/2000/svg"
XLINK = "http://www.w3.org/1999/xlink"
HREF = f"{{{XLINK}}}href"
ET.register_namespace("", SVG)
ET.register_namespace("xlink", XLINK)


def read_template(path):
    manifest = json.loads(path.read_text())
    if not isinstance(manifest, dict) or not isinstance(manifest.get("name"), str) or not manifest["name"].strip():
        raise ValueError("expected a template name")
    unit = manifest.get("unit")
    if unit not in ("cm", "in") or manifest.get("sheet") not in ("letter-four-up", "actual-size"):
        raise ValueError("expected cm or in and a supported sheet layout")
    filename = manifest.get("filename")
    if not isinstance(filename, str) or not re.fullmatch(r"[a-zA-Z0-9_-]+", filename):
        raise ValueError("expected a filename stem")
    for key in ("width", "faceHeight"):
        value = manifest.get(key)
        if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
            raise ValueError(f"expected a positive {key}")
    units = 100 if unit == "in" else 100 / 2.54
    return {**manifest, "id": path.parent.name,
            "width": round(manifest["width"] * units, 9),
            "faceHeight": round(manifest["faceHeight"] * units, 9),
            "unitsPerInch": 100, "unitsPerDisplayUnit": units,
            "textInk": TEXT_INK, "textSize": TEXT_SIZE}


def blank_card(template):
    width, half = template["width"], template["faceHeight"]
    unit, scale = template["unit"], template["unitsPerDisplayUnit"]
    art = ET.parse(Path(__file__).with_name("header.svg")).getroot()
    w, h, fold = f"{width:.12g}", f"{2*half:.12g}", f"{half:.12g}"
    art.set("width", f"{width/scale:g}{unit}")
    art.set("height", f"{2*half/scale:g}{unit}")
    art.set("viewBox", f"0 0 {w} {h}")
    art.find(".//*[@id='paper']").attrib.update(width=w, height=h)
    art.find(".//*[@id='back']").set("transform", f"translate({w} {fold}) rotate(180)")
    art.find(".//*[@id='front']").set("transform", f"translate(0 {fold})")
    art.find(".//*[@id='fold']").set("d", f"M0 {fold}H{w}")
    art.find(f"{{{SVG}}}title").text = template["name"]
    return art


def letter_sheet(artwork, template):
    # Use inch coordinates for page layout. The SVG viewBox scales the art.
    width = template["width"] / template["unitsPerInch"]
    height = 2 * template["faceHeight"] / template["unitsPerInch"]
    page_w, page_h, gap = 11, 8.5, 0.5
    left = (page_w - 2 * width - gap) / 2
    top = (page_h - 2 * height - gap) / 2
    bleed = 0.125
    if min(left, top) < bleed + 0.14:
        raise ValueError("Four cards need at least a quarter inch of outer margin on Letter.")

    sheet = ET.Element(f"{{{SVG}}}svg", width="11in", height="8.5in", viewBox="0 0 11 8.5")
    defs = ET.SubElement(sheet, "defs")
    symbol = ET.SubElement(defs, "symbol", id="card", viewBox=artwork.attrib["viewBox"])
    symbol.extend(artwork)
    paper = artwork.find(f"{{{SVG}}}rect[@id='paper']")
    for y in (top, top + height + gap):
        for x in (left, left + width + gap):
            if paper is not None:
                # Keep the gradient in the same coordinate system on both sides of trim.
                scale_x, scale_y = width / template["width"], height / (2 * template["faceHeight"])
                surround = ET.SubElement(sheet, "g", transform=f"translate({x} {y}) scale({scale_x} {scale_y})")
                ET.SubElement(surround, "rect", {
                    "x": str(-bleed / scale_x), "y": str(-bleed / scale_y),
                    "width": str(template["width"] + 2 * bleed / scale_x), "height": str(2 * template["faceHeight"] + 2 * bleed / scale_y),
                    "fill": paper.get("fill", "white"),
                })
            ET.SubElement(sheet, "use", {
                HREF: "#card", "x": str(x), "y": str(y), "width": str(width), "height": str(height),
            })
            marks = []
            for edge_x, dx in ((x, -1), (x + width, 1)):
                for edge_y, dy in ((y, -1), (y + height, 1)):
                    marks.append(f"M {edge_x + dx * (bleed + .02)} {edge_y} h {dx * .08}")
                    marks.append(f"M {edge_x} {edge_y + dy * (bleed + .02)} v {dy * .08}")
                marks.append(f"M {edge_x + dx * (bleed + .02)} {y + height / 2} h {dx * .08}")
            ET.SubElement(sheet, "path", {
                "d": " ".join(marks), "fill": "none", "stroke": "#606060", "stroke-width": ".006",
            })
    return sheet


def pdf_bytes(svg):
    return subprocess.run(
        ["rsvg-convert", "--format", "pdf"],
        input=ET.tostring(layers.printable_svg(svg), encoding="utf-8"),
        stdout=subprocess.PIPE,
        check=True,
        env={**os.environ, "SOURCE_DATE_EPOCH": "0"},
    ).stdout


def card(template, design, *, guides):
    artwork = blank_card(template)
    layers.apply_design(artwork, design, template, STYLES, draw_wordart)
    if not guides:
        artwork.remove(artwork.find(f"{{{SVG}}}g[@id='debug-guides']"))
    return artwork


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", nargs="?", help="template folder name")
    parser.add_argument("--list", action="store_true", help="list available print templates")
    parser.add_argument("--design", type=Path, help="design JSON saved by the editor")
    parser.add_argument("--output", type=Path, help="PDF destination directory")
    parser.add_argument("--edit", action="store_true", help="open the local print editor")
    args = parser.parse_args()
    jobs = {}
    for path in sorted(PRINT.glob("*/manifest.json")):
        try:
            jobs[path.parent.name] = read_template(path)
        except (ValueError, OSError) as exc:
            print(f"Skipping {path.parent.name}: {exc}", file=sys.stderr)
    if not jobs:
        parser.error("no valid templates found in print/")
    if args.list or not args.job:
        for index, (key, template) in enumerate(jobs.items(), 1):
            print(f"{index}. {key} — {template['name']}")
        if args.list:
            return
        if not sys.stdin.isatty():
            parser.error("pass a template folder name to select it")
        answer = input("Choose a template by number or name: ").strip()
        args.job = dict(enumerate(jobs, 1)).get(int(answer)) if answer.isdecimal() else answer
    if args.job not in jobs:
        parser.error(f"choose a template from: {', '.join(jobs)}")
    template = jobs[args.job]
    design = layers.blank_design(PAPER_COLOR)
    if args.design:
        try:
            design = json.loads(args.design.read_text())
            layers.validate(design, template, STYLES)
        except (ValueError, OSError) as exc:
            parser.error(str(exc))
    if not shutil.which("rsvg-convert"):
        parser.error("install librsvg to render print PDFs")
    imposed = template["sheet"] == "letter-four-up"

    if args.edit:
        from editor_server import serve

        def preview(settings):
            return ET.tostring(card(template, settings, guides=True), encoding="utf-8")

        def sheet(settings):
            artwork = card(template, settings, guides=False)
            return pdf_bytes(letter_sheet(artwork, template) if imposed else artwork)

        serve(design, preview, sheet, template, STYLES)
        return

    output = args.output or PRINT / args.job / "output"
    output.mkdir(exist_ok=True, parents=True)
    for debug in (True, False):
        artwork = card(template, design, guides=debug)
        pages = {template["filename"]: artwork}
        if imposed:
            pages[template["filename"] + "-letter"] = letter_sheet(artwork, template)
        for name, svg in pages.items():
            path = output / (name + (".debug.pdf" if debug else ".pdf"))
            path.write_bytes(pdf_bytes(svg))
            print(path)


if __name__ == "__main__":
    main()
