"""Make the files the CV reader serves, from a PDF.

    uv run --with pymupdf --with pillow python tools/cv.py <cv.pdf> <src-dir>
    uv run --with pymupdf --with pillow python tools/cv.py --placeholder <src-dir>

Writes <src-dir>/cv/page-N.webp (one picture per page), <src-dir>/cv/vatsal-unadkat-cv.pdf (the file the Download button gives)
and <src-dir>/cv.data.js (the text of each page, for screen readers, the picture sizes, and the links of the PDF as boxes over the picture).
With --placeholder it writes a marked stand-in instead, which the tests of this tool use; the repository carries the owner's real CV (approved
2026-12-19, made from docs/cv/main.tex, which holds no e-mail address and no phone number).
To look at a CV before it goes in, run it into a copy of src/ outside the repository (a scratch folder).
It never deletes: if <src-dir>/cv holds a file it did not write (a page of an earlier, longer CV; a Finder's .DS_Store does not count),
it stops and names the file, which is for the owner or the session to move to the trash.
Pages it cannot place links on (rotated, or with a crop box smaller than the page) stop it too, rather than put a link in the wrong place.
A run that stops has written nothing: it reads, checks and renders everything first, and only then writes the files.
"""
import io
import json
import re
import sys
from pathlib import Path

import pymupdf
from PIL import Image

PDF_NAME = 'vatsal-unadkat-cv.pdf'
WIDTH = 1500  # px across a page: sharp when the reader zooms to 200 percent on a phone
SITE = 'https://vatsalunadkat.github.io/'
PLACEHOLDER_LINK = pymupdf.Rect(72, 198, 212, 214)  # pt on a 612 x 792 page: where the placeholder's one link sits (tests/cvtool.mjs checks the box against it)
LINK_OK = re.compile(r'^(https?:|mailto:)', re.I)  # the reader draws web and mail links only


def placeholder_pdf(doc):
    # Two pages, and one link (to the site itself) on the first, so that the reader's page count and link boxes are exercised by the tests.
    page = doc.new_page(width=612, height=792)
    page.insert_text((72, 110), 'Placeholder', fontsize=30, fontname='helv')
    page.insert_text((72, 150), 'The CV is shown here once it has been approved for the site.', fontsize=12, fontname='helv')
    page.insert_text((72, 172), 'Until then these pages stand in for it.', fontsize=12, fontname='helv')
    page.insert_text((72, 210), 'vatsalunadkat.github.io', fontsize=12, fontname='helv', color=(0.1, 0.2, 0.63))
    page.insert_link({'kind': pymupdf.LINK_URI, 'from': PLACEHOLDER_LINK, 'uri': SITE})
    page = doc.new_page(width=612, height=792)
    page.insert_text((72, 110), 'Placeholder, page 2', fontsize=30, fontname='helv')
    page.insert_text((72, 150), 'A second page, so that the reader shows which page is on screen.', fontsize=12, fontname='helv')
    doc.set_metadata({'title': 'CV placeholder'})


def blocks(page):
    """The page's text as blocks, [kind, text] or [kind, text, aside], for a reader that sets it to a phone's width: h1 (the name),
    h2 (a section), title (bold), sub (italic), li (a bullet) and p. The aside is what stands at the right of the same line (a date)."""
    lines = [l for b in page.get_text('dict')['blocks'] for l in b.get('lines', []) if ''.join(s['text'] for s in l['spans']).strip()]
    out, last = [], None  # last: (left edge, baseline bottom, height) of the line before
    for line in lines:
        spans = line['spans']
        text = ' '.join(''.join(s['text'] for s in spans).split())
        x0, _, _, y1 = line['bbox']
        size, font = spans[0]['size'], spans[0]['font']
        bold = all(s['flags'] & 16 for s in spans)
        italic = all(s['flags'] & 2 for s in spans)
        if last and abs(y1 - last[1]) < 2 and x0 > page.rect.width / 2:
            # A bullet has no aside, and a line has one: anything more joins the words before it, so that nothing is lost.
            if out[-1][0] != 'li' and len(out[-1]) == 2:
                out[-1].append(text)
            else:
                out[-1][-1] += ' ' + text
            continue
        kind = 'h1' if size > 16 else 'h2' if size > 11.5 else 'title' if bold else 'sub' if italic else 'p'
        if text.startswith('\u2022'):
            out.append(['li', text[1:].strip()])
        elif out and last and kind == 'p' and y1 - last[1] < size * 1.35 and (
                (out[-1][0] == 'li' and x0 > last[0] - 1) or (out[-1][0] == 'p' and abs(x0 - last[0]) < 2 and len(out[-1]) == 2)):
            out[-1][1] += ' ' + text
        else:
            out.append([kind, text])
        last = (x0, y1, font)
    return out


