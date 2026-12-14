"use client";

/**
 * The Librarian: a hooded figure with a lantern who stands on the desktop, and
 * the window you talk to it in.
 *
 * The figure breathes, blinks and keeps its lantern lit. Now and then it says
 * something small without being asked; click it, or what it said, to talk.
 * While it thinks, letters from the tower's lost alphabets rise out of the
 * lantern.
 *
 * The conversation is kept in this browser and sent along with each message,
 * so it remembers what was said. It answers with the model Control Panel
 * names; a local model's reply is shown as it is written. A reply may offer
 * doors, which open the page they name.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { useDream } from "@/components/c/Dream";
import { MenuBar } from "@/components/c/MenuBar";
import { Accessory } from "@/components/c/Modal";
import { Tongues } from "@/components/c/Tongues";
import { localDate } from "@/components/Today";
import { isLocal, MODEL_LABELS } from "@/lib/models";

interface Turn {
  role: "user" | "librarian";
  text: string;
  actions?: { href: string; label: string }[];
  error?: boolean;
}

const BUSY = "c-librarian-busy";
const MUTTER = [
  "The lantern is for you.",
  "You left something on the third floor.",
  "Every book here is one you started.",
  "Ask me where you were.",
  "A new star came out last night.",
  "I was not asleep. I was reading.",
];
const FIRST: Turn = {
  role: "librarian",
  text: "You came back. I kept the lantern lit. Ask me what you left unfinished, what today holds, or where the sky is thin.",
};

/** 20 by 23 pixels: k outline, h hood, d the dark inside, e eyes, l lantern, f flame. */
const FIGURE = [
  "......kkkkk.........",
  ".....khhhhhk........",
  "....khhhhhhhk.......",
  "...khhhdddhhhk......",
  "...khhdddddhhk......",
  "...khdeddeddhk......",
  "...khdddddddhk......",
  "...khhdddddhhk......",
  "..khhhhhhhhhhhk.....",
  "..khhhhhhhhhhhhk....",
  ".khhhhhhhhhhhhhhk...",
  ".khhhhhhhhhhhhhhhkk.",
  ".khhhhhhhhhhhhhk..k.",
  "khhhhhhhhhhhhhhk..k.",
  "khhhhhhhhhhhhhhk.lll",
  "khhhhhhhhhhhhhhk.lfl",
  "khhhhhhhhhhhhhhk.lfl",
  "khhhhhhhhhhhhhhk.lll",
  "khhhhhhhhhhhhhhk....",
  "khhhhhhhhhhhhhhhk...",
  "khhhhhhhhhhhhhhhk...",
  "khhhhhhhhhhhhhhhhk..",
  "kkkkkkkkkkkkkkkkkk..",
];
const GLYPHS = "אבגדהαβγδλжзщभमքყᚠᚱᛟሀለ";

export function Figure({
  blink,
  thinking,
}: {
  blink: boolean;
  thinking: boolean;
}) {
  return (
    <span className={`lb-fig${thinking ? " thinking" : ""}`} aria-hidden="true">
      <svg
        viewBox="0 0 20 23"
        width={80}
        height={92}
        shapeRendering="crispEdges"
      >
        {FIGURE.flatMap((row, y) =>
          [...row].map((ch, x) => {
            if (ch === ".") return null;
            const cls = ch === "e" && blink ? "lb-d" : `lb-${ch}`;
            return (
              <rect
                key={`${x}-${y}`}
                x={x}
                y={y}
                width="1"
                height="1"
                className={cls}
              />
            );
          }),
        )}
      </svg>
      <span className="lb-glow" />
      {thinking && (
        <span className="lb-rise">
          {Array.from({ length: 6 }, (_, i) => (
            <i
              key={i}
              style={{
                animationDelay: `${i * 0.35}s`,
                left: `${(i * 7) % 18}px`,
              }}
            >
              {GLYPHS[(i * 5) % GLYPHS.length]}
            </i>
          ))}
        </span>
      )}
    </span>
  );
}

