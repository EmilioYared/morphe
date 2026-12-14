"use client";

/**
 * MORPHE's control panel: only what MORPHE reads, on one page, each change taking effect as it is
 * made, so the page itself is the preview. The screen (how much of the tube is drawn), a face for
 * each job, and the Librarian. Dreamware's applets for its desktop (colour schemes, the wallpaper,
 * mouse trails, the screen saver, the clock) change nothing here and are left out.
 */
import { useEffect, useState } from "react";

import { useDream, type Brightness } from "@/components/c/Dream";
import { THEME, readTheme, setTheme, type ThemeChoice } from "@/lib/theme";
import { FontRow } from "@/components/c/Control";
import { PIXEL_PICKS, ROLES } from "@/lib/fonts";

const SCREENS: { id: Brightness; name: string; line: string }[] = [
  { id: "bright", name: "Clear", line: "Still, light scanlines; only headings glow. Easiest to read, smoothest to scroll. The default." },
  { id: "brighter", name: "Brighter", line: "Grey text nearer white, the scanlines fainter, the corners less dark." },
  { id: "brightest", name: "Brightest", line: "No scanlines, the corners barely dark, grey text almost white." },
  { id: "as-made", name: "The whole tube", line: "As MORPHE was made: the colour mask over the picture, a bar rolling down it, a glow on every line, the picture tearing between pages. Dimmest, and slower to scroll." },
];

export function Settings() {
  const { settings, set } = useDream();
  const screen = settings.brightness ?? "bright";
  const picks = settings.fonts ?? {};
  const chosen = ROLES.filter((r) => picks[r.id] && picks[r.id] !== r.choices[0].id).length;

  return (
    <div className="fbs">
      <Appearance />
      <section className="fbs-sec" aria-labelledby="fbs-screen">
        <h2 id="fbs-screen">Screen</h2>
        <p className="fbs-line">How much of the tube is drawn over what you read. It changes as you choose.</p>
        <div className="fbs-screens" role="radiogroup" aria-labelledby="fbs-screen">
          {SCREENS.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={screen === s.id} className={`fbs-screen${screen === s.id ? " on" : ""}`} onClick={() => set({ brightness: s.id })}>
              <b>{s.name}</b>
              <span>{s.line}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="fbs-sec" aria-labelledby="fbs-fonts">
        <h2 id="fbs-fonts">Fonts</h2>
        <p className="fbs-line">
          A face for each job. {chosen === 0 ? "Every job is in MORPHE's own face." : `${chosen} of ${ROLES.length} jobs are in a face you chose.`} Faces that come
          with Windows show only where they are installed.
        </p>
        <div className="fbs-fonts" role="table" aria-label="Fonts by job">
          {ROLES.map((r) => (
            <FontRow key={r.id} role={r} pick={picks[r.id] ?? r.choices[0].id} own="MORPHE's own." onPick={(id) => set({ fonts: { ...picks, [r.id]: id } })} />
          ))}
        </div>
        <div className="fbs-acts">
          <button type="button" onClick={() => set({ fonts: {} })} disabled={chosen === 0}>
            Back to MORPHE&apos;s own
          </button>
          <button type="button" onClick={() => set({ fonts: { ...picks, ...PIXEL_PICKS } })}>
            Pixel everywhere
          </button>
        </div>
      </section>

    </div>
  );
}

const THEMES: { id: ThemeChoice; name: string; line: string }[] = [
  { id: "light", name: "Light", line: "Black ink on paper." },
  { id: "dark", name: "Dark", line: "Light ink on a dark sheet; colours stay bright." },
  { id: "browser", name: "As the browser", line: "Follows your system's setting." },
];

/** Light, dark, or whatever the browser prefers: the same choice as the rail's button. */
function Appearance() {
  const [choice, setChoice] = useState<ThemeChoice>("browser");
  useEffect(() => {
    setChoice(readTheme());
    const on = () => setChoice(readTheme());
    window.addEventListener(THEME, on);
    return () => window.removeEventListener(THEME, on);
  }, []);
  return (
    <section className="fbs-sec" aria-labelledby="fbs-look">
      <h2 id="fbs-look">Appearance</h2>
      <div className="fbs-screens" role="radiogroup" aria-labelledby="fbs-look">
        {THEMES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={choice === t.id} className={`fbs-screen${choice === t.id ? " on" : ""}`} onClick={() => setTheme(t.id)}>
            <b>{t.name}</b>
            <span>{t.line}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
