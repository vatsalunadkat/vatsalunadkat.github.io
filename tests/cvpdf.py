"""Print, as JSON, what a reader of a PDF can find in it besides its pictures: tests/cv.mjs runs this on the CV and judges the output.

    uv run --with pymupdf python -I tests/cvpdf.py <file.pdf>

A PDF made by LaTeX keeps its dictionaries in compressed object streams, so a text search of the raw bytes sees none of its metadata or link addresses.
This reads them through pymupdf: the Info dictionary and the XMP packet, the text of each page, every link (its kind and address), the embedded files and the text of
every object in the file, the trailer included, the outline, the annotations' own texts, and every text string written in any object (a literal in brackets
or a hex string, an escape or a UTF-16 string decoded, a date left out), where a name or a number could hide. It only reads: nothing is written.
"""
import json
import re
import sys

import pymupdf

doc = pymupdf.open(sys.argv[1])


def obj(xref):
    try:
        return doc.xref_object(xref, compressed=False)
    except Exception:  # a free or damaged entry is nothing to read
        return ''


LITERAL = re.compile(r'\((?:[^()\\]|\\.)*\)', re.S)
HEX = re.compile(r'<([0-9A-Fa-f\s]+)>')
ESCAPE = re.compile(r'\\([0-7]{1,3}|.)', re.S)
CONTROL = {'n': '\n', 'r': '\r', 't': '\t', 'b': '\b', 'f': '\f'}


def unescape(raw):
    return ESCAPE.sub(lambda m: chr(int(m.group(1), 8) & 255) if m.group(1)[0] in '01234567' else CONTROL.get(m.group(1), m.group(1)), raw)


def text_of(data):
    return data[2:].decode('utf-16-be', 'replace') if data[:2] == b'\xfe\xff' else data.decode('latin-1')


def strings_of(dump):
    found = []
    for lit in LITERAL.findall(dump):
        text = text_of(unescape(lit[1:-1]).encode('latin-1', 'replace'))
        if not text.startswith('D:'):  # a date: digits, but no phone number
            found.append(text)
    for digits in HEX.findall(dump):
        digits = re.sub(r'\s', '', digits)
        if len(digits) % 2 == 0:
            found.append(text_of(bytes.fromhex(digits)))
    return found


objects = [obj(x) for x in range(1, doc.xref_length())] + [doc.pdf_trailer()]
out = {
    'metadata': {k: v for k, v in (doc.metadata or {}).items() if v},
    'xmp': doc.get_xml_metadata() or '',
    'pages': [page.get_text() for page in doc],
    'links': [
        {'page': i + 1, 'kind': link.get('kind'), 'uri': link.get('uri', ''), 'file': link.get('file', '')}
        for i, page in enumerate(doc) for link in page.get_links()
    ],
    'embedded': doc.embfile_names(),
    'objects': objects,
    'strings': [t for o in objects for t in strings_of(o)],
    'outline': [entry[1] for entry in doc.get_toc()],
    'annotations': [v for page in doc for a in page.annots() for k, v in a.info.items() if v and k not in ('creationDate', 'modDate')],  # a date is digits, not a phone number
}
print(json.dumps(out))
