"use client";

/**
 * The confusion of tongues: text that arrives in other scripts and settles into
 * yours, a word at a time, left to right. While a reply is still being written
 * the last few words stay unsettled. With the effect off, or with reduced
 * motion, the text is simply the text.
 *
 * Purely visual: the words underneath are the words the model wrote.
 */
import { useEffect, useMemo, useState } from "react";

/** Alphabets from the tower's builders, as code point ranges. */
const SCRIPTS: [number, number][] = [
  [0x05d0, 0x05ea], // Hebrew
  [0x03b1, 0x03c9], // Greek
  [0x0430, 0x044f], // Cyrillic
  [0x0915, 0x0939], // Devanagari
  [0x0561, 0x0586], // Armenian
  [0x10d0, 0x10f0], // Georgian
  [0x16a0, 0x16ea], // Runic
  [0x1200, 0x1248], // Ge'ez
];

function scramble(word: string, seed: number): string {
  const [lo, hi] = SCRIPTS[seed % SCRIPTS.length];
  let out = "";
  for (let i = 0; i < word.length; i++) {
    out += String.fromCharCode(lo + ((seed * 31 + i * 17 + word.charCodeAt(i)) % (hi - lo)));
  }
  return out;
}

export function Tongues({ text, on, writing = false }: { text: string; on: boolean; writing?: boolean }) {
  const tokens = useMemo(() => text.split(/(\s+)/), [text]);
  const words = tokens.filter((t) => t.trim()).length;
  const [settled, setSettled] = useState(on ? 0 : words);
  const [tick, setTick] = useState(0);
  const still = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    if (!on || still) {
      setSettled(words);
      return;
    }
    const target = writing ? Math.max(0, words - 3) : words;
    if (settled >= target) return;
    const t = window.setTimeout(() => setSettled((n) => Math.min(target, n + 1)), 28);
    return () => window.clearTimeout(t);
  }, [on, still, words, writing, settled]);

  // Unsettled words keep changing script, a few times a second.
  useEffect(() => {
    if (!on || still || settled >= words) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 110);
    return () => window.clearInterval(t);
  }, [on, still, settled, words]);

  if (!on || still) return <>{text}</>;
  let w = 0;
  return (
    <>
      {tokens.map((tok, i) => {
        if (!tok.trim()) return tok;
        const n = w++;
        return n < settled ? (
          <span key={i}>{tok}</span>
        ) : (
          <span key={i} className="tg-un" aria-hidden="true">
            {scramble(tok, n + tick)}
          </span>
        );
      })}
      {settled < words && <span className="sr-only">{text}</span>}
    </>
  );
}
