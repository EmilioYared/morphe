"""The blocks' connectors: each checker passes what its stage writes and refuses a broken copy."""
from __future__ import annotations

import hashlib
import json
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import blocks  # noqa: E402

FAILED = 0


def check(name: str, ok: bool, got=None) -> None:
    global FAILED
    print("  %s  %s%s" % ("ok  " if ok else "FAIL", name, "" if ok or got is None else "  got: %r" % (got,)))
    FAILED += not ok


def put(p: Path, doc) -> Path:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    return p


def main() -> None:
    tmp = Path(tempfile.mkdtemp())
    was = (blocks.LIBRARY, blocks.STATE, blocks.TAUGHT, blocks.GRAPH, blocks.DISCOVERIES)
    blocks.LIBRARY, blocks.STATE = tmp / "library", tmp / "state"
    blocks.TAUGHT, blocks.GRAPH, blocks.DISCOVERIES = tmp / "taught", tmp / "graph", tmp / "discoveries"
    try:
        # A playlist registered under the state, with two units.
        d = blocks.STATE / "t"
        d.mkdir(parents=True)
        (d / "playlist.json").write_text("{}", encoding="utf-8")
        text = "---\nbook: \"t\"\n---\n# One\nA first sentence. A second one.\n# Two\nMore here."
        (d / "book.md").write_text(text, encoding="utf-8")
        put(d / "partition.json", {"units": [{"id": "001-01", "start_line": 4, "end_line": 5, "title": "One"},
                                             {"id": "002-01", "start_line": 6, "end_line": 7, "title": "Two"}]})
        srcs = blocks.sources()
        check("a source registered under the state is found, by its book_slug", list(srcs) == ["t"], list(srcs))
        src = srcs["t"]
        u1 = blocks.units(src)[0]
        r = blocks.check_source(src)
        check("the partition passes", r["partition"]["exists"] and not r["partition"]["problems"], r["partition"])
        check("nothing else exists yet, and nothing is reported against it",
              all(not v["exists"] and not v["problems"] for u in r["units"] for v in u["connectors"].values()))

        # Segments: the unit's text, cut in two, contiguous.
        sha = hashlib.sha256(blocks.unit_text(src, u1).encode("utf-8")).hexdigest()
        good = {"text_sha256": sha, "sentences": 3, "segments": [{"first_sentence": 1, "last_sentence": 2}, {"first_sentence": 3, "last_sentence": 3}]}
        seg = put(d / "segments" / "001-01.seg.json", good)
        c = blocks.check_unit(src, u1, ["segments"])["segments"]
        check("segments that cover the unit in order pass", c["exists"] and c["problems"] == [], c)
        put(seg, {**good, "text_sha256": "0" * 64})
        check("segments cut from other text are stale", any("stale" in p for p in blocks.check_unit(src, u1, ["segments"])["segments"]["problems"]))
        put(seg, {**good, "segments": [{"first_sentence": 1, "last_sentence": 1}, {"first_sentence": 3, "last_sentence": 3}]})
        check("a gap between segments is refused", any("gap" in p for p in blocks.check_unit(src, u1, ["segments"])["segments"]["problems"]))
        put(seg, {**good, "segments": [{"first_sentence": 1, "last_sentence": 2}]})
        check("segments that stop short of the unit's end are refused", any("end at" in p for p in blocks.check_unit(src, u1, ["segments"])["segments"]["problems"]))

        # Ideas: every idea in exactly one sitting's group.
        ideas = put(blocks.STATE / "t" / "plans" / "001-01.json", {"ideas": [{}, {}, {}], "groups": [[0, 1], [2]]})
        check("a plan whose groups hold every idea once passes", blocks.check_unit(src, u1, ["ideas"])["ideas"]["problems"] == [])
        put(ideas, {"ideas": [{}, {}, {}], "groups": [[0, 1]]})
        check("an idea in no sitting is refused", blocks.check_unit(src, u1, ["ideas"])["ideas"]["problems"] != [])

        # Sittings: the first keeps the bare name, later ones are -2, -3...; each has turns.
        s1 = put(d / "sittings" / "001-01.json", {"unit": "001-01", "turns": [{"text": "x"}]})
        put(d / "sittings" / "001-01-2.json", {"unit": "001-01", "turns": [{"text": "y"}]})
        put(d / "sittings" / "001-01.draft.json", {"not": "a sitting"})
        c = blocks.check_unit(src, u1, ["sitting"])["sitting"]
        check("a unit's sittings are found in order, a draft is not one", [Path(p).name for p in c["paths"]] == ["001-01.json", "001-01-2.json"] and not c["problems"], c)
        put(s1, {"unit": "002-01", "turns": []})
        pr = blocks.check_unit(src, u1, ["sitting"])["sitting"]["problems"]
        check("a sitting of another unit, or with no turns, is refused", any("is unit" in p for p in pr) and any("no turns" in p for p in pr), pr)

        # What was taught: nodes with their ids and titles.
        t = put(blocks.TAUGHT / "t" / "001-01.json", {"sittings": {"1": {"nodes": [{"node": "S1-N1", "title": "A"}]}}})
        check("kept nodes with ids and titles pass", blocks.check_unit(src, u1, ["taught"])["taught"]["problems"] == [])
        put(t, {"sittings": {"1": {"nodes": [{"node": "S1-N1"}]}}})
        check("a kept node without a title is refused", blocks.check_unit(src, u1, ["taught"])["taught"]["problems"] != [])

        # A discovery belongs to the unit its node is from.
        put(blocks.DISCOVERIES / "r1.json", {"from": "node:t/001-01/1/S1-N1", "hypotheses": []})
        put(blocks.DISCOVERIES / "r2.json", {"from": "node:t/002-01/1/S1-N1", "hypotheses": []})
        put(blocks.DISCOVERIES / "r1.input.json", {"from": "node:t/001-01/1/S1-N1"})
        c = blocks.check_unit(src, u1, ["discovery"])["discovery"]
        check("a unit's discoveries are the runs from its nodes, not their inputs", [Path(p).name for p in c["paths"]] == ["r1.json"], c["paths"])

        # The graph: stale once something it is built from changed.
        import os
        g = put(blocks.GRAPH / "graph.json", {"nodes": [], "edges": [], "ideas": [], "structures": []})
        old = g.stat().st_mtime - 100
        for q in list(blocks.TAUGHT.glob("*/*.json")) + list(blocks.DISCOVERIES.glob("*.json")):
            os.utime(q, (old, old))
        check("a graph built after everything kept passes", blocks.check_unit(src, u1, ["graph"])["graph"]["problems"] == [])
        os.utime(t, (old + 200, old + 200))
        check("a graph built before a node was kept is stale", any("stale" in x for x in blocks.check_unit(src, u1, ["graph"])["graph"]["problems"]))

        # The partition itself.
        put(d / "partition.json", {"units": [{"id": "001-01", "start_line": 4, "end_line": 6}, {"id": "002-01", "start_line": 6, "end_line": 7}]})
        r = blocks.check_source(src)
        check("overlapping units are refused, and no unit is checked against them", r["partition"]["problems"] != [] and r["units"] == [], r["partition"])

        # Every block takes and gives declared connectors.
        known = set(blocks.CONNECTORS)
        check("every block's connectors are declared", all(set(b.takes) | set(b.uses) | set(b.gives) <= known for b in blocks.BLOCKS))
        check("every implementation can be run, or says why not", all(i.argv or i.not_runnable for b in blocks.BLOCKS for i in b.impls))
        check("every block has an implementation", all(b.impls for b in blocks.BLOCKS))
        check("every block's script exists", all((Path(blocks.__file__).parent / b.script).is_file() for b in blocks.BLOCKS))

        # Flows (step 2).
        import flow

        names = [b.name for b in flow.order()]
        givers = {c: b.name for b in blocks.BLOCKS for c in b.gives}
        check("each block comes after every block giving what it takes or uses",
              all(names.index(givers[c]) < names.index(b.name) for b in blocks.BLOCKS for c in b.takes + b.uses if c in givers and givers[c] != b.name), names)
        f = flow.load()
        check("the flow in use loads, and every flow there is loads", f["blocks"] and all(flow.load(n) for n in flow.names()))
        tutor = blocks.block("tutor")
        check("each tutor says what it needs: one-shot the partition, by ideas the plan, crux the segments",
              [blocks.takes(tutor, blocks.impl(tutor, i)) for i in ("one-shot", "ideas", "crux", "tutor@active")]
              == [("partition",), ("ideas",), ("segments",), ("segments",)])
        check("the intake is what no block gives: the partition", blocks.intake() == {"partition"})
        was_flows = flow.FLOWS
        flow.FLOWS = tmp / "flows"
        try:
            put(flow.FLOWS / "active.json", {"flow": "x@v1"})
            full = {b.name: {"impl": b.impls[0].id} for b in blocks.BLOCKS}
            put(flow.FLOWS / "x@v1.json", {"blocks": {k: v for k, v in full.items() if k != "story"}})
            check("a flow may leave out a block nothing needs (no story)", "story" not in flow.load("x@v1")["blocks"])
            put(flow.FLOWS / "x@v1.json", {"blocks": {k: v for k, v in full.items() if k != "keep"}})
            try:
                flow.load("x@v1")
                check("a flow missing a block another needs is refused", False)
            except ValueError as e:
                check("a flow missing a block another needs is refused", "correspond (discover) needs taught" in str(e), str(e))
            put(flow.FLOWS / "x@v1.json", {"blocks": {**{k: v for k, v in full.items() if k != "segment"}, "tutor": {"impl": "crux"}}})
            try:
                flow.load("x@v1")
                check("a tutor that needs segments in a flow with no Segment is refused", False)
            except ValueError as e:
                check("a tutor that needs segments in a flow with no Segment is refused", "tutor (crux) needs segments" in str(e), str(e))
            put(flow.FLOWS / "x@v1.json", {"blocks": {k: v for k, v in full.items() if k not in ("segment", "ideas")}})
            check("the classroom tutor needs neither Segment nor Ideas", flow.load("x@v1")["blocks"]["tutor"]["impl"] == "classroom")
            put(flow.FLOWS / "x@v1.json", {"blocks": {**{k: v for k, v in full.items() if k not in ("segment", "ideas")}, "tutor": {"impl": "one-shot"}}})
            check("the one-shot tutor needs neither Segment nor Ideas", flow.load("x@v1")["blocks"]["tutor"]["impl"] == "one-shot")
            real_state = blocks.STATE
            blocks.STATE = tmp / "flowstate"
            try:
                check("a source with no flow of its own runs the app's default", flow.flow_of("t") == "x@v1")
                put(flow.FLOWS / "y@v1.json", {"blocks": full})
                flow.use("y@v1", "t")
                check("a source given a flow runs it, and describe says so",
                      flow.flow_of("t") == "y@v1" and flow.describe("t")["source"] == {"slug": "t", "flow": "y@v1", "own": True})
                (flow.FLOWS / "y@v1.json").unlink()
                check("a source whose flow is gone falls back to the default", flow.flow_of("t") == "x@v1")
            finally:
                blocks.STATE = real_state
            put(flow.FLOWS / "x@v1.json", {"blocks": {**full, "segment": {"impl": "nonesuch"}}})
            try:
                flow.load("x@v1")
                check("an implementation the block does not have is refused", False)
            except ValueError as e:
                check("an implementation the block does not have is refused", "nonesuch" in str(e), str(e))
            put(flow.FLOWS / "x@v1.json", {"blocks": {**full, "segment": {"impl": "claude", "model": "haiku"}}})
            # Unit 001-01 of the fixture: fix the partition, its segments pass, nothing else is there.
            put(d / "partition.json", {"units": [{"id": "001-01", "start_line": 4, "end_line": 5, "title": "One"},
                                                 {"id": "002-01", "start_line": 6, "end_line": 7, "title": "Two"}]})
            put(seg, good)
            for p in (d / "sittings").glob("*.json"):
                p.unlink()
            shutil.rmtree(blocks.DISCOVERIES)
            lines = []
            rec = flow.run("x@v1", "t", "001-01", dry=True, log=lines.append)
            by = {s["block"]: s for s in rec["blocks"]}
            check("a dry run keeps a block whose outputs pass", by["segment"]["outcome"] == "kept", by["segment"])
            check("and names the command a block would run, as the app runs it",
                  by["story"]["outcome"] == "would run" and by["story"]["command"][1:] == [str(src.book_md), "--unit", "001-01", "--mode", "video"], by["story"])
            check("a block runs on what it takes, though what it only uses is missing (the tutor without a story)",
                  by["tutor"]["outcome"] == "would run" and "--start" in by["tutor"]["command"], by["tutor"])
            check("in a dry run, what a block would give counts for the blocks after it (keep after the tutor)",
                  by["keep"]["outcome"] == "would run", by["keep"])
            check("correspondences run by correspond.py, and the graph after them",
                  by["correspond"]["outcome"] == "would run" and by["correspond"]["command"][0].endswith("correspond.py")
                  and by["graph"]["outcome"] == "would run", (by["correspond"], by.get("graph")))
            rec = flow.run("x@v1", "t", "001-01", dry=True, only={"keep"}, log=lines.append)
            check("a block whose input is missing is blocked, and the run stops there",
                  rec["blocks"][0]["outcome"] == "blocked" and "sitting missing" in rec["blocks"][0]["why"][0], rec["blocks"])
            rec = flow.run("x@v1", "t", "001-01", dry=True, force=True, only={"segment"}, log=lines.append)
            check("--force runs a block that passes, with the flow's model", rec["blocks"][0]["command"][-3:] == ["--model", "haiku", "--json"], rec["blocks"][0])
            check("a dry run writes no record", not flow.RUNS.exists() or not any(flow.RUNS.glob("*-x@v1-*")))

            # The canvas's writes (step 6): a save is a new version, never an edit; the learner puts one in use.
            new = flow.save("x@v1", {**full, "segment": {"impl": "segment@active"}}, "the local model cuts")
            check("saving makes the next version of the flow's name", new == "x@v2" and flow.load("x@v2")["from"] == "x@v1", new)
            check("and leaves the version it came from as it was", flow.load("x@v1")["blocks"]["segment"]["impl"] == "claude")
            try:
                flow.save("x@v2", {k: v_ for k, v_ in full.items() if k != "keep"}, "broken")
                check("a flow that fails its check is not saved", False)
            except ValueError:
                check("a flow that fails its check is not saved", not (flow.FLOWS / "x@v3.json").exists())
            named = flow.save("x@v2", full, "", name="Trial-1")
            check("a save may take a new name", named == "trial-1@v1", named)
            try:
                flow.activate("nonesuch@v1")
                check("putting an unknown flow in use is refused", False)
            except FileNotFoundError:
                check("putting an unknown flow in use is refused", flow.active() == "x@v1")
            flow.activate("x@v2")
            check("the learner's press puts a flow in use", flow.active() == "x@v2")
            d_ = flow.describe()
            check("describe gives the blocks in order, every flow and the one in use",
                  d_["active"] == "x@v2" and [b["name"] for b in d_["blocks"]][0] == "segment" and {"x@v1", "x@v2", "trial-1@v1"} <= {f["id"] for f in d_["flows"]})

            # The cache (step 3): a fake block whose script writes valid segments and counts its runs.
            runs_log = tmp / "ran.txt"
            script = tmp / "fake_segment.py"
            script.write_text(
                "import json, sys\n"
                "open(sys.argv[2], 'a').write('x')\n"
                "json.dump(json.load(open(sys.argv[3], encoding='utf-8')), open(sys.argv[1], 'w', encoding='utf-8'))\n", encoding="utf-8")
            def make_good():
                sha_now = hashlib.sha256(blocks.unit_text(src, blocks.units(src)[0]).encode("utf-8")).hexdigest()
                return put(tmp / "good.json", {**good, "text_sha256": sha_now})
            make_good()
            fake = blocks.Block("fake", "writes segments", ("partition",), ("segments",), str(script), (
                blocks.Impl("f", "code", "a fake", argv=lambda s, u, x: [str(seg), str(runs_log), str(tmp / "good.json")]),))
            blocks.BLOCKS.append(fake)
            was_cache, was_runs = flow.CACHE, flow.RUNS
            flow.CACHE, flow.RUNS = tmp / "cache", tmp / "runs"
            try:
                put(flow.FLOWS / "x@v1.json", {"blocks": {**full, "fake": {"impl": "f"}}})
                ran = lambda: len(runs_log.read_text()) if runs_log.exists() else 0
                seg.unlink()
                r1 = flow.run("x@v1", "t", "001-01", only={"fake"}, log=lines.append)["blocks"][0]
                check("a block that runs is checked and remembered", r1["outcome"] == "ran" and ran() == 1 and (flow.CACHE / r1["key"]).is_dir(), r1)
                seg.unlink()
                r2 = flow.run("x@v1", "t", "001-01", only={"fake"}, log=lines.append)["blocks"][0]
                check("run again with the same inputs and code, it comes from the cache and the script does not run",
                      r2["outcome"] == "from cache" and ran() == 1 and seg.is_file() and r2["key"] == r1["key"], r2)
                seg.unlink()
                r3 = flow.run("x@v1", "t", "001-01", only={"fake"}, log=lines.append, cache=False)["blocks"][0]
                check("--no-cache runs it", r3["outcome"] == "ran" and ran() == 2, r3)
                (d / "book.md").write_text(text.replace("A first sentence.", "A changed sentence."), encoding="utf-8")
                make_good()
                seg.unlink()
                r4 = flow.run("x@v1", "t", "001-01", only={"fake"}, log=lines.append)["blocks"][0]
                check("a changed unit text is a new key: it runs again", r4["outcome"] == "ran" and r4["key"] != r1["key"] and ran() == 3, r4)
                seg.unlink()
                was_code, flow._CODE = flow._CODE, "other code"
                try:
                    r5 = flow.run("x@v1", "t", "001-01", only={"fake"}, log=lines.append)["blocks"][0]
                    check("changed code is a new key: it runs again", r5["outcome"] == "ran" and r5["key"] != r4["key"] and ran() == 4, r5)
                finally:
                    flow._CODE = was_code
                # exec: a block as a button runs it, the flow in use deciding and the button's choices on top.
                fake_ok = blocks.Block("fake2", "writes segments", ("partition",), ("segments",), str(script), (
                    blocks.Impl("f", "code", "writes good segments", argv=lambda s, u, x: [str(seg), str(runs_log), str(tmp / "good.json")]),
                    blocks.Impl("g", "code", "writes broken segments", argv=lambda s, u, x: [str(seg), str(runs_log), str(tmp / "bad.json")])))
                blocks.BLOCKS.append(fake_ok)
                try:
                    put(flow.FLOWS / "x@v1.json", {"blocks": {**full, "fake": {"impl": "f"}, "fake2": {"impl": "f"}}})
                    make_good()
                    put(tmp / "bad.json", {"text_sha256": "0" * 64, "sentences": 3, "segments": []})
                    before = ran()
                    code = flow.execute("fake2", src.book_md, "001-01", flow_id="x@v1")
                    check("exec runs the block with the flow's implementation, every time, and checks it", code == 0 and ran() == before + 1)
                    code = flow.execute("fake2", src.book_md, "001-01", impl_id="g", flow_id="x@v1")
                    check("the button's choice of implementation overrides the flow's, and an output that fails its check exits 3",
                          code == 3 and ran() == before + 2)
                    recs = sorted(flow.RUNS.glob("*-exec-fake2-*.json"))
                    last = json.loads(recs[-1].read_text(encoding="utf-8")) if recs else {}
                    check("each exec is recorded, with what was checked", last.get("impl") == "g" and last.get("checked") != "passes", last)
                    check("a unit block run without a unit is refused", flow.execute("fake2", src.book_md, None, flow_id="x@v1") == 2)
                finally:
                    blocks.BLOCKS.remove(fake_ok)
                check("only correspondences are not cached: every other block's files are declared",
                      [b.name for b in blocks.BLOCKS if not b.cache] == ["correspond"])

                # What a block writes beside its connectors, remembered and restored with them.
                was_ft, was_at = blocks.FORMAL_TAUGHT, blocks.AGDA_TAUGHT
                blocks.FORMAL_TAUGHT, blocks.AGDA_TAUGHT = tmp / "formal", tmp / "agda"
                try:
                    ident = blocks._ident("t")
                    for f in ["U001_01_S1_N1.lean", "U001_01_S2_N3.lean", "U002_01_S1_N1.lean"]:
                        (blocks.FORMAL_TAUGHT / ident).mkdir(parents=True, exist_ok=True)
                        (blocks.FORMAL_TAUGHT / ident / f).write_text("-- lean", encoding="utf-8")
                    (blocks.FORMAL_TAUGHT / "Other").mkdir(exist_ok=True)
                    (blocks.FORMAL_TAUGHT / "Other" / "U001_01_S1_N1.lean").write_text("-- another source", encoding="utf-8")
                    (blocks.AGDA_TAUGHT / ident).mkdir(parents=True)
                    (blocks.AGDA_TAUGHT / ident / "U001-01-S1-N2.agda").write_text("-- agda", encoding="utf-8")
                    got = [p.name for p in blocks.kept_proofs(src, "001-01")]
                    check("Keep's files are the unit's own Lean and Agda, of its own source", got == ["U001-01-S1-N2.agda", "U001_01_S1_N1.lean", "U001_01_S2_N3.lean"], got)
                finally:
                    blocks.FORMAL_TAUGHT, blocks.AGDA_TAUGHT = was_ft, was_at
                media = blocks.STATE / "t" / "story" / "media" / "001-01"
                media.mkdir(parents=True)
                (media / "beat1.mp4").write_bytes(b"video")
                check("a story's media is found", [p.name for p in blocks.story_media(src, "001-01")] == ["beat1.mp4"])

                extra = tmp / "extra.bin"
                fake3 = blocks.Block("fake3", "writes segments and a file beside them", ("partition",), ("segments",), str(script), (
                    blocks.Impl("f", "code", "writes good segments", argv=lambda s, u, x: [str(seg), str(runs_log), str(tmp / "good.json")]),),
                    also=lambda s, u: [extra])
                blocks.BLOCKS.append(fake3)
                try:
                    put(flow.FLOWS / "x@v1.json", {"blocks": {**full, "fake": {"impl": "f"}, "fake3": {"impl": "f"}}})
                    extra.write_bytes(b"made by the run")
                    seg.unlink()
                    r = flow.run("x@v1", "t", "001-01", only={"fake3"}, log=lines.append)["blocks"][0]
                    seg.unlink()
                    extra.unlink()
                    r2 = flow.run("x@v1", "t", "001-01", only={"fake3"}, log=lines.append)["blocks"][0]
                    check("a restore from the cache brings back the files beside the connectors too",
                          r["outcome"] == "ran" and r2["outcome"] == "from cache" and extra.read_bytes() == b"made by the run", (r, r2))
                finally:
                    blocks.BLOCKS.remove(fake3)

                gb = blocks.block("graph")
                k1 = flow.cache_key(gb, {"impl": "build"}, None, None)
                put(blocks.TAUGHT / "t" / "003-01.json", {"sittings": {"1": {"nodes": [{"id": "S1-N1", "title": "New"}]}}})
                k2 = flow.cache_key(gb, {"impl": "build"}, None, None)
                check("the graph's key is everything it reads: a node kept is a new key", k1 != k2)
            finally:
                blocks.BLOCKS.remove(fake)
                flow.CACHE, flow.RUNS = was_cache, was_runs
        finally:
            flow.FLOWS = was_flows
        # Correspondences: a run for every kept node whose Lean checked, as the app starts one.
        import correspond

        put(blocks.TAUGHT / "t" / "002-01.json", {"sittings": {"1": {"nodes": [
            {"id": "S1-N1", "title": "Checked", "check": {"checker": "lean", "status": "checked", "code": "theorem a : True := trivial"}},
            {"id": "S1-N2", "title": "Refused", "check": {"checker": "lean", "status": "refused", "code": "x"}},
            {"id": "S1-N3", "title": "In Agda", "check": {"checker": "agda", "status": "checked", "code": "y"}},
            {"id": "S1-N4", "title": "Admitted", "lean": {"status": "admitted", "lean": "theorem b : True := sorry"}}]}}})
        st = blocks.startable("t", "002-01")
        check("a run starts only from nodes whose Lean checked or was admitted, old records too",
              [n["node"] for n in st] == ["S1-N1", "S1-N4"] and st[0]["from"] == "node:t/002-01/1/S1-N1", st)
        fake = tmp / "fake_discover.py"
        fake.write_text("import json, sys\na = sys.argv\nopen(a[a.index('--out') + 1], 'w').write(json.dumps({'from': json.load(open(a[a.index('--input') + 1]))['from'], 'hypotheses': []}))\n", encoding="utf-8")
        was_d = correspond.DISCOVER
        correspond.DISCOVER = fake
        try:
            shutil.rmtree(blocks.DISCOVERIES, ignore_errors=True)
            u2 = blocks.units(src)[1] if len(blocks.units(src)) > 1 else None
            r = correspond.run(src.book_md, "002-01", "local", log=lambda m: None)
            ins = sorted(blocks.DISCOVERIES.glob("*.input.json"))
            inp = json.loads(ins[0].read_text(encoding="utf-8"))
            check("each node gets the app's input, its Lean and where it is from, and a run",
                  len(r["runs"]) == 2 and not r["failed"] and inp["lean"].startswith("theorem") and inp["from"].startswith("node:t/002-01/1/"), (r, inp))
            import re as _re
            check("its id is the app's form, so the app lists it", all(_re.match(r"^\d{8}-\d{6}-[a-z0-9]{4}$", p.name[:-len(".input.json")]) for p in ins))
            r = correspond.run(src.book_md, "002-01", "local", log=lambda m: None)
            check("a node that has a run is not run again", r["runs"] == [] and r["skipped"] == ["S1-N1", "S1-N4"], r)
            if u2 is not None:
                check("the unit's discovery passes once every startable node has a run",
                      blocks.check_unit(src, u2, ["discovery"])["discovery"]["problems"] == [])
                (sorted(blocks.DISCOVERIES.glob("*.json"))[-1]).unlink() if False else None
                for p in blocks.DISCOVERIES.glob("*.json"):
                    if not p.name.endswith(".input.json"):
                        d_ = json.loads(p.read_text(encoding="utf-8"))
                        if d_["from"].endswith("S1-N4"):
                            p.unlink()
                pr = blocks.check_unit(src, u2, ["discovery"])["discovery"]["problems"]
                check("and fails, naming it, while one has none", any("S1-N4" in x for x in pr), pr)
        finally:
            correspond.DISCOVER = was_d

        # The flow benchmark (step 4): a set freezes the source's own material, never what was derived.
        import flowbench

        was_bench = (flowbench.SETS, flowbench.ROOT, flowbench.WORK)
        flowbench.SETS, flowbench.WORK = tmp / "flowsets", tmp / "work"
        flowbench.ROOT = tmp
        try:
            (d / "transcripts").mkdir(exist_ok=True)
            (d / "transcripts" / "a.txt").write_text("words", encoding="utf-8")
            fs = flowbench.freeze("s", "t", ["001-01"])
            frozen = sorted(p.relative_to(flowbench.SETS / "s" / "source").as_posix() for p in (flowbench.SETS / "s" / "source").rglob("*") if p.is_file())
            check("a set keeps the text, partition, registration and transcripts, and nothing a stage derived",
                  "book.md" in frozen and "partition.json" in frozen and "playlist.json" in frozen and "transcripts/a.txt" in frozen
                  and not any(x.split("/")[0] in flowbench.DERIVED for x in frozen), frozen)
            check("and remembers where the source lives and each unit's text", fs["home"] == "state/t" and len(fs["units"][0]["text_sha256"]) == 64, fs)
            (tmp / "packages" / "tutor" / "config").mkdir(parents=True)
            (tmp / "packages" / "tutor" / "config" / "Models.md").write_text("models", encoding="utf-8")
            root = flowbench.make_root(tmp / "work" / "f", fs)
            check("a flow's root has the pipeline, the frozen source and nothing derived",
                  (root / "services/ingest/pipeline/flow.py").is_file() and (root / "state/t/book.md").is_file()
                  and not (root / "state/t/segments").exists(), sorted(p.name for p in root.iterdir()))
            check("outputs compare by what they say: the same cuts are the same segments",
                  flowbench._same({"cuts": [3, 7]}, {"cuts": [3, 7]}, "segment") is True and flowbench._same({"cuts": [3]}, {"cuts": [4]}, "segment") is False)
        finally:
            flowbench.SETS, flowbench.ROOT, flowbench.WORK = was_bench
    finally:
        blocks.LIBRARY, blocks.STATE, blocks.TAUGHT, blocks.GRAPH, blocks.DISCOVERIES = was
        shutil.rmtree(tmp, ignore_errors=True)
    print("\n%d failed" % FAILED)
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
