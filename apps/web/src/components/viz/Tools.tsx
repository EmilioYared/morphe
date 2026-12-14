"use client";

/**
 * Figures drawn by standard tools a model already writes well: GeoGebra (interactive mathematics:
 * points you drag, sliders, vectors, functions, 3D) and Mermaid (diagrams laid out for you). Each
 * runs from this app's own copy: GeoGebra's offline bundle under /vendor/geogebra (non-commercial
 * licence, https://www.geogebra.org/license; never committed), Mermaid from node_modules.
 */
import { useEffect, useId, useRef, useState } from "react";

import { Maths } from "@/components/b/Maths";
import type { GeoGebraSpec, MermaidSpec, TikzSpec } from "@/lib/viz/spec";
import { THEME } from "@/lib/theme";

/* --- GeoGebra ---------------------------------------------------------------------------------- */

const GGB_LOADER = "/vendor/geogebra/deployggb.js";
const GGB_CODEBASE = "/vendor/geogebra/HTML5/5.0/web3d/";

interface GgbApi {
  evalCommand(cmd: string): boolean;
  setLabelVisible(name: string, visible: boolean): void;
  setFixed(name: string, fixed: boolean, selectionAllowed?: boolean): void;
  getObjectType(name: string): string;
  isIndependent(name: string): boolean;
  getXcoord(name: string): number;
  getYcoord(name: string): number;
  getZcoord?(name: string): number;
  isMoveable?(name: string): boolean;
  setCoordSystem(...n: number[]): void;
  reset(): void;
  getAllObjectNames(): string[];
}
interface GgbApplet {
  setHTML5Codebase(path: string): void;
  inject(id: string): void;
}
declare global {
  interface Window {
    GGBApplet?: new (params: object, html5: boolean) => GgbApplet;
  }
}

let loader: Promise<void> | null = null;

/**
 * Only the handles move: a free point the learner is meant to drag, and a slider. Everything built
 * from them is fixed in place, because GeoGebra lets you drag a vector or a polygon whose ends are free
 * points, which carries those points (the origin among them) off with it. A free point at the origin
 * is pinned too: the origin is not a handle.
 */
function pinAllButHandles(api: GgbApi) {
  for (const name of api.getAllObjectNames()) {
    const type = api.getObjectType(name);
    const free = api.isIndependent(name);
    const point = type === "point";
    const atOrigin = point && Math.abs(api.getXcoord(name)) < 1e-9 && Math.abs(api.getYcoord(name)) < 1e-9 && Math.abs(api.getZcoord?.(name) ?? 0) < 1e-9;
    // A free vector (a lowercase name, v=(1,1)) is dragged by its tip, like a point.
    const handle = free && ((point && !atOrigin) || type === "vector" || type === "numeric" || type === "slider" || type === "angle");
    if (!handle) api.setFixed(name, true, false);
  }
}

/** GeoGebra's scripting commands change an object rather than make one, and `evalCommand` reports
 *  false for them even when they worked; only a command that defines something is judged by it. */
const SCRIPTING = /^\s*(Set[A-Z]\w*|Show[A-Z]\w*|Hide[A-Z]\w*|Zoom[A-Z]\w*|Start[A-Z]\w*|Stop[A-Z]\w*|CenterView|Delete|Rename|Pan|UpdateConstruction|SelectObjects|ReadText|Repeat)\s*\(/;

/** The names the commands give (`A=...`, `f(x)=...`): those keep their labels; helpers GeoGebra makes
 *  for itself (a polygon's sides, a text's name) do not. */
function named(commands: string[]): Set<string> {
  const out = new Set<string>();
  for (const c of commands) {
    const m = /^\s*([A-Za-zͰ-Ͽ][\w'Ͱ-Ͽ]*)\s*(\([^)]*\))?\s*(=|:)/.exec(c);
    if (m) out.add(m[1]);
  }
  return out;
}

/** deployggb.js, once per page. */
function loadGeoGebra(): Promise<void> {
  if (window.GGBApplet) return Promise.resolve();
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = GGB_LOADER;
      s.onload = () => resolve();
      s.onerror = () => {
        loader = null;
        reject(new Error("GeoGebra is not installed in this app (public/vendor/geogebra)"));
      };
      document.head.appendChild(s);
    });
  }
  return loader;
}

