"""Build the local WordArt thumbnails used by the editor's gallery."""

import base64
from io import BytesIO
from pathlib import Path

from PIL import Image

from on_demand import STYLES, capture


def main():
    samples = Path(__file__).resolve().parents[1] / ".samples"
    samples.mkdir(exist_ok=True)
    for style, art in zip(STYLES, capture((style, "Sticker Pack") for style in STYLES)):
        data = base64.b64decode(art["src"].split(",", 1)[1])
        with Image.open(BytesIO(data)) as image:
            image.thumbnail((232, 88), Image.Resampling.LANCZOS)
            image.save(samples / f"{style}.png")


if __name__ == "__main__":
    main()
