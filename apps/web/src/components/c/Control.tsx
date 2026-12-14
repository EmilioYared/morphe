"use client";

/**
 * Control Panel. Each icon opens an applet, and every change takes effect at
 * once, as you make it.
 *
 * - Color: Daydream, Midnight, or whatever the system prefers.
 * - Desktop: the wallpaper's pattern, and whether the sky says anything.
 * - Mouse: trails.
 * - Date/Time: what it can tell you, which is not quite everything.
 * - Fonts: a face for each job, from chrome to maths (`lib/fonts.ts`).
 */
import katex from "katex";
import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { useDream, type Brightness, type Pattern, type Scheme } from "@/components/c/Dream";
import { Icon } from "@/components/c/Icon";
import { Accessory } from "@/components/c/Modal";
import { Win } from "@/components/c/Win";
import { PIXEL_PICKS, ROLES, type FontPicks, type Role } from "@/lib/fonts";
import { MODEL_LABELS, MODELS, type ModelName } from "@/lib/models";

type Applet = "color" | "desktop" | "fonts" | "mouse" | "time" | "librarian" | null;

const APPLETS: { id: Exclude<Applet, null>; label: string; icon: string; line: string }[] = [
  { id: "color", label: "Color", icon: "control", line: "Changes the colours of Dreamware, including Midnight, for the dark." },
  { id: "desktop", label: "Desktop", icon: "group", line: "Changes the pattern behind every window." },
  { id: "fonts", label: "Fonts", icon: "fonts", line: "Chooses the face for each job: chrome, reading, code, maths, lettering, books." },
  { id: "mouse", label: "Mouse", icon: "eye", line: "Lets the pointer leave a trail behind it." },
  { id: "time", label: "Date/Time", icon: "clock", line: "Tells you the date and the time, as far as it knows." },
  { id: "librarian", label: "Librarian", icon: "librarian", line: "Chooses the model the Librarian answers with, and how it speaks." },
];

function Preview({ night }: { night: boolean }) {
  return (
    <div className="c-preview" data-scheme={night ? "night" : "day"} aria-hidden="true">
      <div className="cw">
        <div className="cw-title">
          <span className="cw-sys">
            <i />
          </span>
          <span className="cw-name">{night ? "Midnight" : "Daydream"}</span>
        </div>
        <div className="cw-menu">
          <span className="cm-word">File</span>
          <span className="cm-word" aria-current="page">
            Edit
          </span>
        </div>
        <div className="cw-body c-pad">
          <p>Window text</p>
          <span className="c-btn">OK</span>
        </div>
      </div>
    </div>
  );
}

function Radio<T extends string>({
  name,
  value,
  current,
  onPick,
  children,
}: {
  name: string;
  value: T;
  current: T;
  onPick: (v: T) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="c-radio">
      <input type="radio" name={name} checked={current === value} onChange={() => onPick(value)} />
      <span>{children}</span>
    </label>
  );
}

/** The face each job uses, chosen from a list, each with a line set in it. */
function Fonts({ picks, onPick }: { picks: FontPicks; onPick: (p: FontPicks) => void }) {
  const chosen = ROLES.filter((r) => picks[r.id] && picks[r.id] !== r.choices[0].id).length;
  return (
    <div className="c-pad c-applet c-fonts">
      <div className="cf-table" role="table" aria-label="Fonts by job">
        <div className="cf-row cf-head" role="row">
          <span role="columnheader">Context</span>
          <span role="columnheader">Font</span>
          <span role="columnheader">Sample</span>
        </div>
        {ROLES.map((r) => (
          <FontRow key={r.id} role={r} pick={picks[r.id] ?? r.choices[0].id}
            onPick={(id) => onPick({ ...picks, [r.id]: id })} />
        ))}
      </div>
      <div className="cf-foot">
        <p className="c-hint">
          {chosen === 0
            ? "Every job is in Dreamware's own face."
            : `${chosen} of ${ROLES.length} jobs in a face of your choosing. Faces that come with Windows show only where they are installed.`}
        </p>
        <button type="button" className="c-btn" onClick={() => onPick({ ...picks, ...PIXEL_PICKS })}>
          Pixel everywhere
        </button>
        <button type="button" className="c-btn" onClick={() => onPick({})} disabled={chosen === 0}>
          Dreamware&apos;s own
        </button>
      </div>
    </div>
  );
}

