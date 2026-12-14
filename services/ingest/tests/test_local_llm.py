"""The local model, with no Ollama running: what is sent, and what comes back."""
import io
import json
import sys
from pathlib import Path
from urllib.error import HTTPError, URLError

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import claude_cli as C  # noqa: E402
import local_llm as L  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


class _Ctx:
    def __init__(self, body):
        self.r = io.BytesIO(json.dumps(body).encode("utf-8"))

    def __enter__(self):
        return self.r

    def __exit__(self, *a):
        return False


sent = []


def ollama(req, timeout=None):
    body = json.loads(req.data.decode("utf-8"))
    sent.append(body)
    return _Ctx({"message": {"role": "assistant", "content": "<think>hmm</think> {\"boundaries\": []}"},
                 "prompt_eval_count": 120, "eval_count": 8, "total_duration": 2_500_000_000})


print("\n-- naming")
check("local names a local model", L.is_local("local") and L.is_local("local:qwen3.5:2b"))
check("and Claude's names do not", not any(L.is_local(m) for m in ("haiku", "sonnet", "opus", "", None)))
check("local means the default model", L.resolve("local") == L.DEFAULT_MODEL)
check("local:<tag> means that tag", L.resolve("local:qwen3.5:2b-q4_K_M") == "qwen3.5:2b-q4_K_M")

print("\n-- a turn")
r = L.complete("the unit", "the brief", "local", opener=ollama)
body = sent[-1]
check("the brief goes as the system message, the rest as the user's",
      [m["role"] for m in body["messages"]] == ["system", "user"]
      and body["messages"][0]["content"] == "the brief", body["messages"])
check("thinking is off and the reply is not streamed", body["think"] is False and body["stream"] is False)
check("the whole model is asked to go on the GPU", body["options"]["num_gpu"] == L.GPU_LAYERS == 99, body["options"])
check("reasoning left in the reply is taken out", r["text"] == '{"boundaries": []}', r["text"])
check("it costs nothing, and says which model answered",
      r["cost_usd"] == 0 and r["model"] == "local:" + L.DEFAULT_MODEL and r["ms"] == 2500, r)
check("and reports its tokens under the same names Claude's replies use",
      {"text", "session_id", "input_tokens", "cached_tokens", "output_tokens", "cost_usd", "model"} <= set(r)
      and r["input_tokens"] == 120 and r["output_tokens"] == 8 and r["cached_tokens"] == 0, r)

