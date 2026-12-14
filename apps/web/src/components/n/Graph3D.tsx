"use client";

/**
 * The knowledge graph in three dimensions, two ways (graph3d.py lays it out):
 *
 * - Abstraction: every piece kept is a pillar of its levels, from what the tutor said at the bottom,
 *   through the mathematics and its form in homotopy type theory, to its proof; the structures it is
 *   an instance of float above. Pieces about the same thing stand together on the floor. A
 *   correspondence is an arc between two pillars at proof height, labelled with its claim.
 * - Composition: what is made of what. Parts stand on the floor; a composite rises above its parts,
 *   a storey a level of composition.
 *
 * Clicking anything shows it and its own connections only; clicking the empty floor shows everything
 * again. The source filter is one for both views, and remembered. three.js draws (loaded only here);
 * the panel beside it reads a level in full.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { G3Data, G3Piece } from "@/app/api/graph/3d/route";
import { Maths } from "@/components/c/Taught";

type Mode = "ab" | "co";
type Level = "words" | "math" | "form" | "check";
type Focus = { kind: "piece"; id: string } | { kind: "structure"; name: string } | { kind: "corr"; index: number } | null;
type Panel = { kind: "level"; id: string; level: Level } | { kind: "structure"; name: string } | { kind: "corr"; index: number } | { kind: "comp"; index: number } | null;

const LEVELS: { key: Level; name: string; say: string; color: number }[] = [
  { key: "words", name: "Taught", say: "the tutor's words, beside the book's", color: 0xffe066 },
  { key: "math", name: "Mathematics", say: "stated, and read in plain English", color: 0x74c0fc },
  { key: "form", name: "HoTT form", say: "types, maps and laws, in the shape it was taught", color: 0xb197fc },
  { key: "check", name: "Proof", say: "checked in Lean or Agda", color: 0x8ce99a },
];
const BOX = 10;
const STEP = 13;
const PROOF_Y = 3 * STEP + BOX / 2;
const SOURCE_COLORS = [0xffd84a, 0x74c0fc, 0xff8787, 0x8ce99a, 0xffa94d, 0xe599f7, 0x63e6be, 0xadb5bd];
const HIDDEN_KEY = "n.graph3d.hidden";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** What one click keeps on screen: the thing and its own connections. */
function keptBy(d: G3Data, mode: Mode, focus: Focus): { pieces: Set<string>; structures: Set<string>; corrs: Set<number>; comps: Set<number> } | null {
  if (!focus) return null;
  const pieces = new Set<string>();
  const structures = new Set<string>();
  const corrs = new Set<number>();
  const comps = new Set<number>();
  if (focus.kind === "piece") {
    pieces.add(focus.id);
    if (mode === "ab") {
      const p = d.pieces.find((x) => x.id === focus.id);
      p?.structures.forEach((s) => structures.add(s.name));
      d.correspondences.forEach((c, k) => {
        if (c.from === focus.id || c.to === focus.id) {
          corrs.add(k);
          pieces.add(c.from);
          if (c.to_kept) pieces.add(c.to);
        }
      });
    } else {
      d.compositions.forEach((c, k) => {
        if (c.composite === focus.id || c.parts.includes(focus.id)) {
          comps.add(k);
          pieces.add(c.composite);
          c.parts.forEach((p) => pieces.add(p));
        }
      });
    }
  } else if (focus.kind === "structure") {
    structures.add(focus.name);
    d.structures.find((s) => s.name === focus.name)?.holds.forEach((h) => pieces.add(h.id));
  } else if (focus.kind === "corr") {
    const c = d.correspondences[focus.index];
    corrs.add(focus.index);
    pieces.add(c.from);
    if (c.to_kept) pieces.add(c.to);
  }
  return { pieces, structures, corrs, comps };
}