export function FontRow({ role, pick, onPick, own = "Dreamware's own." }: { role: Role; pick: string; onPick: (id: string) => void; own?: string }) {
  const choice = role.choices.find((c) => c.id === pick) ?? role.choices[0];
  // The sample is set in the face this row would give, not the one the desk has now.
  const style = { [role.variable]: choice.stack ?? undefined } as CSSProperties;
  const math = useMemo(
    () => (role.id === "math" ? katex.renderToString(role.sample, { throwOnError: false, displayMode: false }) : null),
    [role.id, role.sample],
  );
  return (
    <div className="cf-row" role="row">
      <span className="cf-role" role="cell">
        <b>{role.label}</b>
        <small>{role.line}</small>
      </span>
      <span role="cell" className="cf-pick">
        <select value={choice.id} onChange={(e) => onPick(e.target.value)} aria-label={`Font for ${role.label}`}>
          {role.choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <small>{choice.id === role.choices[0].id ? own : choice.note}</small>
      </span>
      <span role="cell" className={`cf-sample cf-${role.id}`} style={style} data-math={role.id === "math" && choice.stack ? "" : undefined}>
        {math ? <span dangerouslySetInnerHTML={{ __html: math }} /> : role.sample}
      </span>
    </div>
  );
}

function Today() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="c-pad c-applet">
      <p>
        <b>Date:</b> {now.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
      </p>
      <p>
        <b>Time:</b> {now.toLocaleTimeString()}
      </p>
      <p>
        <b>Time zone:</b> somewhere else
      </p>
      <p className="c-hint">The time cannot be changed from here. It barely changes on its own.</p>
    </div>
  );
}

