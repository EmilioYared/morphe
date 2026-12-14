"use client";

/**
 * What C's views ask of their shell (`useDream()`), given on paper: settings kept per browser, a
 * message box drawn as a slip pinned over the page, the Cardfile opened as its tab and the
 * Librarian as Morphe. N is always a day scheme: black ink on paper.
 */
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import {
  DEFAULTS,
  DreamContext,
  type Alert,
  type DreamApi,
  type Settings,
} from "@/components/c/Dream";
import { fontVars, ROLES } from "@/lib/fonts";

const KEY = "fn.settings";

export function NDream({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [box, setBox] = useState<Alert | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) setSettings({ ...DEFAULTS, ...(JSON.parse(saved) as Partial<Settings>) });
    } catch {
      /* The defaults, then. */
    }
  }, []);

  // The faces chosen in Control Panel's Fonts, put in force on the root and on the desk.
  useEffect(() => {
    const vars = fontVars(settings.fonts);
    const all = ROLES.map((r) => r.variable);
    for (const el of [document.documentElement, ...document.querySelectorAll<HTMLElement>(".fn")]) {
      for (const v of all) {
        if (vars[v]) el.style.setProperty(v, vars[v]);
        else el.style.removeProperty(v);
      }
    }
  }, [settings.fonts]);

  const api: DreamApi = {
    settings,
    set: (patch) =>
      setSettings((s) => {
        const next = { ...s, ...patch };
        try {
          localStorage.setItem(KEY, JSON.stringify(next));
        } catch {
          /* Not remembered. */
        }
        return next;
      }),
    night: false,
    alert: (a) => setBox(a),
    open: (a) => {
      if (a === "librarian") router.push("/#singularity");
      else if (a === "cardfile") router.push("/cards");
    },
    exit: () => {},
    saverNow: () => {},
  };

  const close = (label: string) => {
    const b = box;
    setBox(null);
    b?.onButton?.(label);
  };

  return (
    <DreamContext.Provider value={api}>
      {children}
      {box && (
        <div className="fn-alert" role="alertdialog" aria-label={box.title}>
          <div className="fn-alert-box">
            <h2>{box.title}</h2>
            {box.lines.map((l, i) => (
              <p key={i}>{l}</p>
            ))}
            <div className="fn-alert-buttons">
              {(box.buttons ?? ["OK"]).map((b, i) => (
                <button key={b} type="button" className="fn-btn" autoFocus={i === 0} onClick={() => close(b)}>
                  {b}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </DreamContext.Provider>
  );
}
