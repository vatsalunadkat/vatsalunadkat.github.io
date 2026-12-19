"""Print, as JSON, what a reader of a PDF can find in it besides its pictures: tests/cv.mjs runs this on the CV and judges the output.

    uv run --with pymupdf python -I tests/cvpdf.py <file.pdf>

A PDF made by LaTeX keeps its dictionaries in compressed object streams, so a text search of the raw bytes sees none of its metadata or link addresses.
This reads them through pymupdf: the Info dictionary and the XMP packet, the text of each page, every link (its kind and address), the embedded files and the text of
every object in the file, the trailer included. It only reads: nothing is written.
"""
import json
import sys

import pymupdf

doc = pymupdf.open(sys.argv[1])


def obj(xref):
    try:
        return doc.xref_object(xref, compressed=False)
    except Exception:  # a free or damaged entry is nothing to read
        return ''


out = {
    'metadata': {k: v for k, v in (doc.metadata or {}).items() if v},
    'xmp': doc.get_xml_metadata() or '',
    'pages': [page.get_text() for page in doc],
    'links': [
        {'page': i + 1, 'kind': link.get('kind'), 'uri': link.get('uri', ''), 'file': link.get('file', '')}
        for i, page in enumerate(doc) for link in page.get_links()
    ],
    'embedded': doc.embfile_names(),
    'objects': [obj(x) for x in range(1, doc.xref_length())] + [doc.pdf_trailer()],
}
print(json.dumps(out))
