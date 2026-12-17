#!/usr/bin/env python3
"""Generate a roll of Brother DK-1201 return labels."""

RETURN_ADDRESS = (
    "Flat Girl LLC",
    "777 SHADY LN",
    "STE 10",
    "Austin, TX 78702",
)

import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

from address_labels import label_pdf

OUTPUT = Path(__file__).resolve().parents[1] / "output"
PORTRAIT = Path(__file__).resolve().parents[1] / "assets" / "sarah-line-art.png"


def generate(count=400, address=RETURN_ADDRESS):
    if count < 1 or sum(bool(line.strip()) for line in address) < 3:
        raise ValueError("Use a positive count and at least three address lines.")
    OUTPUT.mkdir(mode=0o700, parents=True, exist_ok=True)
    filename = "return-address.pdf" if count == 400 else f"return-address-{count}.pdf"
    target = OUTPUT / filename
    with TemporaryDirectory(dir=OUTPUT) as staging:
        draft = Path(staging) / filename
        with label_pdf(draft) as labels:
            for _ in range(count):
                labels.add(address, portrait=PORTRAIT)
        draft.replace(target)
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, default=100)
    args = parser.parse_args()
    try:
        print(generate(args.count))
    except ValueError as error:
        parser.error(str(error))
