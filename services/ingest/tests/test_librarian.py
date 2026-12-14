"""The Librarian keeps only doors inside the app, and answers from the brief."""
import json
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))

import claude_cli  # noqa: E402
import librarian as L  # noqa: E402

ok = failed = 0


def check(name, cond, detail=""):
    global ok, failed
    if cond:
        ok += 1
        print(f"  ok   {name}")
    else:
        failed += 1
        print(f"  FAIL {name} {detail}")


body, doors = L.actions(
    "You left it halfway.\n\nOPEN: /books/fly-in?ch=tutor | Continue the sitting\n"
    "OPEN: https://example.com | Elsewhere\nOPEN: /etc/passwd | No\nOPEN: /today | Today's list"
)
check("the OPEN lines leave the reply", body == "You left it halfway.", repr(body))
check("only doors inside the app are kept",
      [d["href"] for d in doors] == ["/books/fly-in?ch=tutor", "/today"], doors)
check("a door keeps its label", doors[0]["label"] == "Continue the sitting", doors)

p = L.prompt("what next?", [{"role": "user", "text": "hi"}, {"role": "librarian", "text": "Hello."}], "fly-in: tutor 4/8")
check("the brief, the history and the question are all in the prompt",
      "fly-in: tutor 4/8" in p and "Them: hi" in p and "You: Hello." in p and p.rstrip().endswith("You:"), p)

p = L.prompt("how is the graph built?", [], "shelf", "The knowledge graph [flow:graph]: ...")
check("the architecture goes in the prompt, after the shelf",
      "THE ARCHITECTURE" in p and p.index("THE SHELF") < p.index("THE ARCHITECTURE") < p.index("Them: how"), p)
check("no architecture, no section", "THE ARCHITECTURE" not in L.prompt("hi", [], "shelf"))
p = L.prompt("what does prince say about softmax?", [], "shelf", "", 'CONCEPT "the softmax function" ...')
check("the knowledge goes in its own section", "THE KNOWLEDGE" in p and "the softmax function" in p)
check("no knowledge, no section", "THE KNOWLEDGE" not in L.prompt("hi", [], "shelf"))
check("the Librarian is told to answer what books say from it alone", "only from it" in L.SYSTEM and "THE KNOWLEDGE" in L.SYSTEM)
_, doors = L.actions("OPEN: /formal | Diagrams\nOPEN: /how?topic=stage:graph:draft | The Draft stage\nOPEN: /world | Gone")
check("Diagrams and a Help stage are doors; the world is gone",
      [d["href"] for d in doors] == ["/formal", "/how?topic=stage:graph:draft"], doors)

long = [{"role": "user", "text": f"turn {i}"} for i in range(30)]
check("only the last turns are kept", "turn 29" in L.prompt("x", long, "") and "turn 3\n" not in L.prompt("x", long, ""))

seen = {}


def fake(message, system=None, model=None, timeout=900, on_text=None, cwd=None, system_local=None, local=None):
    seen.update(message=message, system=system, model=model, streamed=on_text is not None)
    if on_text:
        on_text("Hello")
    return {"text": "Hello.\nOPEN: /files | File Manager", "model": model or "haiku", "cost_usd": 0.001}


claude_cli.complete = fake
out = L.ask({"message": "hello", "history": [], "brief": "nothing"}, "haiku", None)
check("a reply comes back with its doors", out["text"] == "Hello." and out["actions"] == [{"href": "/files", "label": "File Manager"}], out)
check("the persona is the system prompt", "Librarian" in seen["system"] and "THE SHELF" in seen["message"])
check("Claude is not streamed", seen["streamed"] is False)

draft = Path(__file__).resolve().parent / "_librarian_draft.txt"
L.ask({"message": "hello", "brief": ""}, "local", draft)
check("the local model streams, and its draft is gone afterwards", seen["streamed"] is True and not draft.exists())

try:
    L.ask({"message": "   "}, "haiku", None)
    check("an empty message is refused", False)
except ValueError:
    check("an empty message is refused", True)

print("\n-- who answers")
check("the Librarian is the default, as before", L.system() == L.SYSTEM and "lantern" in L.SYSTEM)
check("Proteus is frontend J's voice", L.system("proteus").startswith("You are Proteus") and "deep water" in L.system("proteus"))
check("both keep the same rules", "THE SHELF below" in L.system("proteus") and "THE SHELF below" in L.SYSTEM)
check("an unknown voice is the Librarian", L.system("nobody") == L.SYSTEM)
check("Morphe the kernel is frontend S's voice", L.system("kernel").startswith("You are Morphe, the kernel") and "lab notebook" in L.system("kernel"))
check("the kernel keeps the same rules", "THE SHELF below" in L.system("kernel") and "THE SHELF below" in L.system("kernel", local=True))
check("every voice has its local twin", all(L.system(v, local=True).startswith(L.IDENTITY[v][:20]) for v in L.VOICES))
check("no placeholder is left in any brief", not any("{speech}" in L.system(v, local=lo) for v in L.VOICES for lo in (False, True)))

print(f"{ok} ok, {failed} failed")
sys.exit(1 if failed else 0)