/** The figure on the desktop. Program Manager's page places it. */
export function LibrarianDesk() {
  const dream = useDream();
  const [blink, setBlink] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    const busy = (e: Event) => setThinking((e as CustomEvent<boolean>).detail);
    window.addEventListener(BUSY, busy);
    let b = 0;
    let m = 0;
    const blinker = () => {
      setBlink(true);
      window.setTimeout(() => setBlink(false), 150);
      b = window.setTimeout(blinker, 3000 + Math.random() * 4000);
    };
    const mutter = () => {
      setSaid(MUTTER[Math.floor(Math.random() * MUTTER.length)]);
      window.setTimeout(() => setSaid(null), 6000);
      m = window.setTimeout(mutter, 25000 + Math.random() * 30000);
    };
    b = window.setTimeout(blinker, 2000);
    m = window.setTimeout(mutter, 4000);
    return () => {
      window.removeEventListener(BUSY, busy);
      window.clearTimeout(b);
      window.clearTimeout(m);
    };
  }, []);

  if (!dream.settings.librarian) return null;
  return (
    <div className="lb-desk">
      {said && (
        <button
          type="button"
          className="lb-bubble"
          onClick={() => dream.open("librarian")}
        >
          {said}
        </button>
      )}
      <button
        type="button"
        className="lb-me"
        onClick={() => dream.open("librarian")}
        title="The Librarian. Click to talk."
      >
        <Figure blink={blink} thinking={thinking} />
        <span className="cp-label">Librarian</span>
      </button>
    </div>
  );
}

/** The conversation window. The shell opens it as an accessory. */
/** A question handed to the Librarian from elsewhere on the desk. It is put in the box for the
 *  learner to send, never sent for them, since sending is a model call. */
const ASK = "c-librarian-ask";
let pendingAsk: string | null = null;

export function askTheLibrarian(
  dream: { open: (a: "librarian") => void },
  question: string,
): void {
  pendingAsk = question;
  dream.open("librarian");
  window.dispatchEvent(new CustomEvent(ASK, { detail: question }));
}

