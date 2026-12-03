#!/usr/bin/env python3
# CHANGE LOG
# 1 | maintainer@emeraldcoastsystemsgroup.com | Independently open genuine PDF-converted Office artifacts and retain exact text, archive and rendered evidence.
# 2 | maintainer@emeraldcoastsystemsgroup.com | Bind acceptance to this package and verify actual rendered image colors with independent decoders.
# 3 | maintainer@emeraldcoastsystemsgroup.com | Verify independently authored columns stay in reading order while the actual table and page break remain editable in Word.
# 4 | maintainer@emeraldcoastsystemsgroup.com | Verify the Word table grid and addressable cells in the direct document.
"""On demand: pinned PDF Python tests/office-opening-acceptance.py --execute [--output proof-root]."""
import argparse
import hashlib
import io
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree

from PIL import Image
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DictionaryObject, NameObject, NumberObject, DecodedStreamObject

MARKERS = ["MRALPHA42", "VALUE731", "MRPAGE892"]


def command(arguments, timeout=60, env=None):
    child = subprocess.Popen(arguments, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             start_new_session=True, env=env)
    try:
        out, err = child.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        os.killpg(child.pid, signal.SIGKILL)
        child.communicate()
        raise
    if child.returncode:
        raise RuntimeError(f"Command failed {child.returncode}: {err.decode(errors='replace')}")
    return out.decode(errors="replace"), err.decode(errors="replace")


def dictionary(**values):
    return DictionaryObject({NameObject("/" + key): value for key, value in values.items()})


def input_pdf():
    writer = PdfWriter()
    font = writer._add_object(dictionary(Type=NameObject("/Font"), Subtype=NameObject("/Type1"),
                                         BaseFont=NameObject("/Helvetica")))
    image = DecodedStreamObject()
    image.set_data(bytes([220, 30, 50] * 200 + [240, 195, 35] * 200))
    image.update(dictionary(Type=NameObject("/XObject"), Subtype=NameObject("/Image"),
                            Width=NumberObject(20), Height=NumberObject(20),
                            ColorSpace=NameObject("/DeviceRGB"), BitsPerComponent=NumberObject(8)))
    image_id = writer._add_object(image.flate_encode())
    lines = [b"BT /F1 14 Tf 10 175 Td (MRALPHA42) Tj ET\n"
             b"BT /F1 10 Tf 10 140 Td (Item) Tj ET BT /F1 10 Tf 90 140 Td (Qty) Tj ET "
             b"BT /F1 10 Tf 150 140 Td (Value) Tj ET\n"
             b"BT /F1 10 Tf 10 120 Td (Widget) Tj ET BT /F1 10 Tf 90 120 Td (4) Tj ET "
             b"BT /F1 10 Tf 150 120 Td (VALUE731) Tj ET\nq 40 0 0 40 180 20 cm /Im1 Do Q",
             b"BT /F1 14 Tf 10 175 Td (MRPAGE892) Tj ET"]
    for content in lines:
        page = writer.add_blank_page(240, 200)
        page[NameObject("/Resources")] = dictionary(Font=dictionary(F1=font), XObject=dictionary(Im1=image_id))
        stream = DecodedStreamObject()
        stream.set_data(content)
        page[NameObject("/Contents")] = writer._add_object(stream)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def archive_info(file):
    with zipfile.ZipFile(file) as archive:
        assert archive.testzip() is None
        for name in archive.namelist():
            if name.endswith((".xml", ".rels")):
                ElementTree.fromstring(archive.read(name))
        return {"parts": len(archive.namelist()),
                "mediaParts": [name for name in archive.namelist() if "/media/" in name]}


