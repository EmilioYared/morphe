"use client";

import { useEffect, useState } from "react";

import { Viz } from "@/components/Viz";
import type { Choice, TastePiece, TasteRound, TasteSide, Vote } from "@/lib/taste";

/**
 * A taste round: each piece's two openings side by side as 1 and 2, drawn as a sitting draws a turn.
 * One question: which got the idea into you faster, and explained it better? 1, 2 or even (keys 1, 2,
 * e), and a line on why. Which version was which is shown only once the vote is in.
 */
export function Taste({ round }: { round: TasteRound }) {
  const [at, setAt] = useState(() => Math.max(0, round.pieces.findIndex((p) => !p.vote)));
  const [votes, setVotes] = useState<Map<string, Vote>>(() => new Map(round.pieces.filter((p) => p.vote).map((p) => [p.id, p.vote!])));
  const piece = round.pieces[at];
  const done = votes.size;

  async function vote(p: TastePiece, side: "left" | "right" | "even", note: string) {
    const choice: Choice = side === "even" ? "even" : (side === "left" ? p.left.run : p.right.run) === round.a ? "a" : "b";
    const r = await fetch("/api/sandbox/votes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ a: round.a, b: round.b, piece: p.id, choice, note, left: p.left.run }),
    });
    if (!r.ok) return;
    const d = (await r.json()) as { votes: Vote[] };
    setVotes(new Map(d.votes.map((v) => [v.piece, v])));
  }

  if (!piece) return <p>These two runs share no piece.</p>;
  return (
    <div className="taste">
      <nav className="taste-nav" aria-label="Pieces">
        {round.pieces.map((p, i) => (
          <button key={p.id} type="button" aria-current={i === at ? "true" : undefined} className={votes.has(p.id) ? "voted" : ""} onClick={() => setAt(i)}>
            {p.title}
          </button>
        ))}
        <span className="taste-count">
          {done} of {round.pieces.length} voted
        </span>
      </nav>
      <PieceView key={piece.id} piece={piece} vote={votes.get(piece.id) ?? null} round={round} onVote={vote} onNext={() => setAt((i) => Math.min(round.pieces.length - 1, i + 1))} />
      {done === round.pieces.length && <Tally round={round} votes={votes} />}
    </div>
  );
}

function PieceView({ piece, vote, round, onVote, onNext }: {
  piece: TastePiece;
  vote: Vote | null;
  round: TasteRound;
  onVote: (p: TastePiece, side: "left" | "right" | "even", note: string) => Promise<void>;
  onNext: () => void;
}) {
  const [note, setNote] = useState(vote?.note ?? "");
  const chosen: "left" | "right" | "even" | null = !vote ? null : vote.choice === "even" ? "even" : (vote.choice === "a" ? round.a : round.b) === piece.left.run ? "left" : "right";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
      if (e.key === "1") void onVote(piece, "left", note);
      else if (e.key === "2") void onVote(piece, "right", note);
      else if (e.key === "e") void onVote(piece, "even", note);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [piece, note, onVote]);

  return (
    <section className="taste-piece" aria-label={piece.title}>
      <h2 className="taste-title">{piece.title}</h2>
      <div className="taste-cols">
        <Side n={1} side={piece.left} reveal={Boolean(vote)} chosen={chosen === "left"} />
        <Side n={2} side={piece.right} reveal={Boolean(vote)} chosen={chosen === "right"} />
      </div>
      <div className="taste-vote">
        <p className="taste-q">Which got the idea into you faster, and explained it better?</p>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="why, in a line (optional)" rows={2} />
        <div className="taste-buttons">
          <button type="button" aria-pressed={chosen === "left"} onClick={() => void onVote(piece, "left", note)}>
            1 <kbd>1</kbd>
          </button>
          <button type="button" aria-pressed={chosen === "even"} onClick={() => void onVote(piece, "even", note)}>
            even <kbd>e</kbd>
          </button>
          <button type="button" aria-pressed={chosen === "right"} onClick={() => void onVote(piece, "right", note)}>
            2 <kbd>2</kbd>
          </button>
          {vote && (
            <button type="button" className="taste-next" onClick={onNext}>
              next piece
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

function Side({ n, side, reveal, chosen }: { n: number; side: TasteSide; reveal: boolean; chosen: boolean }) {
  return (
    <article className={`taste-side${chosen ? " chosen" : ""}`}>
      <header className="taste-side-head">
        <b>{n}</b>
        <span>{side.words} words</span>
        {reveal && <span className="taste-reveal">{side.label}</span>}
      </header>
      {side.failed ? (
        <p className="rwarn">No opening: {side.failed}</p>
      ) : (
        <div className="stext md">
          {side.parts.map((p, i) => (p.kind === "viz" ? <Viz key={i} code={p.spec} /> : <div key={i} dangerouslySetInnerHTML={{ __html: p.html }} />))}
        </div>
      )}
    </article>
  );
}

function Tally({ round, votes }: { round: TasteRound; votes: Map<string, Vote> }) {
  const all = [...votes.values()];
  const count = (c: Choice) => all.filter((v) => v.choice === c).length;
  const name = (run: string) => round.pieces[0] ? (round.pieces[0].left.run === run ? round.pieces[0].left.label : round.pieces[0].right.label) : run;
  return (
    <p className="taste-tally">
      Round done: {name(round.a)} {count("a")}, {name(round.b)} {count("b")}, even {count("even")}.
    </p>
  );
}