/** `name` and `greeting` let a frontend give the same Librarian its own name and first words. */
export function LibrarianChat({
  onClose,
  name = "The Librarian",
  greeting,
}: {
  onClose: () => void;
  name?: string;
  greeting?: string;
}) {
  const dream = useDream();
  const model = dream.settings.librarianModel;
  const first: Turn = greeting ? { role: "librarian", text: greeting } : FIRST;
  const called = name.replace(/^The /, "the ");
  const [turns, setTurns] = useState<Turn[]>([first]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [fresh, setFresh] = useState<number>(-1);
  const [forgetting, setForgetting] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("c.librarian") ?? "null");
      if (Array.isArray(saved) && saved.length) setTurns(saved);
    } catch {
      /* A new conversation. */
    }
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [turns, draft]);

  useEffect(() => {
    if (pendingAsk) {
      setText(pendingAsk);
      pendingAsk = null;
    }
    const take = (e: Event) => {
      setText((e as CustomEvent<string>).detail);
      pendingAsk = null;
    };
    window.addEventListener(ASK, take);
    return () => window.removeEventListener(ASK, take);
  }, []);

  const keep = (next: Turn[]) => {
    try {
      localStorage.setItem("c.librarian", JSON.stringify(next.slice(-30)));
    } catch {
      /* For this visit only. */
    }
  };

  // A new conversation: the earlier turns are gone from here and from what it is sent.
  const forget = () => {
    setTurns([first]);
    keep([FIRST]);
    setFresh(-1);
    setForgetting(false);
    setText("");
  };

  const say = async () => {
    const message = text.trim();
    if (!message || busy) return;
    const before = turns;
    const withMe: Turn[] = [...turns, { role: "user", text: message }];
    setTurns(withMe);
    setText("");
    setBusy(true);
    window.dispatchEvent(new CustomEvent(BUSY, { detail: true }));
    const id = `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const poll = isLocal(model)
      ? window.setInterval(async () => {
          try {
            const r = await fetch(`/api/librarian?draft=${id}`);
            const b = (await r.json()) as { draft?: string | null };
            if (b.draft) setDraft(b.draft);
          } catch {
            /* The next poll tries again. */
          }
        }, 700)
      : 0;
    try {
      const r = await fetch("/api/librarian", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          history: before
            .filter((t) => !t.error)
            .map(({ role, text: t }) => ({ role, text: t })),
          model,
          date: localDate(),
          draft: id,
        }),
      });
      const b = (await r.json()) as {
        text?: string;
        actions?: Turn["actions"];
        error?: string;
      };
      const reply: Turn = b.error
        ? { role: "librarian", text: b.error, error: true }
        : { role: "librarian", text: b.text || "…", actions: b.actions };
      const next = [...withMe, reply];
      setTurns(next);
      setFresh(next.length - 1);
      keep(next);
    } catch (e) {
      setTurns([
        ...withMe,
        { role: "librarian", text: (e as Error).message, error: true },
      ]);
    } finally {
      if (poll) window.clearInterval(poll);
      setDraft(null);
      setBusy(false);
      window.dispatchEvent(new CustomEvent(BUSY, { detail: false }));
    }
  };

  return (
    <Accessory
      title={name}
      onClose={onClose}
      width={460}
      height={560}
      menu={
        <MenuBar
          menus={[
            {
              label: "Conversation",
              items: [
                {
                  label: "New conversation",
                  disabled: busy || turns.length <= 1,
                  onPick: () => setForgetting(true),
                },
                { label: "Choose its model…", href: "/control" },
              ],
            },
          ]}
        />
      }
      status={
        <>
          <span>
            {busy
              ? "It is looking through the shelves…"
              : "It can see your shelf, not your books."}
          </span>
          <span>{MODEL_LABELS[model]}</span>
        </>
      }
    >
      <div className="lb-chat">
        <div className="lb-log" aria-live="polite">
          {turns.map((t, i) => (
            <div
              key={i}
              className={`lb-turn ${t.role}${t.error ? " err" : ""}`}
            >
              {t.role === "librarian" && (
                <Figure blink={false} thinking={false} />
              )}
              <div className="lb-say">
                <p>
                  {t.role === "librarian" && !t.error ? (
                    <Tongues
                      text={t.text}
                      on={dream.settings.tongues && i === fresh}
                    />
                  ) : (
                    t.text
                  )}
                </p>
                {t.actions && t.actions.length > 0 && (
                  <div className="lb-doors">
                    {t.actions.map((a) => (
                      <Link
                        key={a.href}
                        href={a.href}
                        className="c-btn"
                        onClick={onClose}
                      >
                        {a.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && (
            <div className="lb-turn librarian">
              <Figure blink={false} thinking />
              <div className="lb-say">
                <p>
                  {draft ? (
                    <Tongues text={draft} on={dream.settings.tongues} writing />
                  ) : (
                    <span className="lb-dots">…</span>
                  )}
                </p>
              </div>
            </div>
          )}
          <div ref={end} />
        </div>
        <form
          className="lb-form"
          onSubmit={(e) => {
            e.preventDefault();
            void say();
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`Ask ${called}…`}
            aria-label={`Say something to ${called}`}
            disabled={busy}
            autoFocus
          />
          <button
            type="submit"
            className="c-btn c-default"
            disabled={busy || !text.trim()}
          >
            Say
          </button>
          <button
            type="button"
            className="c-btn"
            title="Start over: it forgets this conversation"
            disabled={busy || turns.length <= 1}
            onClick={() => setForgetting(true)}
          >
            New
          </button>
        </form>
        {forgetting && (
          <div
            className="lb-forget"
            role="alertdialog"
            aria-label="Start a new conversation"
          >
            <span>Start over? It will forget everything said here.</span>
            <button
              type="button"
              className="c-btn c-default"
              onClick={forget}
              autoFocus
            >
              Forget
            </button>
            <button
              type="button"
              className="c-btn"
              onClick={() => setForgetting(false)}
            >
              Keep
            </button>
          </div>
        )}
      </div>
    </Accessory>
  );
}
