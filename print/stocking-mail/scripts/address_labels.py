"""Write one address per Brother DK-1201 page in a single PDF print job."""
from contextlib import contextmanager
from unicodedata import normalize

from PIL import ImageFont
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

PAGE = (90 * mm, 29 * mm)
MARGIN_X, MARGIN_Y = 4 * mm, 3 * mm
PORTRAIT_X = 42 * mm
PORTRAIT_WIDTH, PORTRAIT_HEIGHT = 46 * mm, 23 * mm
# Lift the artwork to account for the white space above the hair.
PORTRAIT_CENTER_Y = PAGE[1] / 2 + 1.75 * mm


class AddressLabels:
    def __init__(self, canvas):
        self.canvas = canvas
        for filename in ('Arial.ttf', 'DejaVuSans.ttf'):
            try:
                path = ImageFont.truetype(filename, 12).path
                break
            except OSError:
                continue
        else:
            raise ValueError('Install Arial or DejaVu Sans to render labels.')
        self.font = TTFont('MailingAddress', path)
        pdfmetrics.registerFont(self.font)

    def add(self, lines, *, portrait=None):
        lines = [normalize('NFC', ' '.join(line.split())) for line in lines if line.strip()]
        if not lines or any(ord(c) not in self.font.face.charToGlyph for line in lines for c in line):
            raise ValueError('Address is empty or contains characters missing from the mailing font.')
        width, height = PAGE
        text_width = width - 2 * MARGIN_X
        if portrait is not None:
            text_width = PORTRAIT_X - MARGIN_X
        for size in range(14, 7, -1):
            leading = 1.2 * size
            ascent, descent = pdfmetrics.getAscentDescent(self.font.fontName, size)
            block = (len(lines) - 1) * leading + ascent - descent
            if (block <= height - 2 * MARGIN_Y and
                    max(self.font.stringWidth(line, size) for line in lines) <= text_width):
                break
        else:
            raise ValueError('Address exceeds the printable area. Review the address before printing.')
        text = self.canvas.beginText(MARGIN_X, (height + block) / 2 - ascent)
        text.setFont(self.font.fontName, size, leading=leading)
        for line in lines:
            text.textLine(line)
        self.canvas.drawText(text)
        if portrait is not None:
            self.canvas.drawImage(str(portrait), PORTRAIT_X, PORTRAIT_CENTER_Y - PORTRAIT_HEIGHT / 2,
                                  width=PORTRAIT_WIDTH, height=PORTRAIT_HEIGHT,
                                  preserveAspectRatio=True, anchor='c')
        self.canvas.showPage()


@contextmanager
def label_pdf(path):
    """Keep the document open for successive add(lines) calls and save on success."""
    canvas = Canvas(str(path), pagesize=PAGE, pageCompression=1)
    canvas.setTitle('DK-1201 address labels')
    yield AddressLabels(canvas)
    canvas.save()