export function Control() {
  const dream = useDream();
  const { settings, set } = dream;
  const [applet, setApplet] = useState<Applet>(null);
  const close = () => setApplet(null);
  const ok = (
    <div className="cd-buttons">
      <button type="button" className="c-btn c-default" onClick={close}>
        OK
      </button>
    </div>
  );

  return (
    <>
      <Win
        id="control"
        title="Control Panel"
        maximised={false}
        size={{ w: 620, h: 360 }}
        status={<span>{applet ? APPLETS.find((a) => a.id === applet)?.line : "Choose a setting to change."}</span>}
      >
        <div className="cp-grid c-pad c-control">
          {APPLETS.map((a) => (
            <button key={a.id} type="button" className="cp" title={a.line} onClick={() => setApplet(a.id)}>
              <Icon name={a.icon} />
              <span className="cp-label">{a.label}</span>
            </button>
          ))}
        </div>
      </Win>

      {applet === "color" && (
        <Accessory title="Color" onClose={close} width={540} height={600}>
          <div className="c-pad c-applet c-color">
            <fieldset>
              <legend>Brightness</legend>
              <p style={{ margin: "0 0 6px" }}>How easy the text is to read on MORPHE: its grey text, the scanlines and the glass&apos;s dark corners. Only &quot;As made&quot; is the whole tube: the colour mask over the picture, the rolling bar, the glow on every line and the picture tearing between pages. It reads less easily and scrolls more slowly.</p>
              <Radio<Brightness> name="brightness" value="as-made" current={settings.brightness ?? "bright"} onPick={(v) => set({ brightness: v })}>
                As made (the whole tube, dimmest)
              </Radio>
              <Radio<Brightness> name="brightness" value="bright" current={settings.brightness ?? "bright"} onPick={(v) => set({ brightness: v })}>
                Bright (default)
              </Radio>
              <Radio<Brightness> name="brightness" value="brighter" current={settings.brightness ?? "bright"} onPick={(v) => set({ brightness: v })}>
                Brighter
              </Radio>
              <Radio<Brightness> name="brightness" value="brightest" current={settings.brightness ?? "bright"} onPick={(v) => set({ brightness: v })}>
                Brightest (no scanlines)
              </Radio>
            </fieldset>
            <fieldset>
              <legend>Color Schemes</legend>
              <Radio<Scheme> name="scheme" value="day" current={settings.scheme} onPick={(v) => set({ scheme: v })}>
                Daydream
              </Radio>
              <Radio<Scheme> name="scheme" value="night" current={settings.scheme} onPick={(v) => set({ scheme: v })}>
                Midnight
              </Radio>
              <Radio<Scheme> name="scheme" value="auto" current={settings.scheme} onPick={(v) => set({ scheme: v })}>
                Same as the system ({dream.night ? "Midnight" : "Daydream"} now)
              </Radio>
              <Radio<Scheme> name="scheme" value="mary" current={settings.scheme} onPick={(v) => set({ scheme: v })}>
                Mary&apos;s Room (no colour, until you leave)
              </Radio>
            </fieldset>
            <div className="c-previews">
              <Preview night={false} />
              <Preview night />
            </div>
          </div>
          {ok}
        </Accessory>
      )}

      {applet === "desktop" && (
        <Accessory title="Desktop" onClose={close} width={420} height={330}>
          <div className="c-pad c-applet">
            <fieldset>
              <legend>Pattern</legend>
              <Radio<Pattern> name="pattern" value="clouds" current={settings.pattern} onPick={(v) => set({ pattern: v })}>
                Clouds
              </Radio>
              <Radio<Pattern> name="pattern" value="static" current={settings.pattern} onPick={(v) => set({ pattern: v })}>
                Static, from a television in another room
              </Radio>
              <Radio<Pattern> name="pattern" value="hallway" current={settings.pattern} onPick={(v) => set({ pattern: v })}>
                Hallway
              </Radio>
            </fieldset>
            <label className="c-check">
              <input type="checkbox" checked={settings.captions} onChange={(e) => set({ captions: e.target.checked })} />
              Words in the sky
            </label>
          </div>
          {ok}
        </Accessory>
      )}

      {applet === "fonts" && (
        <Accessory title="Fonts" onClose={close} width={740} height={680}>
          <Fonts picks={settings.fonts ?? {}} onPick={(fonts) => set({ fonts })} />
          {ok}
        </Accessory>
      )}

      {applet === "mouse" && (
        <Accessory title="Mouse" onClose={close} width={380} height={220}>
          <div className="c-pad c-applet">
            <label className="c-check">
              <input type="checkbox" checked={settings.trails} onChange={(e) => set({ trails: e.target.checked })} />
              Mouse trails
            </label>
            <p className="c-hint">The pointer leaves a few of itself behind, a moment late.</p>
          </div>
          {ok}
        </Accessory>
      )}


      {applet === "librarian" && (
        <Accessory title="Librarian" onClose={close} width={440} height={340}>
          <div className="c-pad c-applet">
            <label className="c-check">
              <input type="checkbox" checked={settings.librarian} onChange={(e) => set({ librarian: e.target.checked })} />
              The Librarian stands on the desktop
            </label>
            <label className="c-field">
              Answers with:
              <select value={settings.librarianModel} onChange={(e) => set({ librarianModel: e.target.value as ModelName })}>
                {MODELS.map((m) => (
                  <option key={m} value={m}>
                    {MODEL_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <p className="c-hint">
              Claude costs a little for every reply. The local model runs on this machine for nothing, more slowly, and
              you can watch it write.
            </p>
            <label className="c-check">
              <input type="checkbox" checked={settings.tongues} onChange={(e) => set({ tongues: e.target.checked })} />
              Replies arrive in other tongues and settle into yours
            </label>
          </div>
          {ok}
        </Accessory>
      )}

      {applet === "time" && (
        <Accessory title="Date & Time" onClose={close} width={400} height={250}>
          <Today />
          {ok}
        </Accessory>
      )}
    </>
  );
}
