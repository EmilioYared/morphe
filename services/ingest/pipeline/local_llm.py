"""A model running on this machine, through Ollama, as one more choice beside Claude.

Every stage asks its model through `claude_cli.complete`, and that hands any
model named `local` here, so a stage cannot tell which one answered. `local`
means `KE_LOCAL_MODEL`, else the Qwen the app's Setup pulled (`morphe.local.json`), else
Qwen3.5 4B, and `local:<tag>` names any other model Ollama has. When the `claude` CLI is
missing, a step asking for Claude runs here too (`stands_in_for_claude`).

What a small model gets wrong is still caught by the harness around it: segment
numbers are checked, a plan that loses a file is refused, and a quote is looked
for in its source. What it cannot do is understand more than it does.

Thinking is turned off. The stages ask for a short structured reply, and a
model reasoning out loud first spends the time and the context on prose that
is then thrown away.
"""
from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

HOST = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434").rstrip("/")
if not HOST.startswith("http"):
    HOST = "http://" + HOST

#: This machine's own choices, written by the app's Setup page: the Qwen it pulled, and whether a
#: step that asks for Claude runs on it when the `claude` CLI is missing. At the repository's root
#: and git-ignored, so a fresh clone has none until Setup writes it.
SETTINGS = Path(__file__).resolve().parents[3] / "morphe.local.json"


