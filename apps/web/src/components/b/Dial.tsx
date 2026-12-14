"use client";

/**
 * The channel dial of a source's room: one channel per stage, number keys tune.
 * A channel whose input does not exist yet is shown but not tunable.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export interface Channel {
  id: string;
  name: string;
  done: boolean;
  ready: boolean;
  detail: string;
}

export function Dial({ slug, channels, at }: { slug: string; channels: Channel[]; at: string }) {
  const router = useRouter();

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Shift with a digit is the top channels' (Keys), not the dial's.
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("input, textarea, select, [contenteditable='true']")) return;
      const n = Number(e.key);
      const ch = Number.isInteger(n) && n >= 1 ? channels[n - 1] : undefined;
      if (ch?.ready && ch.id !== at) router.push(`/books/${slug}?ch=${ch.id}`);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [channels, at, slug, router]);

  return (
    <nav className="fb-dial" aria-label="Channels of this source">
      {channels.map((c, i) => {
        const body = (
          <>
            <span className="fb-dial-n">{i + 1}</span>
            <span className="fb-dial-name">{c.name}</span>
            <span className={`fb-dial-led${c.done ? " on" : ""}`} aria-hidden="true" />
          </>
        );
        return c.ready ? (
          <Link
            key={c.id}
            href={`/books/${slug}?ch=${c.id}`}
            className="fb-dial-ch"
            aria-current={c.id === at ? "page" : undefined}
            title={`${c.detail} (key ${i + 1})`}
          >
            {body}
          </Link>
        ) : (
          <span key={c.id} className="fb-dial-ch off" title={`${c.detail} · not yet`}>
            {body}
          </span>
        );
      })}
    </nav>
  );
}