def inspect_format(directory, source, fmt, converter):
    output = directory / fmt
    output.mkdir()
    artifact = output / ("converted." + fmt)
    data, mime = converter(source, fmt, "Media conversion review")
    artifact.write_bytes(data)
    archive = archive_info(artifact)
    profile = directory / ("profile-" + fmt)
    env = dict(os.environ, SAL_USE_VCLPLUGIN="svp")
    try:
        stdout, stderr = command(["libreoffice", "-env:UserInstallation=" + profile.as_uri(),
                                  "--headless", "--convert-to", "pdf", "--outdir", str(output),
                                  str(artifact)], env=env)
    finally:
        shutil.rmtree(profile, ignore_errors=True)
    rendered = output / "converted.pdf"
    assert rendered.is_file(), stdout + stderr
    extracted, _ = command(["pdftotext", "-raw", str(rendered), "-"])
    (output / "rendered.txt").write_text(extracted)
    compact = "".join(extracted.split())
    present = {marker: marker in compact for marker in MARKERS}
    assert 1 <= len(PdfReader(rendered).pages) <= 12, "Unexpected output pagination"
    command(["pdftoppm", "-scale-to", "1000", "-png", str(rendered), str(output / "page")])
    return {"format": fmt, "mime": mime, "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest(), "archive": archive,
            "libreOfficeOpened": True, "markers": present,
            "state": "pass" if all(present.values()) else "fail",
            "stdout": stdout, "stderr": stderr}


def rendered_image(output, fmt):
    if fmt == "xlsx":
        return {"required": False, "reason": "Spreadsheet conversion promises detected cells, not embedded page images."}
    pages = []
    for file in sorted(output.glob("page-*.png")):
        with Image.open(file) as image:
            data = image.convert("RGB").tobytes()
        pixels = zip(data[0::3], data[1::3], data[2::3])
        red = yellow = 0
        for r, g, b in pixels:
            red += r > 150 and g < 100 and b < 120
            yellow += r > 150 and g > 120 and b < 100
        pages.append({"page": file.name, "redPixels": red, "yellowPixels": yellow})
    return {"required": True, "pages": pages,
            "pass": any(page["redPixels"] > 5 and page["yellowPixels"] > 5 for page in pages)}



def two_column_pdf(column_order=True):
    writer = PdfWriter()
    fonts = {}
    for key, face in (("F1", "/Helvetica"), ("F2", "/Helvetica-Bold")):
        fonts[key] = writer._add_object(dictionary(Type=NameObject("/Font"), Subtype=NameObject("/Type1"),
                                                  BaseFont=NameObject(face)))
    left = ["LEFT-ONE Measure the blank label.", "LEFT-TWO Cut the label from card stock.",
            "LEFT-THREE Set the printed guide aside."]
    right = ["RIGHT-ONE Fold the two scored edges.", "RIGHT-TWO Place it inside the holder.",
             "RIGHT-THREE Align the card with the guide."]
    table = [["Item", "Count", "Color"], ["Blank labels", "12", "Blue"], ["Spare holders", "3", "Amber"]]

    def line(x, y, text, bold=False):
        return f"BT /{'F2' if bold else 'F1'} {14 if bold else 10} Tf {x} {y} Td ({text}) Tj ET"

    first = [line(48, 710, "Workshop Desk Label Guide", True)]
    left_runs = [line(48, 650, "1. Prepare the label", True)]
    right_runs = [line(326, 650, "2. Assemble the label", True)]
    for i, (left_text, right_text) in enumerate(zip(left, right), 1):
        left_runs.append(line(48, 650 - 24 * i, left_text))
        right_runs.append(line(326, 650 - 24 * i, right_text))
    first.extend(left_runs + right_runs if column_order else [run for row in zip(left_runs, right_runs) for run in row])
    first.append(line(48, 535, "Material counts", True))
    for i, cells in enumerate(table):
        first.extend(line(x, 503 - 28 * i, text) for x, text in zip((60, 281, 400), cells))
    for content in (first, [line(48, 700, "PAGE-TWO Finish the label.")]):
        page = writer.add_blank_page(612, 792)
        page[NameObject("/Resources")] = dictionary(Font=dictionary(**fonts))
        stream = DecodedStreamObject()
        stream.set_data("\n".join(content).encode("ascii"))
        page[NameObject("/Contents")] = writer._add_object(stream)
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue(), left + right, table


