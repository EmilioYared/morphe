"use client";

import { useEffect, useRef, useState } from "react";

import type { AskEntry, ChatSummary } from "@/lib/ask";
import { ModelPick } from "@/components/ModelPick";
import { Movable } from "@/components/Movable";
import { isModel, type ModelName } from "@/lib/models";
import { cleanSelection } from "@/lib/selection";

const DEFAULT_QUESTION = "What does this mean?";
function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function Entry({ e, unit }: { e: AskEntry; unit: string }) {
  const unverified = e.quotes.filter((q) => !q.found).length;
  return (
    <article className="ask-entry">
      {e.unit && e.unit !== unit && <p className="ask-in mono">asked in {e.unit}</p>}
      {e.selection && <blockquote className="ask-sel">{e.selection}</blockquote>}
      <h4>{e.question}</h4>

      {e.unanswered ? (
        <p className="ask-warn">
          Nothing matched in Wikipedia or the Python documentation, so this has no answer.
          Looked for: {e.searches.join(", ")}. Try naming the idea differently.
        </p>
      ) : (
        <>
          {!e.grounded && (
            <p className="ask-warn">
              {e.quotes.length > 0
                ? "None of this answer's quotes could be found in its sources, so treat it as unsupported."
                : "This answer quotes nothing from its sources, so treat any claim in it as unsupported."}
            </p>
          )}
          <div className="ask-body md" dangerouslySetInnerHTML={{ __html: e.html }} />
          {e.bad_citations.length > 0 && (
            <p className="ask-warn">
              Cites a source that does not exist: {e.bad_citations.map((n) => `[${n}]`).join(" ")}
            </p>
          )}
          {e.more && e.more.length > 0 && (
            <p className="ask-dim">Looked again for: {e.more.join(", ")}</p>
          )}
          <ol className="ask-sources">
            {e.sources.map((s) => {
              const quotes = e.quotes.filter((q) => q.source === s.n);
              return (
                <li key={s.n} value={s.n} className={e.cited.includes(s.n) ? "" : "unused"}>
                  <span className="ask-site mono">
                    {s.site === "python" ? "Python docs" : "Wikipedia"}
                  </span>{" "}
                  <a href={s.url} target="_blank" rel="noreferrer">
                    {s.title}
                  </a>
                  {!e.cited.includes(s.n) && <span className="ask-dim"> read, not cited</span>}
                  {quotes.map((q) => (
                    <p key={q.quote} className={q.found ? "ask-q" : "ask-q bad"}>
                      <span className="mono">{q.found ? "found in source" : "not found"}</span>{" "}
                      {q.quote}
                    </p>
                  ))}
                </li>
              );
            })}
          </ol>
          {unverified > 0 && e.grounded && (
            <p className="ask-dim">
              {unverified} of {e.quotes.length} quotes could not be found. Check those claims
              against the source.
            </p>
          )}
        </>
      )}
    </article>
  );
}