export function Graph3D() {
  const [data, setData] = useState<G3Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("ab");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<Focus>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [find, setFind] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  // The scene's machinery, made once three.js has loaded.
  const engine = useRef<null | {
    rebuild: (d: G3Data, mode: Mode, hidden: Set<string>, keep: ReturnType<typeof keptBy>, reset: boolean) => void;
    flyTo: (x: number, y: number, z: number) => void;
    dispose: () => void;
  }>(null);
  const onPick = useRef<(u: Record<string, unknown> | null) => void>(() => {});
  const lastMode = useRef<Mode | null>(null);

  useEffect(() => {
    try {
      const h = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]") as string[];
      setHidden(new Set(h));
    } catch {
      /* Every source, then. */
    }
    void fetch("/api/graph/3d", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: G3Data & { error?: string }) => (d.error ? setError(d.error) : setData(d)))
      .catch((e) => setError(String(e)));
  }, []);

  const sources = useMemo(() => [...new Set((data?.pieces ?? []).map((p) => p.source))].sort(), [data]);
  const color = useCallback((s: string) => SOURCE_COLORS[Math.max(0, sources.indexOf(s)) % SOURCE_COLORS.length], [sources]);

  // Load three.js and set the scene up once the stage is on the page (it is not while the data loads).
  const ready = data !== null;
  useEffect(() => {
    const el = stageRef.current;
    if (!ready || !el) return;
    let dead = false;
    void (async () => {
      const THREE = await import("three");
      const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
      const { CSS2DRenderer, CSS2DObject } = await import("three/examples/jsm/renderers/CSS2DRenderer.js");
      if (dead) return;
      const paper = getComputedStyle(el).getPropertyValue("--n-paper").trim() || "#f4f1e8";
      // Edges and lines in the page's own ink, so they read on a light sheet and a dark one.
      const ink = new THREE.Color(getComputedStyle(el).getPropertyValue("--n-text").trim() || "#111111");
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(2, devicePixelRatio));
      renderer.setClearColor(new THREE.Color(paper));
      el.appendChild(renderer.domElement);
      const labels = new CSS2DRenderer();
      Object.assign(labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
      el.appendChild(labels.domElement);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, 1, 1, 40000);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      scene.add(new THREE.AmbientLight(0xffffff, 2.4));
      const sun = new THREE.DirectionalLight(0xffffff, 1.6);
      sun.position.set(1, 2, 1.2);
      scene.add(sun);
      let world: InstanceType<typeof THREE.Group> | null = null;
      let pickables: InstanceType<typeof THREE.Object3D>[] = [];
      let near: InstanceType<typeof CSS2DObject>[] = [];
      let fly: InstanceType<typeof THREE.Vector3> | null = null;
      let side = 160;

      const size = () => {
        const w = el.clientWidth, h = el.clientHeight;
        renderer.setSize(w, h);
        labels.setSize(w, h);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(size);
      ro.observe(el);
      size();

      const label = (html: string, cls: string, x: number, y: number, z: number) => {
        const d = document.createElement("div");
        d.className = `g3-lbl ${cls}`;
        d.innerHTML = html;
        const o = new CSS2DObject(d);
        o.position.set(x, y, z);
        return o;
      };
      const block = (w: number, h: number, dpt: number, c: number, opacity = 1) => {
        const geo = new THREE.BoxGeometry(w, h, dpt);
        const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: c, flatShading: true, transparent: opacity < 1, opacity }));
        m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: ink, transparent: true, opacity: Math.min(1, opacity + 0.2) })));
        return m;
      };
      const segment = (a: number[], b: number[], c: number, status: string, opacity: number) => {
        const mat = status === "proved"
          ? new THREE.LineBasicMaterial({ color: c, transparent: true, opacity })
          : new THREE.LineDashedMaterial({ color: c, transparent: true, opacity, dashSize: status === "checked" ? 4 : 1.2, gapSize: status === "checked" ? 2.5 : 2.2 });
        const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]), mat);
        l.computeLineDistances();
        return l;
      };

      const floor = (height: number, guides: [number, string][]) => {
        const s = side * 1.15;
        const sheet = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false }));
        sheet.rotation.x = -Math.PI / 2;
        sheet.userData = { floor: true };
        world!.add(sheet);
        pickables.push(sheet);
        world!.add(new THREE.GridHelper(s, 12, 0x999999, 0xcccccc));
        world!.add(label("meaning across the floor: what is about the same thing stands together", "guide", 0, 0, s / 2 + 10));
        for (const [y, t] of guides) world!.add(label(esc(t), "guide", -s / 2 - 4, y, -s / 2));
        world!.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-s / 2, 0, -s / 2), new THREE.Vector3(-s / 2, height, -s / 2)]), new THREE.LineBasicMaterial({ color: ink })));
      };

      const rebuild = (d: G3Data, m: Mode, hid: Set<string>, keep: ReturnType<typeof keptBy>, reset: boolean) => {
        if (world) scene.remove(world);
        labels.domElement.replaceChildren();
        world = new THREE.Group();
        scene.add(world);
        pickables = [];
        near = [];
        side = d.side;
        const show = (p: G3Piece) => !hid.has(p.source) && (!keep || keep.pieces.has(p.id));
        const nearLabel = (o: InstanceType<typeof CSS2DObject>) => {
          o.visible = false;
          near.push(o);
          world!.add(o);
        };
        let height = 0;
        if (m === "ab") {
          const structY = PROOF_Y + Math.max(70, side * 0.28);
          height = structY;
          floor(structY, [...(d.pieces.length <= 30 ? LEVELS.map((l, k) => [k * STEP + BOX / 2, l.name] as [number, string]) : []), [structY, "Structures"]]);
          const at = new Map<string, G3Piece>();
          for (const p of d.pieces) {
            if (!show(p)) continue;
            at.set(p.id, p);
            LEVELS.forEach((l, k) => {
              const none = l.key === "check" && !p.check.checker;
              const c = l.key === "check" ? (p.check.status === "checked" ? 0x8ce99a : p.check.status === "admitted" ? 0xffe066 : 0xdddddd) : l.color;
              const b = block(BOX, BOX, BOX, c, none ? 0.25 : 1);
              b.position.set(p.x, k * STEP + BOX / 2, p.z);
              b.userData = { kind: "level", id: p.id, level: l.key };
              world!.add(b);
              pickables.push(b);
            });
            world!.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, PROOF_Y, p.z)]), new THREE.LineBasicMaterial({ color: ink })));
            nearLabel(label(esc(p.title), "piece", p.x, PROOF_Y + BOX, p.z));
          }
          for (const s of d.structures) {
            if (keep && !keep.structures.has(s.name)) continue;
            const held = s.holds.filter((h) => at.has(h.id));
            if (!held.length) continue;
            const b = block(26, 8, 14, 0x9b7cf0);
            b.position.set(s.x, structY, s.z);
            b.userData = { kind: "structure", name: s.name };
            world!.add(b);
            pickables.push(b);
            world!.add(label(esc(s.name), "structure", s.x, structY + 9, s.z));
            for (const h of held) {
              const p = at.get(h.id)!;
              world!.add(segment([p.x, PROOF_Y + BOX / 2, p.z], [s.x, structY - 4, s.z], 0x7048e8, h.status, keep ? 0.8 : 0.28));
            }
          }
          const outside = new Map<string, number[]>();
          d.correspondences.forEach((c, k) => {
            if (keep && !keep.corrs.has(k)) return;
            const a = at.get(c.from);
            if (!a) return;
            let b: number[] | undefined = c.to_kept ? (at.get(c.to) ? [at.get(c.to)!.x, at.get(c.to)!.z] : undefined) : undefined;
            if (!c.to_kept) {
              if (!outside.has(c.to)) {
                const o = [a.x + 26, a.z + 26 + outside.size * 4];
                const mb = block(BOX, BOX, BOX, 0xcccccc);
                mb.position.set(o[0], PROOF_Y, o[1]);
                mb.userData = { kind: "corr", index: k };
                world!.add(mb);
                pickables.push(mb);
                nearLabel(label("Mathlib: " + esc(c.to.replace(/^mathlib:/, "")), "piece", o[0], PROOF_Y + BOX, o[1]));
                outside.set(c.to, o);
              }
              b = outside.get(c.to);
            }
            if (!b) return;
            const A = new THREE.Vector3(a.x, PROOF_Y, a.z), B = new THREE.Vector3(b[0], PROOF_Y, b[1]);
            const mid = A.clone().add(B).multiplyScalar(0.5);
            mid.y += 18 + A.distanceTo(B) * 0.35;
            const curve = new THREE.QuadraticBezierCurve3(A, mid, B);
            const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, c.status === "proved" ? 1.1 : 0.7, 6, false),
              new THREE.MeshLambertMaterial({ color: 0xf08c00, transparent: c.status !== "proved", opacity: c.status === "proved" ? 1 : 0.7 }));
            tube.userData = { kind: "corr", index: k };
            world!.add(tube);
            pickables.push(tube);
            const top = curve.getPoint(0.5);
            const tag = label(`<b>${esc(c.kind)} · ${esc(c.status)}</b><br>${esc(c.title)}`, "corr", top.x, top.y + 6, top.z);
            if (keep || d.correspondences.length <= 12) world!.add(tag);
          });
        } else {
          const H = Math.max(28, side * 0.09);
          height = (d.max_depth + 1) * H;
          floor(height, Array.from({ length: d.max_depth + 1 }, (_, k) => [k * H + 5, k === 0 ? "made of nothing" : `composed, depth ${k}`] as [number, string]));
          const inComp = new Set(d.compositions.flatMap((c) => [c.composite, ...c.parts]));
          const at = new Map<string, number[]>();
          for (const p of d.pieces) {
            if (!show(p)) continue;
            const y = p.depth * H + 5;
            at.set(p.id, [p.cx, y, p.cz]);
            const used = inComp.has(p.id);
            const b = block(BOX, BOX, BOX, color(p.source), used ? 1 : 0.18);
            b.position.set(p.cx, y, p.cz);
            b.userData = { kind: "piece", id: p.id };
            world!.add(b);
            if (used) pickables.push(b);
            if (p.depth > 0) {
              const post = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(p.cx, 0, p.cz), new THREE.Vector3(p.cx, y, p.cz)]),
                new THREE.LineDashedMaterial({ color: 0x999999, dashSize: 2, gapSize: 3 }));
              post.computeLineDistances();
              world!.add(post);
            }
            nearLabel(label(esc(p.title), "piece", p.cx, y + BOX, p.cz));
          }
          d.compositions.forEach((c, k) => {
            if (keep && !keep.comps.has(k)) return;
            const to = at.get(c.composite);
            if (!to) return;
            for (const q of c.parts) {
              const from = at.get(q);
              if (from) world!.add(segment(from, to, 0xe64980, c.status === "proposed" ? "proposed" : c.status, 0.8));
            }
          });
        }
        if (reset) {
          const dist = side * 1.25 + 60;
          controls.target.set(0, height * 0.45, 0);
          camera.position.set(dist * 0.55, height * 0.45 + dist * 0.5, dist * 0.85);
        }
        controls.update();
      };

      const ray = new THREE.Raycaster();
      const mouse = new THREE.Vector2();
      let down: [number, number] | null = null;
      let hover: InstanceType<typeof CSS2DObject> | null = null;
      const hit = (e: PointerEvent) => {
        const r = renderer.domElement.getBoundingClientRect();
        mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(mouse, camera);
        return ray.intersectObjects(pickables, false)[0];
      };
      renderer.domElement.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
      renderer.domElement.addEventListener("pointerup", (e) => {
        if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
        const h = hit(e);
        const u = h?.object.userData as Record<string, unknown> | undefined;
        if (!h || !u || u.floor) return onPick.current(null);
        if (u.kind !== "corr") fly = h.object.position.clone();
        onPick.current(u);
      });
      renderer.domElement.addEventListener("pointermove", (e) => {
        if (hover) { world?.remove(hover); hover = null; }
        const h = hit(e);
        const u = h?.object.userData as Record<string, unknown> | undefined;
        if (!h || !u || u.floor) { renderer.domElement.style.cursor = ""; return; }
        renderer.domElement.style.cursor = "pointer";
        const t = (h.object.userData as { title?: string }).title ?? "";
        const text = u.kind === "level" ? `${(u as { id: string }).id.split("/").pop()} · ${LEVELS.find((l) => l.key === u.level)?.name}` : u.kind === "structure" ? String(u.name) : u.kind === "corr" ? "a correspondence" : t || String(u.id ?? "");
        const pos = h.object.position;
        hover = label(esc(text), "hover", pos.x, pos.y + BOX * 1.4, pos.z);
        world?.add(hover);
      });

      let frame = 0;
      renderer.setAnimationLoop(() => {
        if (fly) {
          controls.target.lerp(fly, 0.12);
          if (controls.target.distanceTo(fly) < 0.5) fly = null;
        }
        controls.update();
        // Titles for the pillars nearest the camera only, so a few hundred stay readable.
        if (++frame % 10 === 0) {
          const cam = camera.position;
          const dist = near.map((l) => [l, l.getWorldPosition(new THREE.Vector3()).distanceTo(cam)] as const);
          const keep = new Set(near.length <= 30 ? near : dist.filter(([, d]) => d < side * 0.9).sort((a, b) => a[1] - b[1]).slice(0, 24).map(([l]) => l));
          near.forEach((l) => { l.visible = keep.has(l); });
        }
        renderer.render(scene, camera);
        labels.render(scene, camera);
      });

      engine.current = {
        rebuild,
        flyTo: (x, y, z) => { fly = new THREE.Vector3(x, y, z); },
        dispose: () => {
          ro.disconnect();
          renderer.setAnimationLoop(null);
          renderer.dispose();
          el.replaceChildren();
        },
      };
      setData((d) => (d ? { ...d } : d));
    })();
    return () => {
      dead = true;
      engine.current?.dispose();
      engine.current = null;
    };
  }, [ready]);

  // Rebuild the scene whenever what it shows changes.
  useEffect(() => {
    if (!data || !engine.current) return;
    const reset = lastMode.current !== mode;
    lastMode.current = mode;
    engine.current.rebuild(data, mode, hidden, keptBy(data, mode, focus), reset);
  }, [data, mode, hidden, focus]);

  onPick.current = (u) => {
    if (!u) {
      setFocus(null);
      return;
    }
    if (u.kind === "level") {
      setFocus({ kind: "piece", id: String(u.id) });
      setPanel({ kind: "level", id: String(u.id), level: u.level as Level });
    } else if (u.kind === "piece") {
      const id = String(u.id);
      setFocus({ kind: "piece", id });
      const k = data?.compositions.findIndex((c) => c.composite === id) ?? -1;
      setPanel(k >= 0 ? { kind: "comp", index: k } : { kind: "level", id, level: "form" });
    } else if (u.kind === "structure") {
      setFocus({ kind: "structure", name: String(u.name) });
      setPanel({ kind: "structure", name: String(u.name) });
    } else if (u.kind === "corr") {
      setFocus({ kind: "corr", index: Number(u.index) });
      setPanel({ kind: "corr", index: Number(u.index) });
    }
  };

  const toggleSource = (s: string) => {
    const next = new Set(hidden);
    next.has(s) ? next.delete(s) : next.add(s);
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
    } catch {
      /* For this visit. */
    }
  };

  const open = (id: string, level: Level = "form") => {
    const p = data?.pieces.find((x) => x.id === id);
    if (!p) return;
    setFocus({ kind: "piece", id });
    setPanel({ kind: "level", id, level });
    engine.current?.flyTo(mode === "ab" ? p.x : p.cx, 20, mode === "ab" ? p.z : p.cz);
  };

  if (error) return <p className="gv-err">{error}</p>;
  if (!data) return <p className="gv-note">Laying the graph out…</p>;

  return (
    <section className="g3" aria-label="The knowledge graph in three dimensions">
      <div className="g3-bar">
        <div className="dg-views" role="tablist" aria-label="Which view">
          <button type="button" role="tab" aria-selected={mode === "ab"} className={mode === "ab" ? "on" : ""} onClick={() => { setMode("ab"); setFocus(null); }}>Abstraction</button>
          <button type="button" role="tab" aria-selected={mode === "co"} className={mode === "co" ? "on" : ""} onClick={() => { setMode("co"); setFocus(null); }}>Composition</button>
        </div>
        <div className="g3-sources" aria-label="Sources">
          {sources.map((s) => (
            <button key={s} type="button" className={hidden.has(s) ? "" : "on"} style={{ borderLeftColor: hex(color(s)) }} onClick={() => toggleSource(s)} aria-pressed={!hidden.has(s)}>
              {s}
            </button>
          ))}
        </div>
        <input className="g3-find" value={find} placeholder="find a piece…" onChange={(e) => setFind(e.target.value)}
               onKeyDown={(e) => {
                 if (e.key !== "Enter") return;
                 const q = find.toLowerCase().trim();
                 const p = data.pieces.find((x) => x.title.toLowerCase().includes(q));
                 if (p) open(p.id, "words");
               }} />
        {focus && <button type="button" className="fn-btn" onClick={() => setFocus(null)}>Show everything</button>}
      </div>
      <p className="g3-say">
        {mode === "ab"
          ? "Every piece you kept is a pillar of its levels: what the tutor said at the bottom, the mathematics, its HoTT form, its proof; the structures it is an instance of float above. Pieces about the same thing stand together. An orange arc is a correspondence. Click anything to see it and its connections only."
          : "What is made of what: parts on the floor, each composite raised above its parts, a storey a level of composition. Click a piece to see what it is part of and what it is made of."}
        {data.pieces.length === 0 && " Nothing kept yet: keep what a sitting taught, and build the graph."}
      </p>
      <div className="g3-body">
        <div className="g3-stage" ref={stageRef} />
        <aside className="g3-panel">{data && <PanelView d={data} p={panel} open={open} setLevel={(id, level) => setPanel({ kind: "level", id, level })} />}</aside>
      </div>
    </section>
  );
}

