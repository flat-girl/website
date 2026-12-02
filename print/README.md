# Header card editor

From the repository root, run `./print/OpenEditor.sh` and choose a template. Each job folder holds its manifest, editable JSON, and print-ready PDF.

1. Choose **Front** or **Back** and use **Add text** or **Add image**. You can also drop an SVG, PNG, JPEG, or WebP directly onto either face. Use self-contained SVGs with any linked artwork embedded.
2. Click a layer to edit it. Drag to move it or enter X and Y in the template’s units from the top-left of the upright face. Rotation is in degrees. The selection menu also reaches layers hidden beneath other objects.
3. For text, choose plain lettering, circular text, or a WordArt preset. Circular text has an adjustable radius, arc in degrees, and reading direction. For images, set width or height to resize proportionally and crop each edge by percentage. **Reset crop** restores the full image.
4. Click the paper or **Card background** for a solid color or a linear gradient. Each stop has its own color and percentage position. Set the angle to rotate the gradient across the entire flat card.
5. **Save design** downloads JSON with its images embedded. **Open design** restores the layers. **Download print PDF** downloads one unfolded card at its finished dimensions.

## Lettering and color

The editor draws headlines with the CSS from ToastyMallows’ WordArt on Demand, which uses Ari Rizzitano’s css3wordart. Starting from a white card, choose a tile to apply its lettering, colors, and shadows. The background extends to the edges of the PDF page. The upstream CSS gives gallery positions 3, 4, and 5 simplified shapes. [Pinned upstream stylesheet](https://github.com/ToastyMallows/wordart-on-demand/blob/c5834d682a186c24e42637d7e8b88132d5fb8b2b/css/style.css)

Reference the gallery by name in Python with constants such as `on_demand.RAINBOW`, `on_demand.SUPERHERO`, and `on_demand.HORIZON`. Their values are the style names used in saved JSON. The background default is `PAPER_COLOR`. [Gallery constants](editor/wordart/on_demand.py) · [Card defaults](editor/presets.py)

### Fresh Mac setup

Use the repository’s Node version, its web dev dependencies (`npm ci --prefix web`), Google Chrome, Python 3.9+, and librsvg (`brew install librsvg`). Run this once from the repository root to cache the pinned CSS and font and build the local gallery thumbnails. The editor subsequently renders offline. It uses the existing Playwright installation to capture transparent PNGs.

```sh
print/editor/wordart/setup-wordart.sh
uv run --locked --project tools python print/editor/wordart/build_thumbnails.py
```

## Rebuild a PDF

Run the shared generator from the repository root with the template folder name and its saved design. It writes clean and fold-guide PDFs to that job’s ignored `output/` folder.

```sh
python3 print/editor/print_job.py sticker-pack --design print/sticker-pack/header_card-sticker_pack.json
python3 print/editor/print_job.py plush-blanket --design print/plush-blanket/header_card-plush_blanket.json
```