def check_word_column_order(convert):
    word = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

    def word_body(source):
        docx, _ = convert(source, "docx", "Two-column reading test")
        with zipfile.ZipFile(io.BytesIO(docx)) as archive:
            assert archive.testzip() is None
            return ElementTree.fromstring(archive.read("word/document.xml")).find(word + "body")

    source, columns, expected_table = two_column_pdf()
    body = word_body(source)
    text = lambda node: "".join(n.text or "" for n in node.iter(word + "t"))
    paragraphs = [text(node) for node in body.findall(word + "p")]
    actual_order = [para for para in paragraphs if para.startswith(("LEFT-", "RIGHT-"))]
    assert actual_order == columns, "APP-PDF-WORD-COLUMNS-001: Word must read all left prose before right prose"
    tables = body.findall(word + "tbl")
    assert len(tables) == 1, "Independent prose must not become additional table rows"
    grid = tables[0].findall(f"{word}tblGrid/{word}gridCol")
    grid_widths = [int(column.get(word + "w", "0")) for column in grid]
    assert len(grid_widths) == len(expected_table[0]), "APP-PDF-WORD-TABLE-GRID-002: A material table needs one grid column per cell"
    assert all(width > 0 for width in grid_widths), "The Word table must declare usable grid widths"
    actual_table = [[text(cell) for cell in row.findall(word + "tc")] for row in tables[0].findall(word + "tr")]
    assert actual_table == expected_table
    assert sum(break_.get(word + "type") == "page" for break_ in body.iter(word + "br")) == 1
    assert "PAGE-TWO Finish the label." in paragraphs
    rowwise, _, _ = two_column_pdf(column_order=False)
    rowwise_tables = word_body(rowwise).findall(word + "tbl")
    assert len(rowwise_tables) == 2, "Row-ordered runs must remain tabular"
    return {"state": "pass", "paragraphs": actual_order, "tables": len(tables),
            "dataCells": actual_table, "tableGridWidths": grid_widths, "rowwiseTables": len(rowwise_tables)}



def run_acceptance(directory):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
    from ooxml_export import convert_pdf_to_ooxml
    source = input_pdf()
    (directory / "source.pdf").write_bytes(source)
    control, _ = command(["pdftotext", "-raw", str(directory / "source.pdf"), "-"])
    assert all(marker in "".join(control.split()) for marker in MARKERS)
    result = {"case": "pdf-workbench:office-opening-acceptance",
              "boundary": "Actual package converter; genuine two-page text/table/image PDF, independent "
              "LibreOffice opening/re-export, Poppler text/raster and Pillow color checks. "
              "No native account, database, provider or native handoff.",
              "sourceSha256": hashlib.sha256(source).hexdigest(), "formats": []}
    try:
        result["wordColumnOrder"] = check_word_column_order(convert_pdf_to_ooxml)
        for fmt in ("docx", "xlsx", "pptx"):
            item = inspect_format(directory, source, fmt, convert_pdf_to_ooxml)
            item["imagePixels"] = rendered_image(directory / fmt, fmt)
            if item["imagePixels"].get("required") and not item["imagePixels"]["pass"]:
                item["state"] = "fail"
            result["formats"].append(item)
        result["state"] = "pass" if all(item["state"] == "pass" for item in result["formats"]) else "fail"
    except Exception as error:
        result.update(state="fail", error=repr(error))
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--execute", action="store_true", required=True)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    for binary in ["libreoffice", "pdftotext", "pdftoppm"]:
        if not shutil.which(binary):
            parser.error("Required independent decoder is unavailable: " + binary)
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    directory = Path(tempfile.mkdtemp(prefix="pdf-office-open-", dir=args.output)).resolve()
    try:
        result = run_acceptance(directory)
        result.update(retained=bool(args.output), **({"output": str(directory)} if args.output else {}))
        (directory / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result))
        return 0 if result["state"] == "pass" else 1
    finally:
        if not args.output:
            shutil.rmtree(directory)


if __name__ == "__main__":
    raise SystemExit(main())
