# Presentations review findings

## MEDIA-OFFICE-PDF-UNICODE-001 — PDF silently substitutes non-WinAnsi text

Status: implemented and independently source-verified for 2.20.16; package delivery
pending. Reproduced on 2.20.14 and registered on 2.20.15. Owner: the Office PDF exporter.

A valid Word paragraph containing `中文 🌍` previously exported a successful PDF containing
question marks. `pdfString()` in `routes/office-editor/pdf.mjs` mapped characters
outside WinAnsi to byte `0x3f`; the PDF declared standard Type1 fonts. The model,
DOCX and RTF paths accept Unicode, so a successful PDF must not silently change it.

Registered acceptance: `presentations:pdf-unicode-export`. Run
`node presentations/tests/pdf-unicode-acceptance.mjs --execute` with the pinned
Office dependencies on `NODE_PATH` and Poppler's `pdftotext`, `pdffonts`, `pdftoppm`
and `pdfinfo` available. An optional
`OSHAL_OFFICE_PDF_ACCEPTANCE_OUTPUT` root retains a unique directory of actual PDFs,
independently decoded text, font reports, grayscale glyph renders and `result.json`; otherwise its temporary files are
removed. No account, database, provider or user document is involved.

The implementation uses fixed package-bundled covering fonts with the pinned
fontkit parser, per-export glyph subsets and exact Unicode maps. Missing glyphs
refuse explicitly. PDF standard-font faces remain in use for WinAnsi text.
The workbook display limit counts Unicode code points to avoid splitting an
astral character. No kernel dependency, provider, permission or schema changed.

The registered acceptance passes real exports across Word, PowerPoint and Excel,
including header/footer text, metadata, concurrent maps, embedded subset reports,
independent visible pixels and unavailable-glyph refusal. Existing format/model
checks pass. These are serializer and artifact checks; a native signed-in user
journey remains part of the wider usability review.

Done when: the actual PDF preserves the demonstrated visible Unicode with
appropriate fonts and the registered independent-decoder case passes. Test
ordinary Latin text alongside CJK and an astral character; preserve existing
geometry, wrapping, styles, page flow and current explicit failure boundaries.
