"use client";

/**
 * The way home, marked with a glider.
 *
 * It holds still while you read, and walks only while the pointer is on it.
 */
import { useEffect, useState } from "react";

const SIZE = 5;
const GLIDER = [1, 7, 10, 11, 12];
const STEP_MS = 170;

/** One generation on a small torus, so the glider never leaves its box. */
function next(alive: Set<number>): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < SIZE * SIZE; i++) {
    const r = Math.floor(i / SIZE);
    const c = i % SIZE;
    let n = 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        if (alive.has(((r + dr + SIZE) % SIZE) * SIZE + ((c + dc + SIZE) % SIZE))) n += 1;
      }
    }
    if (n === 3 || (n === 2 && alive.has(i))) out.add(i);
  }
  return out;
}

export function HomeLink() {
  const [alive, setAlive] = useState(() => new Set(GLIDER));
  const [walking, setWalking] = useState(false);

  useEffect(() => {
    if (!walking || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setAlive(next), STEP_MS);
    return () => clearInterval(t);
  }, [walking]);

  return (
    <a
      href="/"
      className="home-link"
      title="All sources"
      onPointerEnter={() => setWalking(true)}
      onPointerLeave={() => setWalking(false)}
    >
      <span className="home-mark" aria-hidden="true">
        {Array.from({ length: SIZE * SIZE }, (_, i) => (
          <i key={i} className={alive.has(i) ? "on" : undefined} />
        ))}
      </span>
      Sources
    </a>
  );
}
