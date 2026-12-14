"use client";

/**
 * How it works, played. The whole system is one circuit drawn behind the page (`lib/wiring.ts`,
 * `wiringgl.ts`): a row of copper a flow, a node a stage. Scrolling is a source's journey through
 * it: the signal moves along the trace, the copper it has passed lights up and carries packets, and
 * each stage's card rises beside it as the signal arrives. The topics stay beside it, searchable;
 * a node's label, a topic or ← → takes you to a stage, and the address keeps `?topic=` so a link
 * still lands on one. With the soundtrack playing, the board moves to the music: the bass makes it
 * breathe and sends a wave along the trace, the mids hurry the packets, the highs glint in its vias.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { flatWiring, flowRgb, gpuWiring, type Draw } from "@/components/b/wiringgl";
import { FOUND_KEY } from "@/components/b/enhance/EnhanceLayer";
import { GLOSSARY, KEYS, md, StageTopic } from "@/components/c/Help";
import type { AnyFlow, AnyStage } from "@/lib/architecture";
import { layWiring, pointAt, signalAt, STEP } from "@/lib/wiring";

const WHERE: Record<string, string> = { local: "on this machine", gpu: "on the GPU", model: "by a model", person: "by you" };
const GLYPH: Record<string, string> = { local: "■", gpu: "▲", model: "◆", person: "●" };

interface Track {
  src: string;
  title: string;
  by: string;
}

/** What the music is doing, read from the analyser each frame. */
interface Levels {
  bass: number;
  mid: number;
  high: number;
  kick: number;
  avg: number;
}