def main(argv):
    placeholder = argv[:1] == ['--placeholder']
    args = argv[1:] if placeholder else argv
    if len(args) != (1 if placeholder else 2):
        sys.exit(__doc__)
    src = Path(args[-1])
    out = src / 'cv'
    if placeholder:
        doc = pymupdf.open()
        placeholder_pdf(doc)
        raw = doc.tobytes()
    else:
        raw = Path(args[0]).read_bytes()
    doc = pymupdf.open(stream=raw, filetype='pdf')
    pages = []
    pictures = []
    for i, page in enumerate(doc, 1):
        if page.rotation or page.cropbox != page.mediabox:
            sys.exit(f'page {i} is rotated or cropped: its links would land in the wrong place, so this tool does not handle it')
        scale = WIDTH / page.rect.width
        pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
        img = Image.open(io.BytesIO(pix.tobytes('png'))).convert('RGB')
        picture = io.BytesIO()
        img.save(picture, 'WEBP', quality=84, method=6)
        pictures.append(picture.getvalue())
        text = ' '.join(page.get_text().split())
        # The PDF's own links, as boxes over the picture (fractions of the page: x, y, w, h), so that a link in the picture is a link.
        links = [{'x': round(l['from'].x0 / page.rect.width, 4), 'y': round(l['from'].y0 / page.rect.height, 4),
                  'w': round(l['from'].width / page.rect.width, 4), 'h': round(l['from'].height / page.rect.height, 4), 'uri': l['uri']}
                 for l in page.get_links() if l.get('kind') == pymupdf.LINK_URI and LINK_OK.match(l['uri'])]
        for l in page.get_links():
            if l.get('kind') == pymupdf.LINK_URI and not LINK_OK.match(l['uri']):
                print(f"page {i}: left out a link that is not a web or mail address: {l['uri'][:40]}", file=sys.stderr)
        pages.append({'src': f'cv/page-{i}.webp', 'w': img.width, 'h': img.height, 'text': text, 'blocks': blocks(page), 'links': links})
    written = {PDF_NAME, *(f'page-{i}.webp' for i in range(1, len(pages) + 1))}
    stale = sorted(f.name for f in out.iterdir() if f.name not in written and f.name != '.DS_Store') if out.is_dir() else []
    if stale:
        sys.exit(f'{out} holds files this run did not write: {", ".join(stale)}. They may be pages of an earlier CV: move them to the trash and run again (nothing was written).')
    out.mkdir(parents=True, exist_ok=True)
    (out / PDF_NAME).write_bytes(raw)
    for i, picture in enumerate(pictures, 1):
        (out / f'page-{i}.webp').write_bytes(picture)
    data = {'placeholder': placeholder, 'file': f'cv/{PDF_NAME}', 'name': PDF_NAME, 'pages': pages}
    (src / 'cv.data.js').write_text(
        '// Written by tools/cv.py: the pages of the CV as pictures (files in src/cv/, copied to dist/cv/ by the build) and their text.\n'
        '// `placeholder` is true only for the stand-in the tests make; it is never edited by hand.\n'
        f'export const CV = {json.dumps(data, indent=2, ensure_ascii=False)};\n')
    print(f'{len(pages)} page(s), {sum(f.stat().st_size for f in out.iterdir() if f.is_file()) // 1024} KB in {out}')


if __name__ == '__main__':
    main(sys.argv[1:])
