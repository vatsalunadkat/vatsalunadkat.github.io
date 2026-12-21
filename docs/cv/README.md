# The CV

`main.tex` is the source of the CV the site shows (the paper folder on the dash).
It is the owner's resume (Jake Gutierrez's resume template, MIT licence), set in Calibri with XeLaTeX.
This public copy has no e-mail address and no phone number, on purpose: the CV on a public site carries only the LinkedIn and GitHub links.

## To change the CV

1. Edit `main.tex`, and keep it free of an e-mail address and a phone number: `node tests/cv.mjs` fails if either is in `main.tex` or in the files the site serves (the PDF's text, metadata and links too).
   No CI step runs it (the owner ruled that the node tests stay local), so run it yourself before the pull request.
2. Build the PDF: `xelatex main.tex` with Calibri installed.
   Calibri is not on every machine: Carlito has the same metrics and the same look, so a build with `\setmainfont{Carlito}` on a Mac without Office is a faithful stand-in.
   `tectonic` does not find "Carlito" by name: build a scratch copy of `main.tex` whose `\setmainfont` names the `.ttf` files (`Path=`, `BoldFont=`, `ItalicFont=`, `BoldItalicFont=`) and keep `main.tex` itself on Calibri.
   (The PDF now on the site was built that way, with `tectonic`, on 2026-12-22.)
3. Make the reader's files from the PDF: `uv run --with pymupdf --with pillow python tools/cv.py <main.pdf> src`.
   The tool says what it left out, never deletes a file, and stops if a file of an older, longer CV is still in `src/cv` (move it to the trash, then run it again).
4. Run `node tests/cv.mjs` and the browser suite, then open a pull request.

The owner's own copy, with his contact details, is kept outside this repository.