const typing = (e: KeyboardEvent) => Boolean((e.target instanceof Element ? e.target : null)?.closest("input, textarea, select"));
const css = (c: number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;

export function Wiring({ flows, pipelines, topic, track, onManual }: {
  flows: AnyFlow[];
  pipelines: number;
  topic: string;
  track: Track | null;
  /** Opens the manual at a stage (How it works, in the machine). */
  onManual?: (stage: AnyStage, flow: AnyFlow) => void;
}) {
  const stations = useMemo(() => flows.flatMap((f, fi) => f.stages.map((s, i) => ({ stage: s, flow: f, fi, i }))), [flows]);
  const scene = useMemo(() => layWiring(flows.map((f) => ({ kind: f.kind, stages: f.stages.map((s) => ({ id: s.id, where: s.where })) }))), [flows]);
  const root = useRef<HTMLDivElement>(null);
  const stageEl = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const flowEl = useRef<HTMLDivElement>(null);
  const secs = useRef<(HTMLElement | null)[]>([]);
  const labels = useRef<(HTMLButtonElement | null)[]>([]);
  const rowLabels = useRef<(HTMLDivElement | null)[]>([]);
  const meter = useRef<(HTMLElement | null)[]>([]);
  const audio = useRef<{ el: HTMLAudioElement | null; an: AnalyserNode | null; buf: Uint8Array | null }>({ el: null, an: null, buf: null });
  const [active, setActive] = useState(-1);
  const [q, setQ] = useState("");
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.7);
  const [engine, setEngine] = useState<"webgpu" | "canvas" | null>(null);

  // A stage's card brought to the middle of the cards' own scroller, where the signal reads it.
  const go = (i: number, smooth = true) => {
    const el = secs.current[Math.max(0, Math.min(stations.length - 1, i))];
    const flow = flowEl.current;
    if (!el || !flow) return;
    const r = el.getBoundingClientRect();
    const box = flow.getBoundingClientRect();
    // What is measured on screen is enlarged by the page's zoom; a scroll position is not.
    const z = box.height / Math.max(1, flow.clientHeight);
    const top = flow.scrollTop + ((r.top + r.height / 2) - (box.top + box.height / 2)) / z;
    flow.scrollTo({ top, behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto" });
  };

  // A link to a stage lands on it.
  useEffect(() => {
    const at = topic.startsWith("stage:") ? stations.findIndex((s) => s.stage.id === topic.slice(6)) : -1;
    if (at >= 0) requestAnimationFrame(() => go(at, false));
    // Only on arriving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The board's labels and the screen's edges are not the cards' scroller: a wheel turned over them
  // scrolls the cards all the same.
  useEffect(() => {
    const el = root.current;
    const flow = flowEl.current;
    if (!el || !flow) return;
    const onWheel = (e: WheelEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t || flow.contains(t) || t.closest(".fbw-rail")) return;
      flow.scrollTop += e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      e.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // The address follows the stage being read, without a navigation.
  useEffect(() => {
    if (active < 0) return;
    const id = stations[active]?.stage.id;
    if (id) window.history.replaceState(window.history.state, "", `/how?topic=stage:${id}`);
  }, [active, stations]);

  // ← → step from stage to stage.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowRight") go(active + 1);
      else if (e.key === "ArrowLeft") go(active - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The board: drawn every frame while it is on screen, from where the reader is and what the music does.
  useEffect(() => {
    const c = canvas.current;
    const stage = stageEl.current;
    const scroller = flowEl.current;
    if (!c || !stage || !scroller) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let draw: Draw | null = null;
    let raf = 0;
    let gone = false;
    let seen = true;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const size = () => {
      w = stage.clientWidth;
      h = stage.clientHeight;
      // Pixels on screen for each of the page's own: the device's, times the page's zoom.
      const z = stage.getBoundingClientRect().width / Math.max(1, w);
      dpr = Math.min(2, (window.devicePixelRatio || 1) * z);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(stage);
    const io = new IntersectionObserver(([e]) => (seen = e.isIntersecting));
    io.observe(stage);

    let sigShown = scene.nodes[0]?.s ?? 0;
    let cam = { x: 0, y: 0, k: 0 };
    let last = performance.now();
    let time = 0;
    let shownActive = -2;
    const lv: Levels = { bass: 0, mid: 0, high: 0, kick: 9, avg: 0.2 };

    const listen = (dt: number) => {
      const { an, buf, el } = audio.current;
      if (!an || !buf || !el || el.paused) {
        lv.bass *= 0.9;
        lv.mid *= 0.9;
        lv.high *= 0.9;
        lv.kick += dt;
        return;
      }
      an.getByteFrequencyData(buf as Uint8Array<ArrayBuffer>);
      const band = (a: number, b: number) => {
        let t = 0;
        for (let i = a; i < b; i++) t += buf[i];
        return t / ((b - a) * 255);
      };
      const bass = band(1, 6);
      const mid = band(6, 46);
      const high = band(46, 200);
      // Quick to rise, slow to fall, as a meter's needle.
      const ease = (v: number, to: number) => (to > v ? v + (to - v) * 0.6 : v + (to - v) * 0.12);
      lv.bass = ease(lv.bass, bass);
      lv.mid = ease(lv.mid, mid);
      lv.high = ease(lv.high, Math.min(1, high * 1.8));
      lv.avg += (bass - lv.avg) * 0.02;
      lv.kick += dt;
      if (bass > lv.avg * 1.3 && bass > 0.42 && lv.kick > 0.28) lv.kick = 0;
      const bars = [lv.bass, lv.mid, lv.high];
      meter.current.forEach((m, i) => m && (m.style.transform = `scaleY(${Math.max(0.06, Math.min(1, bars[i] * 1.3))})`));
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!seen || document.hidden || !draw) return;
      if (!still) time += dt;
      listen(dt);

      // Where the reader is: the last stage whose card has passed the middle of the screen.
      // Each card's middle, measured where it is drawn, against the middle of the screen.
      const box = scroller.getBoundingClientRect();
      const mid = box.top + box.height * 0.5;
      const centre = (el: HTMLElement | null | undefined) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return r.top + r.height * 0.5;
      };
      let k = -1;
      for (let i = 0; i < secs.current.length; i++) {
        const c = centre(secs.current[i]);
        // Within a little of the middle counts as there: a jump lands to within the zoom's rounding.
        if (c !== null && c <= mid + 24) k = i;
        else break;
      }
      let f = 0;
      if (k < 0) {
        const c0 = centre(secs.current[0]);
        const top = flowEl.current?.getBoundingClientRect().top ?? box.top;
        f = c0 !== null ? Math.max(0, (mid - top) / Math.max(1, c0 - top)) : 0;
      } else {
        const a = centre(secs.current[k]);
        const b = centre(secs.current[k + 1]);
        if (a !== null && b !== null) f = (mid - a) / Math.max(1, b - a);
      }
      const sig = signalAt(scene.nodes, k, f);
      sigShown += (sig - sigShown) * (still ? 1 : 0.14);
      const at = Math.max(0, k);
      if (at !== shownActive) {
        shownActive = at;
        setActive(k < 0 ? -1 : at);
      }

      // The camera keeps the signal right of the cards, a little above the middle.
      const kk = Math.max(8, Math.min(26, (w * 0.5) / (3.6 * STEP))) * (1 + lv.bass * 0.03);
      const head = pointAt(scene.path, sigShown);
      const want = { x: head.x - (w * 0.2) / kk, y: head.y + (h * 0.04) / kk, k: kk };
      if (!cam.k) cam = want;
      const e = still ? 1 : 0.1;
      cam = { x: cam.x + (want.x - cam.x) * e, y: cam.y + (want.y - cam.y) * e, k: cam.k + (want.k - cam.k) * 0.25 };

      draw({ cx: cam.x, cy: cam.y, k: cam.k, w, h, dpr, time, sig: sigShown, bass: lv.bass, mid: lv.mid, high: lv.high, kick: still ? 9 : lv.kick });

      // The labels ride on the board, where their nodes are, right of the cards.
      const card = secs.current[Math.max(0, k)]?.firstElementChild?.getBoundingClientRect();
      const sr = stage.getBoundingClientRect();
      const clear = card ? (card.right - sr.left) / (sr.width / Math.max(1, w)) + 60 : -160;
      const toX = (x: number) => (x - cam.x) * cam.k + w / 2;
      const toY = (y: number) => (y - cam.y) * cam.k + h / 2;
      scene.nodes.forEach((n, i) => {
        const el = labels.current[i];
        if (!el) return;
        const x = toX(n.x);
        const y = toY(n.y);
        const on = x > clear && x < w + 160 && y > -40 && y < h + 40;
        el.style.visibility = on ? "visible" : "hidden";
        if (on) el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y + 16)}px) translateX(-50%)`;
      });
      scene.rows.forEach((r, i) => {
        const el = rowLabels.current[i];
        if (!el) return;
        const x = toX(r.x - r.dir * STEP * 0.9);
        const y = toY(r.y);
        el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y - 52)}px)${r.dir < 0 ? " translateX(-100%)" : ""}`;
      });
    };

    (async () => {
      const g = await gpuWiring(c, scene, still).catch(() => null);
      if (gone) return;
      draw = g ?? flatWiring(c, scene, still);
      setEngine(g ? "webgpu" : "canvas");
      raf = requestAnimationFrame(tick);
    })();
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, [scene]);

  // The soundtrack: an analyser between the file and the speakers, made on the first press.
  const toggle = async () => {
    const a = audio.current;
    if (!a.el) return;
    if (!a.an) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const src = ctx.createMediaElementSource(a.el);
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      an.smoothingTimeConstant = 0.55;
      src.connect(an);
      an.connect(ctx.destination);
      a.an = an;
      a.buf = new Uint8Array(an.frequencyBinCount);
    }
    await (a.an.context as AudioContext).resume();
    if (a.el.paused) await a.el.play();
    else a.el.pause();
  };
  useEffect(() => {
    if (audio.current.el) audio.current.el.volume = volume;
  }, [volume]);

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length
    ? stations
        .map((s, i) => ({ ...s, n: i }))
        .filter(({ stage: st }) => words.every((w) => [st.name, st.line, st.reads, st.writes, st.cost, ...st.steps, ...st.rules].join(" ").toLowerCase().includes(w)))
    : [];
  const activeFlow = active >= 0 ? stations[active].fi : 0;
  let n = -1;

  return (
    <div className="fbw" ref={root}>
      <div className="fbw-stage" ref={stageEl}>
        <canvas ref={canvas} className="fbw-gl" aria-hidden="true" />
        <div className="fbw-labels" aria-hidden="false">
          {scene.rows.map((r, i) => (
            <div key={i} ref={(el) => { rowLabels.current[i] = el; }} className="fbw-row" style={{ color: css(flowRgb(i)) }}>
              {flows[i].title}
            </div>
          ))}
          {stations.map((s, i) => (
            <button key={s.stage.id} ref={(el) => { labels.current[i] = el; }} type="button" tabIndex={-1}
              className={`fbw-label${i === active ? " on" : ""}`} style={{ ["--c" as string]: css(flowRgb(s.fi)) } as CSSProperties}
              onClick={() => go(i)} title={`${s.stage.name}: runs ${WHERE[s.stage.where] ?? s.stage.where}`}>
              <i aria-hidden="true">{GLYPH[s.stage.where] ?? "■"}</i> {s.stage.name}
            </button>
          ))}
        </div>

        <nav className="fbw-rail" aria-label="Every stage">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search every stage" aria-label="Search every stage" />
          {words.length ? (
            <ul>
              {found.map((s) => (
                <li key={s.stage.id}>
                  <button type="button" onClick={() => { setQ(""); go(s.n); }}>
                    {s.stage.name} <small>{s.flow.title}</small>
                  </button>
                </li>
              ))}
              {!found.length && <li className="fbw-none">No stage has that word in it.</li>}
            </ul>
          ) : (
            flows.map((f, fi) => {
              const first = stations.findIndex((s) => s.fi === fi);
              return (
                <div key={f.kind} className="fbw-railflow">
                  {fi === pipelines && <p className="fbw-railgroup">The rest of the system</p>}
                  {fi === 0 && <p className="fbw-railgroup">What happens to a source</p>}
                  <button type="button" className={`fbw-railhead${fi === activeFlow ? " on" : ""}`} style={{ ["--c" as string]: css(flowRgb(fi)) } as CSSProperties} onClick={() => go(first)}>
                    {f.title}
                  </button>
                  {fi === activeFlow && (
                    <ol>
                      {f.stages.map((s, i) => (
                        <li key={s.id}>
                          <button type="button" className={first + i === active ? "on" : undefined} onClick={() => go(first + i)}>
                            {s.name}
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              );
            })
          )}
        </nav>

        {track && (
          <div className={`fbw-deck${playing ? " on" : ""}`}>
            <audio ref={(el) => { audio.current.el = el; }} src={track.src} loop preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
            <button type="button" className="fbw-play" onClick={() => void toggle()} aria-label={playing ? "Pause the soundtrack" : "Play the soundtrack"}>
              {playing ? "❚❚" : "▶"}
            </button>
            <span className="fbw-track">
              <b>{track.title}</b> {track.by}
            </span>
            <span className="fbw-meter" aria-hidden="true">
              {[0, 1, 2].map((i) => <i key={i} ref={(el) => { meter.current[i] = el; }} />)}
            </span>
            <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))} aria-label="Volume" />
          </div>
        )}
        {engine === "canvas" && <p className="fbw-engine">drawn without WebGPU</p>}
      </div>

      <div className="fbw-flow" ref={flowEl}>
        <section className="fbw-intro">
          <h1 className="fbw-title">how it works</h1>
          <p className="fbw-lede">
            Follow one source through the machine. Scroll, and the signal moves along the circuit: every node a stage, every row a kind of source,
            each stage explained as the signal reaches it.
          </p>
          {track && (
            <button type="button" className={`fbw-introplay${playing ? " on" : ""}`} onClick={() => void toggle()}>
              <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
              {playing ? "Pause" : "Play"} {track.title}, by {track.by}
              <small>the board moves to it</small>
            </button>
          )}
          <p className="fbw-hint">
            Scroll, or press <kbd>→</kbd>. A label on the board, or a stage at the left, takes you there.
            {track ? " The player stays at the bottom right." : ""}
          </p>
        </section>

        {flows.map((f, fi) => (
          <div key={f.kind} className="fbw-flowpart" style={{ ["--c" as string]: css(flowRgb(fi)) } as CSSProperties}>
            <section className="fbw-head">
              <p className="fbw-kind">{fi < pipelines ? "a pipeline" : "around the pipelines"}</p>
              <h2>{f.title}</h2>
              <p>
                From {f.from} to {f.to}, in {f.stages.length} stages.
              </p>
              <p className="fbw-soft">{md(f.line)}</p>
            </section>
            {f.stages.map((st, i) => {
              n += 1;
              const idx = n;
              return (
                <section key={st.id} className={`fbw-st${idx === active ? " on" : ""}`} ref={(el) => { secs.current[idx] = el; }}>
                  <Card stage={st} flow={f} i={i} onManual={onManual} />
                </section>
              );
            })}
          </div>
        ))}

        <section className="fbw-end">
          <article className="fbw-card">
            <h2>Glossary</h2>
            <dl className="fbw-gloss">
              {GLOSSARY.map(([t, d]) => (
                <div key={t}>
                  <dt>{t}</dt>
                  <dd>{d}</dd>
                </div>
              ))}
            </dl>
          </article>
          <article className="fbw-card">
            <h2>Keyboard</h2>
            <dl className="fbw-gloss">
              {KEYS.map(([k, v]) => (
                <div key={k}>
                  <dt><kbd>{k}</kbd></dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <EnhanceHint />
          </article>
        </section>
      </div>
    </div>
  );
}

function Card({ stage, flow, i, onManual }: { stage: AnyStage; flow: AnyFlow; i: number; onManual?: (stage: AnyStage, flow: AnyFlow) => void }) {
  return (
    <article className="fbw-card">
      <p className="fbw-where">
        {flow.title}, stage {i + 1} of {flow.stages.length}
        <span>
          {GLYPH[stage.where] ?? "■"} runs {WHERE[stage.where] ?? stage.where}
        </span>
      </p>
      <h3>{stage.name}</h3>
      <p className="fbw-line">{md(stage.line)}</p>
      <dl className="fbw-io">
        <div>
          <dt>reads</dt>
          <dd>{stage.reads}</dd>
        </div>
        <div>
          <dt>writes</dt>
          <dd>{stage.writes}</dd>
        </div>
        <div>
          <dt>costs</dt>
          <dd>{stage.cost}</dd>
        </div>
      </dl>
      {onManual && (
        <p className="fbw-manual">
          <button type="button" onClick={() => onManual(stage, flow)}>
            Read this stage in the manual
          </button>
        </p>
      )}
      <details className="fbw-more">
        <summary>The whole stage: what it does, its rules, its files</summary>
        <div className="hp-topic">
          <StageTopic stage={stage} flow={flow} />
        </div>
      </details>
    </article>
  );
}

/** The easter egg's one hint: a line that says little until something has been enhanced. */
function EnhanceHint() {
  const [found, setFound] = useState<number | null>(null);
  useEffect(() => {
    try {
      setFound((JSON.parse(localStorage.getItem(FOUND_KEY) ?? "[]") as string[]).length);
    } catch {
      setFound(0);
    }
  }, []);
  if (found === null) return null;
  return (
    <p className="fbw-hintline">
      {found === 0
        ? "Some pictures here are drawn at a lower resolution than they could be."
        : `Enhanced so far: ${found} of 6. Point at a picture and type ENHANCE.`}
    </p>
  );
}