/** Questions about the lesson, answered from Wikipedia or the Python docs and kept apart from the tutor. */
export function Ask({ slug, unit, docked = false }: { slug: string; unit: string; docked?: boolean }) {
  const [asks, setAsks] = useState<AskEntry[]>([]);
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  /** The open chat. Null is a new one, which exists once its first question is asked. */
  const [chat, setChat] = useState<string | null>(null);
  /** Which model answers. Kept per browser, so a choice holds across chats and units. */
  const [model, setModel] = useState<ModelName>("local");
  useEffect(() => {
    try {
      const m = localStorage.getItem("ke.model.ask");
      if (isModel(m)) setModel(m);
    } catch {
      /* Claude's haiku, then. */
    }
  }, []);
  /** Asking before deleting: true while "Delete this chat?" is showing. */
  const [deleting, setDeleting] = useState(false);
  const [question, setQuestion] = useState("");
  const [selection, setSelection] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Morphe thinks while an answer is coming, and settles into his knot when it arrives.
  const saidBusy = useRef(false);
  useEffect(() => {
    if (busy === saidBusy.current) return;
    saidBusy.current = busy;
    window.dispatchEvent(new CustomEvent("c-librarian-busy", { detail: busy }));
  }, [busy]);
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const url = `/api/books/${slug}/ask/${unit}`;

  /** The chat list. A sitting always opens on a new chat; earlier ones are in the menu. */
  const loadChats = async (open?: string | null) => {
    try {
      const r = await fetch(`/api/books/${slug}/chats`);
      const d = (await r.json()) as { chats?: ChatSummary[]; error?: string };
      if (!d.chats) return setError(d.error ?? "Earlier chats could not be read.");
      setChats(d.chats);
      if (open !== undefined) return;
      setChat(null);
    } catch (e) {
      setError(String(e));
    }
  };

  useEffect(() => {
    void loadChats();
    // Once per source: a chat runs across that source's units.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    if (!chat) {
      setAsks([]);
      return;
    }
    let dead = false;
    setError(null);
    void (async () => {
      try {
        const r = await fetch(`/api/books/${slug}/chats/${chat}`);
        const d = (await r.json()) as { asks?: AskEntry[]; error?: string };
        if (dead) return;
        if (d.asks) {
          setAsks(d.asks);
          requestAnimationFrame(() => {
            if (log.current) log.current.scrollTop = log.current.scrollHeight;
          });
        } else setError(d.error ?? "This chat could not be read.");
      } catch (e) {
        if (!dead) setError(String(e));
      }
    })();
    return () => {
      dead = true;
    };
  }, [chat, slug]);

  useEffect(() => {
    setSelection(null);
  }, [unit]);

  useEffect(() => setDeleting(false), [chat]);

  /** Delete the open chat, then open the next most recent, or a new one. */
  const removeChat = async () => {
    if (!chat) return;
    setError(null);
    try {
      const r = await fetch(`/api/books/${slug}/chats/${chat}`, { method: "DELETE" });
      const d = (await r.json()) as { deleted?: boolean; error?: string };
      if (!d.deleted) return setError(d.error ?? "The chat could not be deleted.");
      const rest = (chats ?? []).filter((c) => c.id !== chat);
      setChats(rest);
      setDeleting(false);
      setChat(rest[0]?.id ?? null);
    } catch (e) {
      setError(String(e));
    }
  };

  // Highlighting words in the lesson or the unit is how a question starts.
  // Selections elsewhere on the page, including in this panel, are left alone.
  useEffect(() => {
    const onUp = () => {
      const s = window.getSelection();
      const text = s ? cleanSelection(s.toString()) : "";
      if (!s || !text || s.rangeCount === 0) return;
      const from = s.getRangeAt(0).commonAncestorContainer;
      const el = from instanceof Element ? from : from.parentElement;
      if (el?.closest(".tsit, .usrc")) setSelection(text);
    };
    document.addEventListener("mouseup", onUp);
    return () => document.removeEventListener("mouseup", onUp);
  }, []);

  useEffect(() => {
    if (!busy) return setSecs(0);
    const t = setInterval(() => setSecs((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const send = async () => {
    const asked = question.trim() || (selection ? DEFAULT_QUESTION : "");
    if (!asked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: asked, selection, chat, model }),
      });
      const d = (await r.json()) as { ask?: AskEntry; chat?: string; error?: string };
      if (d.ask && d.chat) {
        setAsks((a) => [...a, d.ask!]);
        if (d.chat !== chat) setChat(d.chat);
        void loadChats(d.chat);
        setQuestion("");
        setSelection(null);
        // The log's own scroll, so the lesson beside it stays where it was.
        requestAnimationFrame(() => {
          if (log.current) log.current.scrollTop = log.current.scrollHeight;
        });
      } else setError(d.error ?? `The question failed (${r.status}).`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Movable
      docked={docked}
      id="ask"
      title="Ask about this lesson"
      className="ask"
      actions={
        <>
          {chats && chats.length > 0 && (
            <select
              className="tap ask-chats"
              aria-label="Earlier chats"
              value={chat ?? ""}
              disabled={busy}
              onChange={(e) => setChat(e.target.value || null)}
            >
              {chat === null && <option value="">New chat</option>}
              {chats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title.length > 40 ? `${c.title.slice(0, 39)}…` : c.title}
                  {c.updated ? `, ${when(c.updated)}` : ""}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="tap mv-do"
            disabled={busy || chat === null}
            onClick={() => {
              setChat(null);
              setSelection(null);
              setQuestion("");
            }}
          >
            New chat
          </button>
          <button
            type="button"
            className="tap mv-do ask-del"
            disabled={busy || chat === null}
            aria-expanded={deleting}
            title="Delete this chat"
            onClick={() => setDeleting(!deleting)}
          >
            Delete
          </button>
        </>
      }
    >
      {deleting && chat && (
        <div className="ask-confirm" role="alert">
          <span>Delete this chat and every answer in it? This cannot be undone.</span>
          <button type="button" className="tap ask-del-yes" onClick={() => void removeChat()}>
            Delete chat
          </button>
          <button type="button" className="tap" onClick={() => setDeleting(false)}>
            Keep it
          </button>
        </div>
      )}
      <p className="ask-note">
        Answers come from Wikipedia and the Python documentation. The tutor doesn&apos;t see
        these questions.
      </p>

      <div className="ask-log" ref={log}>
        {asks.length === 0 && !busy && (
          <p className="ask-dim">
            {chat === null
              ? "A new chat. Highlight anything you don't follow in the lesson or the unit, or type a question below."
              : "Highlight anything you don't follow in the lesson, or type a question below."}
          </p>
        )}
        {asks.map((e) => (
          <Entry key={e.at + e.question} e={e} unit={unit} />
        ))}
      </div>

      <div className="ask-form">
        {error && (
          <p className="ask-warn" role="alert">
            {error}
          </p>
        )}
        {selection && (
          <div className="ask-picked">
            <blockquote className="ask-sel">{selection}</blockquote>
            <button className="tap" onClick={() => setSelection(null)}>
              Remove
            </button>
          </div>
        )}
        <textarea
          aria-label="Your question"
          rows={2}
          value={question}
          placeholder={selection ? DEFAULT_QUESTION : "What do you want to understand?"}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <ModelPick
          value={model}
          disabled={busy}
          className="tap ask-model"
          label="Model that answers"
          onChange={(m) => {
            setModel(m);
            try {
              localStorage.setItem("ke.model.ask", m);
            } catch {
              /* Not remembered, then. */
            }
          }}
        />
        <button
          className="tap ask-go"
          aria-busy={busy}
          disabled={busy || (!question.trim() && !selection)}
          onClick={() => void send()}
        >
          {busy ? `Looking it up… ${secs}s` : "Ask"}
        </button>
      </div>
    </Movable>
  );
}
