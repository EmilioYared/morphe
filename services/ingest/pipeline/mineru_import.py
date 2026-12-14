"""Fold a MinerU run back into the pipeline's markdown layout.

MinerU writes one directory per input PDF:

    <out>/<stem>/<method>/<stem>.md
    <out>/<stem>/<method>/images/<hash>.jpg

Stage 4 expects the flat layout that Marker's stage 3 produces:

    <markdown_dir>/<stem>.md
    <markdown_dir>/<stem>_images/<hash>.jpg
    <markdown_dir>/convert_manifest.json

so this rewrites the image links, flattens the tree and synthesises the manifest
from the chapter manifest that stage 2 wrote. It never touches the Marker output
directory -- point --markdown-dir somewhere new and compare the two.

Usage:
    python pipeline/mineru_import.py <mineru_out_dir> <markdown_dir>
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Matches a markdown image whose target is relative -- MinerU emits "images/x.jpg".
_IMG = re.compile(r"!\[([^\]]*)\]\((?!https?://|/)([^)]+)\)")


def rewrite_image_links(text: str, prefix: str) -> str:
    """Repoint relative image links at <prefix>/, idempotently.

    MinerU nests images under 'images/'; the flat layout wants '<stem>_images/'.
    Running this twice must not produce '<stem>_images/<stem>_images/...'.
    """
    def sub(m: re.Match) -> str:
        target = m.group(2).strip()
        if target.startswith(prefix + "/"):
            return m.group(0)
        return "![%s](%s/%s)" % (m.group(1), prefix, Path(target).name)

    return _IMG.sub(sub, text)


def rel(path: Path) -> str:
    """Project-relative when possible, absolute otherwise.

    The markdown directory is not always under the project root -- and on Windows
    it may sit on a different drive, where relative_to() cannot help at all.
    """
    try:
        return str(path.resolve().relative_to(ROOT))
    except ValueError:
        return str(path.resolve())


def find_markdown(chapter_dir: Path) -> Path | None:
    """The .md MinerU produced for one chapter, whichever method dir it used."""
    for method in ("auto", "ocr", "txt", "vlm", "hybrid"):
        p = chapter_dir / method / (chapter_dir.name + ".md")
        if p.exists():
            return p
    return next(chapter_dir.rglob("*.md"), None)


def _walk(node, page_hint=None):
    """Yield (dict, page) for every dict in a nested JSON structure.

    Page numbers are inherited downwards: MinerU records the page once, on the
    page object, and the blocks inside it do not repeat it.
    """
    if isinstance(node, dict):
        for key in ("page_idx", "page_no", "page_number", "page"):
            v = node.get(key)
            if isinstance(v, int):
                page_hint = v
                break
        yield node, page_hint
        for v in node.values():
            yield from _walk(v, page_hint)
    elif isinstance(node, list):
        for v in node:
            yield from _walk(v, page_hint)


def _bbox(d: dict):
    for key in ("bbox", "box", "poly", "bbox_fs"):
        v = d.get(key)
        if isinstance(v, (list, tuple)) and len(v) == 4 and \
                all(isinstance(x, (int, float)) for x in v):
            return [float(x) for x in v]
        # a polygon of four corners, as some layout models emit
        if isinstance(v, (list, tuple)) and len(v) == 8 and \
                all(isinstance(x, (int, float)) for x in v):
            xs, ys = v[0::2], v[1::2]
            return [float(min(xs)), float(min(ys)), float(max(xs)), float(max(ys))]
    return None


def _latex(d: dict) -> str:
    for key in ("latex", "text", "content", "html"):
        v = d.get(key)
        if isinstance(v, str) and v.strip():
            return v.strip()
    return ""


def _from_middle(data: dict) -> list[dict]:
    """MinerU's own layout file: pdf_info -> para_blocks -> lines -> spans.

    Only para_blocks are read. preproc_blocks describes the same page at an
    earlier stage of the pipeline, so walking both returns every formula twice.
    """
    out = []
    for page in data.get("pdf_info", []):
        idx, size = page.get("page_idx"), page.get("page_size")
        if idx is None:
            continue
        for blk in page.get("para_blocks", []):
            for line in blk.get("lines", []):
                for span in line.get("spans", []):
                    kind = str(span.get("type", ""))
                    if "equation" not in kind:
                        continue
                    box = _bbox(span)
                    if box is None:
                        continue
                    out.append({
                        "page": idx, "bbox": box, "type": kind,
                        "latex": (span.get("content") or "").strip(),
                        "image": span.get("image_path") or "",
                        "page_size": size,
                        # An inline span carries its whole text line's box, not
                        # the formula's, so a crop of it includes the prose
                        # around it. Recorded so a consumer can tell the
                        # difference rather than trusting every box equally.
                        "tight": "interline" in kind,
                    })
    return out


def _from_content_list(data: list) -> list[dict]:
    """The flat content list. Display equations only, but present in every
    version of MinerU seen so far, which makes it a dependable fallback."""
    out = []
    for item in data:
        if not isinstance(item, dict):
            continue
        if "equation" not in str(item.get("type", "")):
            continue
        box, page = _bbox(item), item.get("page_idx")
        if box is None or page is None:
            continue
        out.append({"page": page, "bbox": box, "type": str(item.get("type")),
                    "latex": (item.get("text") or "").strip(),
                    "image": item.get("img_path") or "",
                    "page_size": None, "tight": True})
    return out


def extract_formula_boxes(chapter_dir: Path) -> list[dict]:
    """Every equation MinerU localised, with the box and crop it recorded.

    Three sources, in order of preference: the layout file, the flat content
    list, then a shape-agnostic walk. The last exists because MinerU's layout
    files have changed name and shape across versions, and a hard-coded path
    would fail silently on an upgrade -- a book with no formulas and a book
    whose format we no longer understand look identical from the outside.
    """
    def order(recs):
        return sorted(recs, key=lambda r: (r["page"], r["bbox"][1], r["bbox"][0]))

    def dedupe(recs):
        # Only for the fallback, which may read the same formula from several
        # files. The schema readers make one pass and cannot repeat themselves,
        # and deduping their output by box would merge distinct inline formulas
        # that happen to share a text line -- 55 became 30 that way.
        seen, out = set(), []
        for r in recs:
            key = (r["page"], tuple(round(x, 1) for x in r["bbox"]), r["latex"])
            if key not in seen:
                seen.add(key)
                out.append(r)
        return order(out)

    for name, loader in (("_middle.json", _from_middle),
                         ("_content_list.json", _from_content_list)):
        for jf in sorted(chapter_dir.rglob("*" + name)):
            try:
                recs = loader(json.loads(jf.read_text(encoding="utf-8")))
            except (ValueError, OSError, AttributeError, TypeError):
                continue
            if recs:
                for r in recs:
                    r["source"] = jf.name
                return order(recs)

    fallback = []
    for jf in sorted(chapter_dir.rglob("*.json")):
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
        except (ValueError, OSError):
            continue
        for node, page in _walk(data):
            kind = str(node.get("type", "")).lower()
            if ("equation" not in kind and "formula" not in kind) or page is None:
                continue
            box = _bbox(node)
            if box is not None:
                fallback.append({"page": page, "bbox": box, "type": kind,
                                 "latex": _latex(node), "image": "",
                                 "page_size": None, "tight": False,
                                 "source": jf.name})
        if fallback:
            break
    return dedupe(fallback)


def structure_shapes(chapter_dir: Path) -> dict:
    """What MinerU actually wrote, in one small dict.

    Shipped instead of the layout files themselves: those run to tens of
    megabytes across a book and would dominate the download, while this is
    enough to see that a format has changed.
    """
    shapes = {}
    for jf in sorted(chapter_dir.rglob("*.json")):
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
        except (ValueError, OSError):
            continue
        types = {}
        for node, _ in _walk(data):
            t = node.get("type")
            if isinstance(t, str):
                types[t] = types.get(t, 0) + 1
        shapes[jf.name] = {
            "bytes": jf.stat().st_size,
            "top_level": sorted(data)[:12] if isinstance(data, dict) else "list",
            "block_types": dict(sorted(types.items(), key=lambda kv: -kv[1])[:12]),
        }
    return shapes


def import_run(mineru_out: Path, markdown_dir: Path, manifest_path: Path | None) -> dict:
    manifest_path = manifest_path or mineru_out / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    markdown_dir.mkdir(parents=True, exist_ok=True)

    chapters, missing = [], []
    boxes: dict[str, list[dict]] = {}
    shapes: dict[str, dict] = {}
    for ch in sorted(manifest["chapters"], key=lambda c: c["index"]):
        stem = Path(ch["file"]).stem
        src_md = find_markdown(mineru_out / stem)
        if src_md is None:
            missing.append(ch)
            continue

        # Where the converter found each formula. Kept because the alternative
        # -- locating a formula again later from its text -- is guesswork, and
        # an exact box is what lets a specialist model re-read just that crop.
        found = extract_formula_boxes(mineru_out / stem)
        if found:
            boxes[stem] = found
        if not shapes:
            shapes = structure_shapes(mineru_out / stem)

        img_dir = markdown_dir / (stem + "_images")
        n_images = 0
        src_images = src_md.parent / "images"
        if src_images.is_dir():
            img_dir.mkdir(exist_ok=True)
            for img in sorted(src_images.iterdir()):
                if img.is_file():
                    shutil.copy2(img, img_dir / img.name)
                    n_images += 1

        body = rewrite_image_links(src_md.read_text(encoding="utf-8"), img_dir.name)
        (markdown_dir / (stem + ".md")).write_text(body, encoding="utf-8")

        rec = dict(ch)
        rec.update(status="converted",
                   markdown=rel(markdown_dir / (stem + ".md")),
                   chars=len(body), images=n_images, engine="mineru")
        chapters.append(rec)

    for ch in missing:
        chapters.append(dict(ch, status="failed", engine="mineru"))

    out = {"source_pdf": manifest.get("source_pdf", ""),
           "markdown_dir": str(markdown_dir), "engine": "mineru",
           "chapters": sorted(chapters, key=lambda c: c["index"])}
    (markdown_dir / "convert_manifest.json").write_text(
        json.dumps(out, indent=1), encoding="utf-8")
    if boxes:
        (markdown_dir / "formula_boxes.json").write_text(
            json.dumps(boxes, indent=1, ensure_ascii=False), encoding="utf-8")
    if shapes:
        (markdown_dir / "structure_shapes.json").write_text(
            json.dumps(shapes, indent=1), encoding="utf-8")
    return {"imported": len(chapters) - len(missing), "missing": missing,
            "images": sum(c.get("images", 0) for c in chapters),
            "chars": sum(c.get("chars", 0) for c in chapters),
            "formula_boxes": sum(len(v) for v in boxes.values())}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mineru_out", help="unpacked mineru_out.zip")
    ap.add_argument("markdown_dir", help="e.g. work/geb/markdown-mineru")
    ap.add_argument("--manifest", help="chapter manifest (default <mineru_out>/manifest.json)")
    a = ap.parse_args()

    r = import_run(Path(a.mineru_out), Path(a.markdown_dir),
                   Path(a.manifest) if a.manifest else None)
    print("imported %d chapters, %d images, %d chars"
          % (r["imported"], r["images"], r["chars"]))
    for ch in r["missing"]:
        print("  MISSING %d. %s" % (ch["index"], ch["title"][:60]))


if __name__ == "__main__":
    main()