check("a short prompt gets the smallest context", L.context_for("", "hi") == L.MIN_CTX)
big = L.context_for("x" * 3000, "y" * 30000)
check("a long one gets room for itself and its reply, in steps of 1024",
      big >= 11000 // 1 and big % 1024 == 0 and big <= L.MAX_CTX, big)
check("and never more than the cap", L.context_for("", "z" * 10_000_000) == L.MAX_CTX)


def no_think(req, timeout=None):
    body = json.loads(req.data.decode("utf-8"))
    sent.append(body)
    if "think" in body:
        raise HTTPError(req.full_url, 400, "Bad Request", {},
                        io.BytesIO(b'{"error": "model does not support thinking"}'))
    return _Ctx({"message": {"content": "plain"}})


sent.clear()
check("a model with no thinking mode is asked again without the switch",
      L.complete("q", None, "local:old", opener=no_think)["text"] == "plain" and len(sent) == 2
      and "think" not in sent[1] and [m["role"] for m in sent[1]["messages"]] == ["user"], sent)


def short_gpu(req, timeout=None):
    body = json.loads(req.data.decode("utf-8"))
    sent.append(body)
    if "num_gpu" in body["options"]:
        raise HTTPError(req.full_url, 500, "Server Error", {},
                        io.BytesIO(b'{"error": "llama runner process has terminated: CUDA error: out of memory"}'))
    return _Ctx({"message": {"content": "fitted"}})


sent.clear()
check("a GPU too full for the whole model falls back to Ollama's own split",
      L.complete("q", None, "local", opener=short_gpu)["text"] == "fitted" and len(sent) == 2
      and "num_gpu" in sent[0]["options"] and "num_gpu" not in sent[1]["options"], sent)


def other_error(req, timeout=None):
    raise HTTPError(req.full_url, 404, "Not Found", {}, io.BytesIO(b'{"error": "model not found"}'))


try:
    L.complete("q", None, "local", opener=other_error)
    check("any other refusal is not retried", False)
except L.LocalError as e:
    check("any other refusal is not retried", "not found" in str(e), e)


def down(req, timeout=None):
    raise URLError("refused")


try:
    L.complete("q", None, "local", opener=down)
    check("Ollama not running is an error that says so", False)
except L.LocalError as e:
    check("Ollama not running is an error that says so", "not running" in str(e), e)

try:
    L.complete("q", None, "local", opener=lambda req, timeout=None: _Ctx({"message": {"content": "  "}}))
    check("an empty answer is an error", False)
except L.LocalError:
    check("an empty answer is an error", True)

print("\n-- streaming")


class _Lines:
    """A streamed reply: one JSON object per line, read line by line."""

    def __init__(self, objs):
        self.lines = [(json.dumps(o) + "\n").encode("utf-8") for o in objs]

    def __enter__(self):
        return iter(self.lines)

    def __exit__(self, *a):
        return False


streamed = []
seen_text = []


def streaming(req, timeout=None):
    streamed.append(json.loads(req.data.decode("utf-8")))
    return _Lines([{"message": {"content": "Over"}}, {"message": {"content": "fitting "}},
                   {"message": {"content": "is when"}},
                   {"message": {"content": ""}, "done": True, "prompt_eval_count": 50,
                    "eval_count": 3, "total_duration": 1_000_000_000}])


held_every = L.STREAM_EVERY
L.STREAM_EVERY = 0
try:
    s = L.complete("q", "b", "local", opener=streaming, on_text=seen_text.append)
finally:
    L.STREAM_EVERY = held_every
check("with on_text the reply is asked for as a stream", streamed[-1]["stream"] is True)
check("and the text so far is handed on as it grows, ending with all of it",
      seen_text[-1] == "Overfitting is when" and seen_text[0] == "Over" and len(seen_text) >= 3, seen_text)
check("the finished turn is the whole reply, with its counts",
      s["text"] == "Overfitting is when" and s["output_tokens"] == 3 and s["ms"] == 1000, s)
check("without on_text nothing streams", sent and sent[-1]["stream"] is False)


def streamed_error(req, timeout=None):
    return _Lines([{"message": {"content": "half"}}, {"error": "model ran out of memory"}])


try:
    L.complete("q", None, "local", opener=streamed_error, on_text=lambda t: None)
    check("an error part way through a stream is an error", False)
except L.LocalError as e:
    check("an error part way through a stream is an error", "out of memory" in str(e), e)

print("\n-- ready or not")
check("not running", "not running" in (L.ready(down) or ""))
check("running without the model says how to get it",
      "ollama pull" in (L.ready(lambda req, timeout=None: _Ctx({"models": [{"name": "other:1b"}]})) or ""))
check("running with it is ready",
      L.ready(lambda req, timeout=None: _Ctx({"models": [{"name": L.DEFAULT_MODEL}]})) is None)

print("\n-- through the one door every stage uses")
held = L.complete
try:
    L.complete = lambda message, system=None, model="local", timeout=900, on_text=None, schema=None, options=None: {
        "text": "from ollama", "cost_usd": 0.0, "model": "local:x"}
    check("claude_cli hands a local model to Ollama", C.complete("m", "s", "local")["text"] == "from ollama")

    def broken(message, system=None, model="local", timeout=900, on_text=None, system_local=None, schema=None, options=None, local=None):
        raise L.LocalError("Ollama is not running")
    L.complete = broken
    try:
        C.complete("m", "s", "local")
        check("and its failure is the error every stage already handles", False)
    except C.ClaudeError as e:
        check("and its failure is the error every stage already handles", "not running" in str(e))
finally:
    L.complete = held

print("\n-- a machine with no claude CLI: the local model stands in")
import tempfile  # noqa: E402

held = (L.complete, C.find_claude, L.SETTINGS)
seen = {}
try:
    def caught(message, system=None, model="local", timeout=900, on_text=None, schema=None, options=None, images=None):
        seen.update(system=system, model=model)
        return {"text": "from qwen", "cost_usd": 0.0, "model": "local"}
    L.complete = caught
    with tempfile.TemporaryDirectory() as d:
        L.SETTINGS = Path(d) / "morphe.local.json"
        C.find_claude = lambda: None
        r = C.complete("m", "claude brief", "sonnet", system_local="local brief")
        check("sonnet asked for, the local model answers", r["text"] == "from qwen" and seen["model"] == "local")
        check("with the local brief", seen["system"] == "local brief", seen)
        check("and the reply says what it stood in for", r.get("stood_in_for") == "sonnet", r)
        check("a picture to judge goes the same way", C.look("m", [], "s", "haiku").get("stood_in_for") == "haiku")

        L.SETTINGS.write_text(json.dumps({"claudeFallback": False}), encoding="utf-8")
        check("turned off in Setup, Claude stays asked for", C.stand_in("sonnet") == "sonnet")
        L.SETTINGS.write_text(json.dumps({"localModel": "qwen3.5:9b"}), encoding="utf-8")
        check("Setup's settings are read", L.machine_settings().get("localModel") == "qwen3.5:9b")
        L.SETTINGS.write_text("{not json", encoding="utf-8")
        check("a broken settings file reads as none", L.machine_settings() == {} and L.stands_in_for_claude())

        C.find_claude = lambda: "claude.exe"
        check("with the CLI here, Claude answers as before", C.stand_in("sonnet") == "sonnet")
finally:
    L.complete, C.find_claude, L.SETTINGS = held

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