def machine_settings() -> dict:
    """What Setup wrote, or nothing when it has not run or the file cannot be read."""
    try:
        d = json.loads(SETTINGS.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


DEFAULT_MODEL = (os.environ.get("KE_LOCAL_MODEL")
                 or machine_settings().get("localModel")
                 or "qwen3.5:4b-q4_K_M")


def stands_in_for_claude() -> bool:
    """Whether a step asking for Claude runs here instead when the `claude` CLI is missing.

    On unless Setup turned it off: a machine with only Ollama should still run every stage,
    more slowly and less well, rather than stop at the first one written for Claude.
    """
    return machine_settings().get("claudeFallback", True) is not False
#: Working memory the model is given, at most. A long prompt is given what it
#: needs; past what fits on the GPU, Ollama runs the rest from RAM, more slowly.
MAX_CTX = int(os.environ.get("KE_LOCAL_CTX", "32768"))
MIN_CTX = 4096
#: Room left for the reply.
REPLY_TOKENS = 3072
#: How long the model stays loaded after a call, so the next one starts at once.
KEEP_ALIVE = "15m"
#: Layers put on the GPU. Left to itself, Ollama put under half of Qwen3.5 4B on a
#: 4 GB GTX 1650 and left 1.5 GB of it unused, so the CPU did most of the writing at
#: about 9 tokens a second. All of it fits, even with 32k tokens of context, and
#: writes at 33 to 38. Should the GPU be short, a request falls back to Ollama's own
#: split rather than failing. A number lower than the model's layers splits it.
GPU_LAYERS = int(os.environ.get("KE_LOCAL_GPU_LAYERS", "99"))


class LocalError(RuntimeError):
    """The local model could not be reached or did not answer."""


def is_local(model: str | None) -> bool:
    return bool(model) and (model == "local" or model.startswith(("local:", "ollama:")))


def resolve(model: str) -> str:
    """The Ollama tag a `local` model name stands for."""
    if model == "local":
        return DEFAULT_MODEL
    return model.split(":", 1)[1]


def context_for(system: str, message: str) -> int:
    """Enough working memory for this prompt and its reply, in steps of 1024 tokens.

    A token is roughly three characters of code and four of prose, so this counts
    three, erring towards more room.
    """
    need = (len(system) + len(message)) // 3 + REPLY_TOKENS
    return max(MIN_CTX, min(MAX_CTX, -(-need // 1024) * 1024))


#: How often, at most, the text so far is handed on while a reply streams.
STREAM_EVERY = 0.25


def _read_stream(r, on_text) -> dict:
    """A streamed reply, one JSON object per line, handing on the text as it grows."""
    pieces: list[str] = []
    last = 0.0
    final: dict = {}
    for raw in r:
        line = raw.strip()
        if not line:
            continue
        obj = json.loads(line)
        if obj.get("error"):
            raise LocalError(str(obj["error"]))
        pieces.append((obj.get("message") or {}).get("content") or "")
        now = time.monotonic()
        if now - last >= STREAM_EVERY:
            on_text("".join(pieces))
            last = now
        if obj.get("done"):
            final = obj
            break
    text = "".join(pieces)
    on_text(text)
    return dict(final, message={"role": "assistant", "content": text})


def _post(path: str, body: dict, opener, timeout: int, on_text=None) -> dict:
    req = Request(HOST + path, data=json.dumps(body).encode("utf-8"),
                  headers={"Content-Type": "application/json"}, method="POST")
    try:
        with opener(req, timeout=timeout) as r:
            if on_text is not None:
                return _read_stream(r, on_text)
            return json.loads(r.read().decode("utf-8"))
    except HTTPError as e:
        detail = ""
        try:
            detail = json.loads(e.read().decode("utf-8")).get("error", "")
        except Exception:  # noqa: BLE001
            pass
        raise LocalError(detail or "Ollama refused the request: %s" % e) from e
    except (URLError, OSError) as e:
        raise LocalError("Ollama is not running at %s. Start it, then try again." % HOST) from e
    except ValueError as e:
        raise LocalError("Ollama gave an answer that could not be read.") from e


def complete(message: str, system: str | None = None, model: str = "local",
             timeout: int = 900, opener=urlopen, on_text=None, schema: dict | None = None,
             options: dict | None = None, images: list | None = None) -> dict:
    """One turn from the local model, in the shape `claude_cli.complete` returns.

    With `on_text`, the reply streams, and `on_text` is handed the text so far
    as it grows, a few times a second. With `schema`, a JSON schema, Ollama holds the
    reply to it as it is written, so a small model cannot answer in the wrong shape.
    `options` are Ollama's own (temperature, seed...), laid over the defaults. `images`, paths to
    pictures, go with the message: Qwen3.5 reads them (a rendered frame to check, to judge).
    """
    tag = resolve(model)
    messages = ([{"role": "system", "content": system}] if system and system.strip() else [])
    messages.append({"role": "user", "content": message})
    if images:
        import base64
        from pathlib import Path
        messages[-1]["images"] = [base64.b64encode(Path(p).read_bytes()).decode("ascii") for p in images]
    body = {"model": tag, "messages": messages, "stream": on_text is not None, "think": False,
            "keep_alive": KEEP_ALIVE,
            "options": {"num_ctx": context_for(system or "", message), "num_gpu": GPU_LAYERS,
                        **(options or {})}}
    if schema is not None:
        body["format"] = schema
    for _ in range(3):
        try:
            d = _post("/api/chat", body, opener, timeout, on_text)
            break
        except LocalError as e:
            said = str(e).lower()
            # A model with no thinking mode refuses the switch rather than ignoring it.
            if "think" in said and "think" in body:
                body.pop("think")
            # The whole model did not fit beside whatever else is using the GPU.
            elif "num_gpu" in body["options"] and any(
                    w in said for w in ("memory", "cuda", "vram", "allocate", "runner")):
                body["options"].pop("num_gpu")
            else:
                raise
    else:
        raise LocalError("The local model could not be loaded.")
    if d.get("error"):
        raise LocalError(str(d["error"]))
    text = ((d.get("message") or {}).get("content") or "")
    # Some builds still put their reasoning in the reply.
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
    if not text:
        raise LocalError("The local model gave an empty answer.")
    # The same keys `claude_cli.complete` returns, so a caller that records token
    # counts, as the sitting does, reads them the same way from either model.
    return {"text": text, "session_id": None,
            "input_tokens": int(d.get("prompt_eval_count") or 0), "cached_tokens": 0,
            "output_tokens": int(d.get("eval_count") or 0),
            "cost_usd": 0.0, "model": "local:%s" % tag,
            "ms": int((d.get("total_duration") or 0) / 1e6)}


def ready(opener=urlopen, model: str = "local") -> str | None:
    """Why a local model (`local`, or `local:<tag>`) cannot be used, or None when it can."""
    tag = resolve(model)
    try:
        with opener(Request(HOST + "/api/tags"), timeout=5) as r:
            tags = json.loads(r.read().decode("utf-8")).get("models") or []
    except (URLError, OSError, ValueError):
        return "Ollama is not running at %s." % HOST
    if not any(t.get("name") == tag or t.get("model") == tag for t in tags):
        return "Ollama is running but does not have %s. Run: ollama pull %s" % (tag, tag)
    return None


if __name__ == "__main__":
    import sys
    problem = ready()
    print(json.dumps({"ready": problem is None, "problem": problem, "model": DEFAULT_MODEL,
                      "host": HOST}))
    sys.exit(0 if problem is None else 1)
