#!/usr/bin/env python3
"""Validate the tutor's configuration.

Run from the repo root after editing anything in packages/tutor/config/:

    python packages/tutor/config/validate.py

Checks that every config block parses, that the files it points at exist, that knobs and
models are well formed, and that every key is read by something that runs. Exits non-zero on
failure so it can gate a session.

**A config key nothing reads is a failure.** Config that no stage consults is dead weight that
describes behaviour the system does not have. "Read" means named in the code that runs: the
pipeline's Python (`services/ingest/pipeline/`) or the app's TypeScript (`apps/web/src/`).
"""
import glob
import os
import re
import sys

import yaml

FAILURES = []
MODELS = {"haiku", "sonnet", "opus", "local"}


def check(cond, msg):
    if cond:
        print(f"  ok    {msg}")
    else:
        print(f"  FAIL  {msg}")
        FAILURES.append(msg)
    return cond


def load_config():
    cfg = {}
    print("== config blocks ==")
    for path in sorted(glob.glob("packages/tutor/config/*.md")):
        text = open(path, encoding="utf-8").read()
        blocks = re.findall(r"```yaml\n(.*?)```", text, re.S)
        if not blocks:
            continue
        name = os.path.basename(path)[:-3]
        try:
            cfg[name] = yaml.safe_load(blocks[0])
            print(f"  ok    {path}")
        except yaml.YAMLError as exc:
            print(f"  FAIL  {path}: {exc}")
            FAILURES.append(path)
    return cfg


def check_knobs(cfg):
    print("== knobs ==")
    knobs_cfg = cfg.get("Knobs", {})
    points = set(knobs_cfg.get("evaluation_points", []))
    required = {"values", "default", "effect", "evaluated_at", "triggers"}
    for knob in knobs_cfg.get("knobs", []):
        kid = knob.get("id", "?")
        missing = required - set(knob)
        check(not missing, f"{kid} defines {sorted(required)}")
        check(not set(knob.get("evaluated_at", [])) - points, f"{kid} evaluated_at uses known evaluation points")
        check(knob.get("default") in knob.get("values", []), f"{kid} default is a legal value")


def check_sources(cfg):
    print("== sources ==")
    src = cfg.get("Sources", {})
    adapters = {a["id"] for a in src.get("adapters", [])}
    for book in src.get("books", []):
        bid = book.get("id", "?")
        check(book.get("adapter") in adapters, f"{bid} adapter '{book.get('adapter')}' is defined")
        check(os.path.isdir(book.get("path", "")), f"{bid} path {book.get('path')}")


def check_interaction(cfg):
    print("== interaction ==")
    inter = cfg.get("Interaction", {})
    channels = {c["id"] for c in inter.get("channels", [])}
    check(inter.get("channel") in channels, f"active channel '{inter.get('channel')}' is defined")
    check(bool(inter.get("invariants")), "invariants are present and non-empty")


def check_models(cfg):
    print("== models ==")
    m = cfg.get("Models", {})
    check(m.get("default") in MODELS, f"default model is one the app offers ({m.get('default')})")
    check((m.get("tutor") or {}).get("model") in MODELS, f"tutor.model is one the app offers ({(m.get('tutor') or {}).get('model')})")
    agent = (m.get("graph_agent") or {}).get("model")
    check(agent in MODELS, f"graph_agent.model is one the app offers ({agent})")
    emb = (m.get("embedding") or {}).get("model")
    check(isinstance(emb, str) and bool(emb.strip()) and " " not in emb, f"embedding.model names an Ollama model ({emb})")


def code_text():
    """Everything that runs and could read config."""
    paths = glob.glob("services/ingest/pipeline/**/*.py", recursive=True)
    paths += glob.glob("apps/web/src/**/*.ts", recursive=True) + glob.glob("apps/web/src/**/*.tsx", recursive=True)
    return "\n".join(open(p, encoding="utf-8").read() for p in paths)


def check_interconnection(cfg):
    print("== interconnection ==")
    joined = code_text()

    def walk(node, prefix=""):
        for key, value in node.items():
            yield prefix + key
            if isinstance(value, dict):
                yield from walk(value, prefix + key + ".")

    skip = {"id", "description", "note", "rationale", "frequency"}
    for adapter in cfg.get("Sources", {}).get("adapters", [])[:1]:
        for key in walk(adapter):
            leaf = key.rsplit(".", 1)[-1]
            if leaf not in skip:
                check(leaf in joined, f"adapter.{key} is read by a stage")
    for book in cfg.get("Sources", {}).get("books", [])[:1]:
        for key in book:
            if key not in skip | {"title", "author", "pdf", "roadmap_phase"}:
                check(key in joined, f"books[].{key} is read by a stage")
    # A knob nothing reads is the commonest way this grows dead weight: it sits in every
    # prompt and changes nothing.
    for knob in cfg.get("Knobs", {}).get("knobs", []):
        kid = knob.get("id", "?")
        check(kid in joined, f"knob {kid} is read by a stage")
    for key in ("channel", "hint_ladder", "invariants", "confidence_question", "checkpoint_rung",
                "uncalibrated_notice"):
        if key in cfg.get("Interaction", {}):
            check(key in joined, f"Interaction.{key} is read by a stage")
    for key in ("rungs", "question_rules", "unfamiliar_term_escape"):
        check(key in joined, f"Ladder.{key} is read by a stage")
    check("tutor" in joined and "Models.md" in joined, "Models.tutor is read by a stage")
    check('get("embedding")' in joined, "Models.embedding is read by a stage")
    check('get("graph_agent")' in joined, "Models.graph_agent is read by a stage")


def main():
    if not os.path.isdir("packages/tutor/config"):
        sys.exit("run this from the repo root")
    cfg = load_config()
    check_knobs(cfg)
    check_sources(cfg)
    check_interaction(cfg)
    check_models(cfg)
    check_interconnection(cfg)
    print()
    if FAILURES:
        print(f"{len(FAILURES)} check(s) failed")
        return 1
    print("all checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
