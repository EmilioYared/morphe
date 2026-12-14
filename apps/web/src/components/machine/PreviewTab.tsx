"use client";

/**
 * A change seen before it is accepted: its own copy of the app (or one candidate's), served on its
 * own port and shown here in a frame at the widths it must hold at. The copy reads the same sources
 * and state as the app you use; only its code differs.
 */
import { useCallback, useEffect, useState } from "react";
import type { ChangeRecord, PreviewOf } from "@/lib/change";

/** Widths a layout must hold at: a wide screen, a laptop, the room with the machine open, a phone. */
const WIDTHS = [
  { w: 1536, label: "1536 wide screen" },
  { w: 1280, label: "1280 laptop" },
  { w: 900, label: "900 room beside the machine" },
  { w: 390, label: "390 phone" },
];

export function PreviewTab() {
  const [c, setC] = useState<ChangeRecord | null>(null);
  const [of, setOf] = useState<PreviewOf>("change");
  const [route, setRoute] = useState("/");
  const [shown, setShown] = useState("/");
  const [width, setWidth] = useState(1280);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(800);

  const read = useCallback(async () => {
    const d = (await fetch("/api/machine/change", { cache: "no-store" }).then((r) => r.json())) as { open: ChangeRecord | null };
    setC(d.open);
  }, []);

  useEffect(() => {
    void read();
    const t = setInterval(() => void read(), 2500);
    return () => clearInterval(t);
  }, [read]);

  // The frame is drawn at the chosen width and scaled down to fit the tab.
  useEffect(() => {
    if (!box) return;
    const ro = new ResizeObserver(() => setRoom(box.clientWidth));
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/machine/change", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json()) as { error?: string; change?: ChangeRecord };
      if (!r.ok) setError(d.error ?? "it did not start");
      else if (d.change) setC(d.change);
    } finally {
      setBusy(false);
    }
  };

  if (!c) return <div className="mc-prev"><p className="mc-note">No change is open: start one in the panel on the right, then preview it here before you accept it.</p></div>;

  const choices: { of: PreviewOf; label: string }[] = [
    ...(["ready", "running"].includes(c.state) ? [{ of: "change" as const, label: "The change" }] : []),
    ...(c.candidates && ["proposed", "proposing"].includes(c.state) ? c.candidates.map((k) => ({ of: k.name, label: `Candidate ${k.name.toUpperCase()}` })) : []),
  ];
  const pick = choices.some((x) => x.of === of) ? of : choices[0]?.of;
  const p = pick ? c.previews?.[pick] : undefined;
  const scale = Math.min(1, (room - 2) / width);

  return (
    <div className="mc-prev">
      <div className="mc-prev-bar">
        <div className="mc-prev-seg" role="tablist" aria-label="Which copy">
          {choices.map((x) => (
            <button key={x.of} type="button" role="tab" aria-selected={x.of === pick} className={x.of === pick ? "on" : ""} onClick={() => setOf(x.of)}>
              {x.label}
              {c.previews?.[x.of] ? <i className={c.previews[x.of]?.ready ? "up" : "wait"} aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
        <form
          className="mc-prev-route"
          onSubmit={(e) => {
            e.preventDefault();
            setShown(route.startsWith("/") ? route : `/${route}`);
          }}
        >
          <span>localhost:{p?.port ?? "…"}</span>
          <input value={route} onChange={(e) => setRoute(e.target.value)} aria-label="Page to show" spellCheck={false} />
          <button type="submit" className="ghost">Go</button>
        </form>
        <div className="mc-prev-seg" role="radiogroup" aria-label="Width">
          {WIDTHS.map((x) => (
            <button key={x.w} type="button" role="radio" aria-checked={x.w === width} className={x.w === width ? "on" : ""} title={x.label} onClick={() => setWidth(x.w)}>
              {x.w}
            </button>
          ))}
        </div>
        {pick && !p && (
          <button type="button" className="go" disabled={busy} onClick={() => void act({ action: "preview", id: c.id, of: pick })}>
            {busy ? "Starting…" : "Serve this copy"}
          </button>
        )}
        {pick && p && (
          <>
            <a className="ghost mc-prev-open" href={`http://localhost:${p.port}${shown}`} target="_blank" rel="noreferrer">Open in a tab</a>
            <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "stop-preview", id: c.id, of: pick })}>Stop</button>
          </>
        )}
      </div>
      {error && <p className="mc-chg-err">{error}</p>}
      {!pick && <p className="mc-note">This change has no copy to show yet.</p>}
      {pick && !p && (
        <p className="mc-note">
          This serves {pick === "change" ? "the change’s own copy" : `candidate ${pick.toUpperCase()}’s copy`} of the app on its own port, on the same sources and state as the app
          you use, so you can see it before you accept it. It compiles on demand: the first page takes half a minute or so.
        </p>
      )}
      {p && !p.ready && <p className="mc-note live">Starting the copy on port {p.port}…</p>}
      {p?.ready && (
        <div className="mc-prev-stage" ref={setBox}>
          <div className="mc-prev-frame" style={{ width, height: `calc((100% / ${scale.toFixed(4)}))`, transform: `scale(${scale})` }}>
            <iframe key={`${pick}-${shown}-${p.started}`} src={`http://localhost:${p.port}${shown}`} title={`Preview of ${pick}`} />
          </div>
          <p className="mc-prev-scale">
            {width}px wide{scale < 1 ? `, shown at ${Math.round(scale * 100)}%` : ""}
          </p>
        </div>
      )}
    </div>
  );
}
