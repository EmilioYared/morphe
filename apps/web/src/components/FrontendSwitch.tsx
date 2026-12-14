"use client";

/**
 * Settings > Frontend: the two looks side by side, each a small drawing of itself, the one in use
 * marked. Choosing the other redraws the whole app in it (`lib/frontends.ts`).
 */
import { useState } from "react";

import { useFrontend } from "@/components/FrontendContext";
import { FRONTENDS, switchFrontend, type Frontend } from "@/lib/frontends";

function Preview({ id }: { id: Frontend }) {
  if (id === "philos")
    return (
      <div className="fe-pv fe-pv-philos" aria-hidden="true">
        <b>SOURCES</b>
        <span className="fe-pv-row">
          <i>101</i>
          <i>102</i>
          <i>103</i>
          <i>104</i>
        </span>
        <span className="fe-pv-line" />
        <span className="fe-pv-console">› _</span>
      </div>
    );
  return (
    <div className="fe-pv fe-pv-paper" aria-hidden="true">
      <span className="fe-pv-tabs">
        <i />
        <i />
        <i />
      </span>
      <span className="fe-pv-sheet">
        <b>Sources</b>
        <span className="fe-pv-card" />
        <span className="fe-pv-card" />
      </span>
    </div>
  );
}

export function FrontendSwitch() {
  const now = useFrontend();
  const [going, setGoing] = useState<Frontend | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <section className="fe" aria-labelledby="fe-h">
      <h2 id="fe-h">Frontend</h2>
      <p className="fe-line">Two ways to draw the same app. Your sources, sittings and settings are the same in both; only the look and the way around change.</p>
      <div className="fe-cards" role="radiogroup" aria-labelledby="fe-h">
        {FRONTENDS.map((f) => {
          const on = f.id === now;
          return (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={on}
              className={on ? "fe-card on" : "fe-card"}
              disabled={Boolean(going)}
              onClick={() => {
                if (on) return;
                setGoing(f.id);
                switchFrontend(f.id).catch((e: unknown) => {
                  setGoing(null);
                  setError(e instanceof Error ? e.message : String(e));
                });
              }}
            >
              <Preview id={f.id} />
              <span className="fe-name">
                {f.name}
                {on && <em>in use</em>}
                {going === f.id && <em>switching…</em>}
              </span>
              <span className="fe-about">{f.line}</span>
            </button>
          );
        })}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
