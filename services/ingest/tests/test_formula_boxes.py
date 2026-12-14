"""Formula localisation from MinerU's layout output.

Fixtures mirror the real schema (verified against a MinerU 2.5 vlm run) but are
written by hand, so the tests state what the code expects rather than freezing
one book's output. If a real layout file is present, it is checked too.
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline.mineru_import import extract_formula_boxes, structure_shapes  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def middle(pages):
    return {"_backend": "vlm", "_version_name": "test", "pdf_info": pages}


def page(idx, spans, size=(612, 792)):
    return {"page_idx": idx, "page_size": list(size),
            "para_blocks": [{"type": "text", "lines": [{"spans": spans}]}],
            # the same content at an earlier pipeline stage; must be ignored
            "preproc_blocks": [{"type": "text", "lines": [{"spans": spans}]}]}


tmp = Path(tempfile.mkdtemp(prefix="boxes_"))
try:
    print("\n-- middle.json (preferred source)")
    d = tmp / "ch"
    d.mkdir()
    spans = [
        {"type": "text", "content": "prose", "bbox": [10, 10, 90, 20]},
        {"type": "inline_equation", "content": r"\mathbf{c}", "bbox": [100, 10, 500, 24]},
        {"type": "interline_equation", "content": r"\forall a: a = a",
         "bbox": [250, 70, 350, 100], "image_path": "abc.jpg"},
    ]
    (d / "x_middle.json").write_text(json.dumps(middle([page(0, spans)])), encoding="utf-8")
    recs = extract_formula_boxes(d)
    check("prose spans ignored", all("equation" in r["type"] for r in recs), recs)
    check("both equations found", len(recs) == 2, len(recs))
    check("preproc_blocks not double counted", len(recs) == 2, len(recs))
    inter = [r for r in recs if r["type"] == "interline_equation"][0]
    inline = [r for r in recs if r["type"] == "inline_equation"][0]
    check("latex captured", inter["latex"] == r"\forall a: a = a", inter["latex"])
    check("crop image captured", inter["image"] == "abc.jpg", inter["image"])
    check("display box marked tight", inter["tight"] is True)
    check("inline box marked not tight", inline["tight"] is False)
    check("page index kept", inter["page"] == 0)
    check("page size kept", inter["page_size"] == [612, 792], inter["page_size"])
    check("source recorded", inter["source"].endswith("_middle.json"), inter["source"])

    print("\n-- two inline formulas sharing one text line")
    d2 = tmp / "ch2"
    d2.mkdir()
    line_box = [100, 10, 500, 24]
    spans2 = [{"type": "inline_equation", "content": "x", "bbox": line_box},
              {"type": "inline_equation", "content": "y", "bbox": line_box}]
    (d2 / "x_middle.json").write_text(json.dumps(middle([page(0, spans2)])), encoding="utf-8")
    recs2 = extract_formula_boxes(d2)
    check("both kept despite an identical box", len(recs2) == 2, len(recs2))
    check("their contents differ", {r["latex"] for r in recs2} == {"x", "y"},
          [r["latex"] for r in recs2])

    print("\n-- content_list.json fallback")
    d3 = tmp / "ch3"
    d3.mkdir()
    (d3 / "x_content_list.json").write_text(json.dumps([
        {"type": "text", "text": "prose", "page_idx": 0, "bbox": [1, 2, 3, 4]},
        {"type": "equation", "text": "$$a=b$$", "page_idx": 2, "bbox": [4, 5, 6, 7],
         "img_path": "e.jpg"},
    ]), encoding="utf-8")
    recs3 = extract_formula_boxes(d3)
    check("equation found in the flat list", len(recs3) == 1, recs3)
    check("page and box read", recs3[0]["page"] == 2 and recs3[0]["bbox"] == [4, 5, 6, 7])

    print("\n-- unknown format falls back to a generic walk")
    d4 = tmp / "ch4"
    d4.mkdir()
    (d4 / "weird.json").write_text(json.dumps(
        {"pages": [{"page": 3, "items": [
            {"type": "formula_block", "latex": "E=mc^2", "bbox": [1, 1, 2, 2]}]}]}),
        encoding="utf-8")
    recs4 = extract_formula_boxes(d4)
    check("generic walk still finds it", len(recs4) == 1, recs4)
    check("it is not claimed to be tight", recs4[0]["tight"] is False)

    print("\n-- degenerate inputs")
    d5 = tmp / "ch5"
    d5.mkdir()
    check("no json at all -> empty", extract_formula_boxes(d5) == [])
    (d5 / "broken.json").write_text("{not json", encoding="utf-8")
    check("unparseable json -> empty, no raise", extract_formula_boxes(d5) == [])
    (d5 / "y_middle.json").write_text(json.dumps(middle([])), encoding="utf-8")
    check("a book with no maths -> empty", extract_formula_boxes(d5) == [])

    print("\n-- structure_shapes")
    shapes = structure_shapes(d)
    check("reports the file", "x_middle.json" in shapes, list(shapes))
    check("counts block types",
          shapes["x_middle.json"]["block_types"].get("interline_equation") == 2,
          shapes["x_middle.json"]["block_types"])
    check("records size", shapes["x_middle.json"]["bytes"] > 0)

    print("\n-- against a real MinerU run, if one is on disk")
    # A real MinerU 2.5 vlm layout tree, kept as a fixture: the schema this
    # code reads is the converter's, not ours, so the synthetic cases above
    # prove what we expect and this one proves the expectation is right.
    real = ROOT / "tests" / "fixtures" / "mineru-vlm-chapter"
    if real.is_dir():
        rr = extract_formula_boxes(real)
        disp = [r for r in rr if r["tight"]]
        check("real run: display equations found", len(disp) == 42, len(disp))
        check("real run: every display equation has a crop",
              all(r["image"] for r in disp), sum(1 for r in disp if not r["image"]))
        check("real run: crops exist on disk",
              all((real / "images" / r["image"]).is_file() for r in disp))
        check("real run: inline equations found",
              sum(1 for r in rr if not r["tight"]) == 55,
              sum(1 for r in rr if not r["tight"]))
        check("real run: read from middle.json",
              all(r["source"].endswith("_middle.json") for r in rr))
    else:
        print("  --   skipped (no sample run on disk)")
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