export function GeoGebraFigure({ spec }: { spec: GeoGebraSpec }) {
  const host = useRef<HTMLDivElement>(null);
  const id = `ggb${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [failed, setFailed] = useState<{ n: number; cmd: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let gone = false;
    const el = host.current;
    if (!el) return;
    setReady(false);
    loadGeoGebra()
      .then(() => {
        if (gone || !window.GGBApplet) return;
        const three = spec.view === "3d";
        const applet = new window.GGBApplet(
          {
            appName: three ? "3d" : "classic",
            perspective: three ? (spec.algebra ? "AT" : "T") : spec.algebra ? "AG" : "G",
            width: Math.max(280, Math.round(el.clientWidth)),
            height: spec.height,
            showToolBar: false,
            showAlgebraInput: false,
            showMenuBar: false,
            enableRightClick: false,
            enableLabelDrags: false,
            enableShiftDragZoom: true,
            showResetIcon: false,
            language: "en",
            borderColor: "#00000000",
            appletOnLoad(api: GgbApi) {
              if (gone) return;
              const bad: { n: number; cmd: string }[] = [];
              spec.commands.forEach((cmd, i) => {
                let ok = false;
                try {
                  ok = api.evalCommand(cmd);
                } catch {
                  ok = false;
                }
                if (!ok && !SCRIPTING.test(cmd)) bad.push({ n: i + 1, cmd });
              });
              const keep = named(spec.commands);
              for (const name of api.getAllObjectNames()) if (!keep.has(name)) api.setLabelVisible(name, false);
              pinAllButHandles(api);
              // Kept on the figure for checks run in a browser: which objects can still be moved.
              (el as HTMLElement & { ggb?: GgbApi }).ggb = api;
              if (spec.window) api.setCoordSystem(...spec.window);
              setFailed(bad);
              setReady(true);
            },
          },
          true,
        );
        applet.setHTML5Codebase(GGB_CODEBASE);
        applet.inject(id);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      gone = true;
      if (el) el.innerHTML = "";
    };
  }, [spec, id, run]);

  return (
    <figure className="viz vx-tool vx-ggb">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <div className="vx-ggb-host" style={{ minHeight: spec.height }}>
        <div ref={host} id={id} />
        {!ready && !error && <p className="vx-hint vx-loading">loading GeoGebra…</p>}
      </div>
      {error && <p className="viz-bad">{error}</p>}
      {failed.length > 0 && (
        <p className="viz-bad">
          GeoGebra refused {failed.length === 1 ? "a command" : `${failed.length} commands`}:{" "}
          {failed.map((f) => `${f.n}. ${f.cmd}`).join("; ")}
        </p>
      )}
      <div className="vx-foot">
        <span className="vx-hint">drag the points and sliders; scroll to zoom, drag the background to move</span>
        <button type="button" className="vx-reset" onClick={() => setRun((n) => n + 1)}>
          reset
        </button>
      </div>
      {spec.caption && (
        <figcaption className="viz-caption">
          <Maths text={spec.caption} />
        </figcaption>
      )}
    </figure>
  );
}

/* --- Mermaid ------------------------------------------------------------------------------------ */

type MermaidModule = typeof import("mermaid").default;
let mermaidReady: Promise<MermaidModule> | null = null;

/** Mermaid, loaded only when a diagram is on the page, in its strict mode (no scripts, no clicks). */
function loadMermaid(): Promise<MermaidModule> {
  if (!mermaidReady) {
    mermaidReady = import("mermaid").then((m) => {
      m.default.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "dark",
        fontFamily: "var(--font-sans), sans-serif",
        flowchart: { htmlLabels: false },
      });
      return m.default;
    });
  }
  return mermaidReady;
}

export function MermaidFigure({ spec }: { spec: MermaidSpec }) {
  const id = `mmd${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Drawn for the sheet it sits on: drawn again when the theme changes.
  const [sheet, setSheet] = useState(0);
  useEffect(() => {
    const on = () => setSheet((n) => n + 1);
    window.addEventListener(THEME, on);
    return () => window.removeEventListener(THEME, on);
  }, []);
  useEffect(() => {
    let gone = false;
    loadMermaid()
      .then((m) => {
        const dark = document.documentElement.dataset.theme === "dark";
        m.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default", fontFamily: "var(--font-sans), sans-serif", flowchart: { htmlLabels: false } });
        return m.render(id, spec.code);
      })
      .then((r) => {
        if (!gone) {
          setSvg(r.svg);
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (!gone) setError(e instanceof Error ? e.message.split("\n").slice(0, 3).join(" ") : String(e));
        // A failed render leaves Mermaid's error box in the page; take it away.
        document.getElementById(`d${id}`)?.remove();
      });
    return () => {
      gone = true;
    };
  }, [spec.code, id, sheet]);
  return (
    <figure className="viz vx-tool vx-mermaid">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      {svg && <div className="vx-mermaid-svg" dangerouslySetInnerHTML={{ __html: svg }} />}
      {!svg && !error && <p className="vx-hint vx-loading">drawing the diagram…</p>}
      {error && <p className="viz-bad">This diagram did not draw: {error}</p>}
      {spec.caption && (
        <figcaption className="viz-caption">
          <Maths text={spec.caption} />
        </figcaption>
      )}
    </figure>
  );
}

/* --- TikZ --------------------------------------------------------------------------------------- */

/** A TikZ figure, compiled on this machine (api/tikz) and shown as an image, so nothing in it runs. */
export function TikzFigure({ spec }: { spec: TikzSpec }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    setSrc(null);
    setError(null);
    fetch("/api/tikz", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: spec.code }) })
      .then((r) => r.json() as Promise<{ svg?: string; error?: string }>)
      .then((d) => {
        if (gone) return;
        if (d.svg) setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.svg)}`);
        else setError(d.error ?? "the figure could not be compiled");
      })
      .catch((e: unknown) => !gone && setError(String(e)));
    return () => {
      gone = true;
    };
  }, [spec.code]);
  return (
    <figure className="viz vx-tool vx-tikz">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      {src && (
        <img
          className="vx-tikz-img"
          src={src}
          alt={spec.caption ?? spec.title ?? "a TikZ figure"}
          // TeX's SVG is at its printed size; shown half as large again, and never wider than the column.
          onLoad={(e) => {
            const img = e.currentTarget;
            img.style.width = `${Math.round(img.naturalWidth * 1.6)}px`;
          }}
        />
      )}
      {!src && !error && <p className="vx-hint">compiling the figure…</p>}
      {error && <p className="viz-bad">This figure did not compile: {error}</p>}
      {spec.caption && (
        <figcaption className="viz-caption">
          <Maths text={spec.caption} />
        </figcaption>
      )}
    </figure>
  );
}