function PanelView({ d, p, open, setLevel }: { d: G3Data; p: Panel; open: (id: string, level?: Level) => void; setLevel: (id: string, level: Level) => void }) {
  const piece = (id: string) => d.pieces.find((x) => x.id === id);
  if (!p) return <><h3>Pick anything</h3><p className="g3-note">A level of a pillar, a structure, a correspondence or a composite: it opens here in full, and only its connections stay on screen.</p></>;
  if (p.kind === "structure") {
    const s = d.structures.find((x) => x.name === p.name);
    return (
      <>
        <p className="g3-k">structure</p>
        <h3>{p.name}</h3>
        <p>{s?.holds.length ?? 0} piece(s) are instances of it:</p>
        <ul>{s?.holds.map((h) => <li key={h.id}><button type="button" className="g3-link" onClick={() => open(h.id)}>{piece(h.id)?.title ?? h.id}</button> <span className="g3-k">{h.status}</span></li>)}</ul>
      </>
    );
  }
  if (p.kind === "corr") {
    const c = d.correspondences[p.index];
    return (
      <>
        <p className="g3-k">correspondence</p>
        <h3>{c.title}</h3>
        <p><b>{c.kind}</b>, {c.status}</p>
        <h4>Between</h4>
        <p>
          <button type="button" className="g3-link" onClick={() => open(c.from)}>{piece(c.from)?.title ?? c.from}</button>
          <br />and {c.to_kept ? <button type="button" className="g3-link" onClick={() => open(c.to)}>{piece(c.to)?.title ?? c.to}</button> : c.to.replace(/^mathlib:/, "Mathlib: ")}
        </p>
        {c.mapping && <><h4>The map</h4><p>{c.mapping}</p></>}
        {c.preserves.length > 0 && <><h4>It keeps</h4><p>{c.preserves.join(", ")}</p></>}
      </>
    );
  }
  if (p.kind === "comp") {
    const c = d.compositions[p.index];
    return (
      <>
        <p className="g3-k">composite</p>
        <h3>{piece(c.composite)?.title ?? c.composite}</h3>
        <p>made of, in order:</p>
        <ol>{c.parts.map((q) => <li key={q}><button type="button" className="g3-link" onClick={() => open(q)}>{piece(q)?.title ?? q}</button></li>)}</ol>
        <h4>How</h4><p>{c.how}</p><p className="g3-k">{c.status}</p>
      </>
    );
  }
  const n = piece(p.id);
  if (!n) return null;
  const L = LEVELS.find((l) => l.key === p.level)!;
  return (
    <>
      <p className="g3-k">{n.source} · {n.unit} {n.unit_title ?? ""}</p>
      <h3>{n.title}</h3>
      <div className="g3-levels">
        {LEVELS.map((l) => (
          <button key={l.key} type="button" className={l.key === p.level ? "on" : ""} style={{ borderBottomColor: hex(l.color) }} onClick={() => setLevel(n.id, l.key)}>{l.name}</button>
        ))}
      </div>
      <p className="g3-k">{L.name}: {L.say}</p>
      {p.level === "words" && <><h4>The tutor said</h4><q>{n.words.taught}</q><h4>The book says</h4><q className="book">{n.words.book}</q></>}
      {p.level === "math" && (
        <>
          <h4>Stated</h4><Maths text={n.math.statement} />
          <h4>In plain English</h4><p>{n.math.plain}</p>
          {n.math.symbols.length > 0 && <><h4>Each symbol</h4><table><tbody>{n.math.symbols.map((s) => <tr key={s.symbol}><td><Maths text={`$${s.symbol}$`} /></td><td>{s.meaning}</td></tr>)}</tbody></table></>}
        </>
      )}
      {p.level === "form" && (
        <>
          <p className="g3-note">Framed as <b>{n.form.framing}</b>{n.form.why ? `: ${n.form.why}` : ""}</p>
          {n.form.context.length > 0 && <><h4>Context</h4><table><tbody>{n.form.context.map((c) => <tr key={c.name}><td>{c.name} : {c.type}</td><td>{c.level} {c.meaning}</td></tr>)}</tbody></table></>}
          {n.form.declarations.length > 0 && <><h4>Declared</h4><table><tbody>{n.form.declarations.map((c) => <tr key={c.name}><td>{c.signature}</td><td>{c.meaning}</td></tr>)}</tbody></table></>}
          <h4>Laws, each to its proof</h4>
          <table><tbody>{n.form.laws.map((l) => (
            <tr key={l.name}>
              <td>{l.name}<br /><span className={`g3-chip ${n.check.laws[l.name] ?? "missing"}`}>{n.check.laws[l.name] ?? "not in the proof"}</span></td>
              <td>{l.tex ? <Maths text={l.tex} /> : null}<div className="g3-k">{l.statement}</div><div className="g3-k">rests on sentence {l.evidence ?? "?"}</div></td>
            </tr>
          ))}</tbody></table>
        </>
      )}
      {p.level === "check" && (n.check.checker ? (
        <>
          <p><b>{n.check.checker}</b>: {n.check.status} <span className="g3-k">{n.check.module}</span></p>
          <h4>Each law</h4>{Object.entries(n.check.laws).map(([k, v]) => <span key={k} className={`g3-chip ${v}`}>{k}: {v}</span>)}
          <h4>The proof</h4><pre className="g3-code">{n.check.code}</pre>
        </>
      ) : <p className="g3-note">Not checked: no proof yet.</p>)}
      {n.structures.length > 0 && <><h4>Structures above it</h4>{n.structures.map((s) => <span key={s.name} className="g3-chip">{s.name} · {s.status}</span>)}</>}
      <p><Link href={`/books/${n.source}?ch=tutor&unit=${n.unit}`}>Open its sitting</Link></p>
    </>
  );
}
