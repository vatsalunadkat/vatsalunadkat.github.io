"""Make the files the CV reader serves, from a PDF.

    uv run --with pymupdf --with pillow python tools/cv.py <cv.pdf> <src-dir>
    uv run --with pymupdf --with pillow python tools/cv.py --placeholder <src-dir>

Writes <src-dir>/cv/page-N.webp (one picture per page), <src-dir>/cv/vatsal-unadkat-cv.pdf (the file the Download button gives)
and <src-dir>/cv.data.js (the text of each page, for screen readers, the picture sizes, and the links of the PDF as boxes over the picture).
With --placeholder it writes a marked stand-in instead, which is what the repository carries until the owner has approved his real
CV: the real files never go through git before that.
"""
import io
import json
import shutil
import sys
from pathlib import Path

import pymupdf
from PIL import Image

PDF_NAME = 'vatsal-unadkat-cv.pdf'
WIDTH = 1500  # px across a page: sharp when the reader zooms to 200 percent on a phone


def placeholder_pdf(path):
    doc = pymupdf.open()
    page = doc.new_page(width=612, height=792)
    page.insert_text((72, 110), 'Placeholder', fontsize=30, fontname='helv')
    page.insert_text((72, 150), 'The CV is shown here once it has been approved for the site.', fontsize=12, fontname='helv')
    page.insert_text((72, 172), 'Until then this page stands in for it.', fontsize=12, fontname='helv')
    doc.set_metadata({'title': 'CV placeholder'})
    doc.save(path)


def main(argv):
    placeholder = argv[:1] == ['--placeholder']
    args = argv[1:] if placeholder else argv
    if len(args) != (1 if placeholder else 2):
        sys.exit(__doc__)
    src = Path(args[-1])
    out = src / 'cv'
    out.mkdir(parents=True, exist_ok=True)
    pdf = out / PDF_NAME
    if placeholder:
        placeholder_pdf(pdf)
    else:
        shutil.copyfile(args[0], pdf)
    doc = pymupdf.open(pdf)
    pages = []
    for i, page in enumerate(doc, 1):
        scale = WIDTH / page.rect.width
        pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
        img = Image.open(io.BytesIO(pix.tobytes('png'))).convert('RGB')
        img.save(out / f'page-{i}.webp', 'WEBP', quality=84, method=6)
        text = ' '.join(page.get_text().split()) if not placeholder else 'Placeholder. The CV is shown here once it has been approved for the site.'
        # The PDF's own links, as boxes over the picture (fractions of the page: x, y, w, h), so that a link in the picture is a link.
        links = [{'x': round(l['from'].x0 / page.rect.width, 4), 'y': round(l['from'].y0 / page.rect.height, 4),
                  'w': round(l['from'].width / page.rect.width, 4), 'h': round(l['from'].height / page.rect.height, 4), 'uri': l['uri']}
                 for l in page.get_links() if l.get('kind') == pymupdf.LINK_URI]
        pages.append({'src': f'cv/page-{i}.webp', 'w': img.width, 'h': img.height, 'text': text, 'links': links})
    data = {'placeholder': placeholder, 'file': f'cv/{PDF_NAME}', 'name': PDF_NAME, 'pages': pages}
    (src / 'cv.data.js').write_text(
        '// Written by tools/cv.py: the pages of the CV as pictures (files in src/cv/, copied to dist/cv/ by the build) and their text.\n'
        '// `placeholder` is true until the owner has approved his real CV; it is never edited by hand.\n'
        f'export const CV = {json.dumps(data, indent=2, ensure_ascii=False)};\n')
    print(f'{len(pages)} page(s), {sum(f.stat().st_size for f in out.iterdir()) // 1024} KB in {out}')


if __name__ == '__main__':
    main(sys.argv[1:])
