/**
 * The circuit of How it works, drawn. With WebGPU each piece of copper is one instance of a quad
 * whose fragment draws its trace and glow, and each node, pad, via and packet one instance of a
 * disc, so the whole board is two draw calls. What changes each frame is a handful of numbers (the
 * camera, how far the signal has come, the music's levels) and the packets' positions. Without
 * WebGPU a 2D canvas draws the same board, plainer.
 *
 * Colours are added, as light on a phosphor screen is: copper the signal has passed glows in its
 * flow's colour, copper ahead of it lies dim, and a kick in the music sends a wave along the trace
 * from where the reader is.
 */
import { pointAt, type WiringScene } from "@/lib/wiring";

export interface Frame {
  /** Camera: the world point at the middle of the canvas, and pixels a world unit. */
  cx: number;
  cy: number;
  k: number;
  w: number;
  h: number;
  dpr: number;
  time: number;
  /** How far the signal has come along the trace. */
  sig: number;
  bass: number;
  mid: number;
  high: number;
  /** Seconds since the last kick in the music; large when there was none. */
  kick: number;
}

export type Draw = (f: Frame) => void;

/** One colour a flow, as phosphor lights: book, lecture course, repository, the graph, the rest. */
export const FLOW_RGB: [number, number, number][] = [
  [1.0, 0.84, 0.18],
  [0.2, 0.92, 1.0],
  [1.0, 0.3, 0.88],
  [0.3, 1.0, 0.45],
  [0.5, 0.62, 1.0],
];
export const flowRgb = (i: number) => FLOW_RGB[i % FLOW_RGB.length];

const PACKETS = 150;

const SHADER = /* wgsl */ `
struct U {
  center: vec2f, scale: vec2f, px: vec2f,
  time: f32, sig: f32, bass: f32, mid: f32, high: f32, kick: f32,
  len: f32, k: f32, pad0: f32, pad1: f32,
};
@group(0) @binding(0) var<uniform> u: U;

fn lit(s: f32) -> f32 { return 1.0 - smoothstep(u.sig - 0.4, u.sig + 0.4, s); }
// A wave sent along the trace by a kick, travelling out from the signal both ways.
fn wave(s: f32) -> f32 {
  let r = u.kick * 46.0;
  let d = abs(abs(s - u.sig) - r);
  return exp(-d * d * 0.35) * exp(-u.kick * 2.2);
}

struct SegOut {
  @builtin(position) pos: vec4f,
  @location(0) across: f32,
  @location(1) s: f32,
  @location(2) col: vec3f,
  @location(3) stub: f32,
};

@vertex fn seg_vs(@builtin(vertex_index) vi: u32,
  @location(0) a: vec2f, @location(1) b: vec2f, @location(2) ss: vec2f,
  @location(3) col: vec3f, @location(4) stub: f32) -> SegOut {
  var corners = array<vec2f, 6>(vec2f(0.0, -1.0), vec2f(1.0, -1.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let c = corners[vi];
  let half = select(10.0, 6.0, stub > 0.5);
  let dir = normalize(b - a);
  let nrm = vec2f(-dir.y, dir.x);
  let ext = half / u.k;
  let along = mix(a - dir * ext, b + dir * ext, c.x);
  let world = along + nrm * c.y * ext;
  let p = (world - u.center) * u.scale;
  var o: SegOut;
  o.pos = vec4f(p.x, -p.y, 0.0, 1.0);
  o.across = c.y * half;
  let t = clamp(dot(along - a, dir) / max(length(b - a), 0.0001), 0.0, 1.0);
  o.s = mix(ss.x, ss.y, t);
  o.col = col;
  o.stub = stub;
  return o;
}

@fragment fn seg_fs(i: SegOut) -> @location(0) vec4f {
  let d = abs(i.across);
  let w = select(1.25, 0.8, i.stub > 0.5);
  let core = 1.0 - smoothstep(w, w + 1.1, d);
  let glow = exp(-d / 3.2) * 0.42;
  let on = lit(i.s);
  let flow = 0.5 + 0.5 * sin(i.s * 1.7 - u.time * (2.5 + u.mid * 9.0));
  let shimmer = pow(flow, 10.0) * 0.6 * on * (1.0 - i.stub * 0.6);
  let near = exp(-abs(i.s - u.sig) / 2.4) * on;
  let bright = 0.13 + on * (0.75 + 0.5 * u.mid) + shimmer + near * 0.9 + wave(i.s) * 1.6;
  let c = mix(i.col, vec3f(1.0), clamp(near * 0.45 + shimmer * 0.3, 0.0, 0.7)) * bright;
  let a = (core + glow * (0.35 + on * 0.65)) ;
  if (a < 0.004) { discard; }
  return vec4f(c * a, a);
}

struct DotOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) col: vec3f,
  @location(2) kind: f32,
  @location(3) s: f32,
  @location(4) seed: f32,
};

@vertex fn dot_vs(@builtin(vertex_index) vi: u32,
  @location(0) at: vec2f, @location(1) size: f32, @location(2) col: vec3f,
  @location(3) kind: f32, @location(4) s: f32) -> DotOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let c = corners[vi];
  var px = size;
  if (kind > 3.5) { px = size * (1.0 + u.bass * 0.7 + exp(-u.kick * 6.0) * 0.5); }
  if (kind < 0.5) { px = size * (1.0 + exp(-abs(s - u.sig) / 2.0) * 0.35); }
  let p = (at - u.center) * u.scale + c * px * u.px;
  var o: DotOut;
  o.pos = vec4f(p.x, -p.y, 0.0, 1.0);
  o.uv = c;
  o.col = col;
  o.kind = kind;
  o.s = s;
  o.seed = fract(sin(dot(at, vec2f(12.9898, 78.233))) * 43758.5453);
  return o;
}

@fragment fn dot_fs(i: DotOut) -> @location(0) vec4f {
  let d = length(i.uv);
  let on = lit(i.s);
  var a = 0.0;
  var c = i.col;
  if (i.kind < 0.5) {
    // A stage: a ring, filled once the signal has reached it.
    let ring = smoothstep(0.42, 0.5, d) * (1.0 - smoothstep(0.62, 0.7, d));
    let fill = (1.0 - smoothstep(0.3, 0.38, d)) * on;
    let glow = exp(-d * 3.0) * (0.25 + on * 0.6);
    a = ring * (0.45 + on * 0.55) + fill * 0.9 + glow + wave(i.s) * glow * 2.0;
    c = mix(i.col, vec3f(1.0), fill * 0.35);
  } else if (i.kind < 1.5) {
    // A pad: a small square of copper.
    let q = max(abs(i.uv.x), abs(i.uv.y));
    a = (1.0 - smoothstep(0.5, 0.65, q)) * (0.25 + on * 0.75) + exp(-d * 3.5) * on * 0.3;
  } else if (i.kind < 2.5) {
    // A via: a plated hole, which glints with the music's highs.
    let ring = smoothstep(0.35, 0.5, d) * (1.0 - smoothstep(0.7, 0.85, d));
    let glint = step(0.82, fract(i.seed * 7.13 + u.time * 0.21)) * u.high * 1.6;
    a = ring * (0.1 + on * 0.2 + glint) + exp(-d * 4.0) * glint * 0.4;
  } else if (i.kind < 3.5) {
    // A packet of data in the copper the signal has passed.
    a = exp(-d * d * 7.0) * (0.75 + u.mid * 0.8);
    c = mix(i.col, vec3f(1.0), 0.4);
  } else {
    // The signal: where the reader is.
    a = exp(-d * d * 5.5) * 1.4 + exp(-d * 2.2) * 0.5;
    c = mix(i.col, vec3f(1.0), 0.6);
  }
  if (a < 0.004) { discard; }
  return vec4f(c * a, min(a, 1.0));
}
`;

/* WebGPU's types are not in TypeScript's own library, and the package that has them is a
 * download; the little of the API used here is typed loosely, and the browser supplies the rest. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const G = globalThis as any;

/** The board's still parts, as instances: copper, and nodes, pads and vias. */
function statics(scene: WiringScene) {
  const segs = new Float32Array(scene.segs.length * 10);
  scene.segs.forEach((g, i) => {
    const c = flowRgb(g.flow);
    segs.set([g.ax, g.ay, g.bx, g.by, g.s0, g.s1, c[0], c[1], c[2], g.stub ? 1 : 0], i * 10);
  });
  const dots: number[] = [];
  for (const n of scene.nodes) dots.push(n.x, n.y, 15, ...flowRgb(n.flow), 0, n.s);
  scene.pads.forEach((p, i) => dots.push(p.x, p.y, 6, ...flowRgb(scene.nodes[i >> 1]?.flow ?? 0), 1, p.s));
  for (const v of scene.vias) dots.push(v.x, v.y, 4, 0.55, 0.65, 0.9, 2, v.s);
  return { segs, dots: new Float32Array(dots) };
}

/** The packets and the signal, where they are at this frame. */
function movers(scene: WiringScene, f: Frame, out: Float32Array, still: boolean): number {
  let n = 0;
  const reach = Math.max(0, f.sig);
  if (reach > 1) {
    const speed = 7 * (1 + f.mid * 2.5);
    for (let p = 0; p < PACKETS; p++) {
      const phase = (p * 0.6180339887) % 1;
      const s = still ? phase * reach : (phase * reach + f.time * speed * (0.6 + ((p * 7) % 5) * 0.12)) % reach;
      const at = pointAt(scene.path, s);
      const flow = nearestFlow(scene, at.y);
      out.set([at.x, at.y, 5, ...flowRgb(flow), 3, s], n * 8);
      n++;
    }
  }
  const head = pointAt(scene.path, f.sig);
  out.set([head.x, head.y, 26, ...flowRgb(nearestFlow(scene, head.y)), 4, f.sig], n * 8);
  return n + 1;
}

function nearestFlow(scene: WiringScene, y: number): number {
  let best = 0;
  for (const r of scene.rows) if (Math.abs(r.y - y) < Math.abs(scene.rows[best].y - y)) best = r.flow;
  return best;
}

/** WebGPU, if the browser has it: two pipelines, the board's buffers, and a draw. */
export async function gpuWiring(canvas: HTMLCanvasElement, scene: WiringScene, still: boolean): Promise<Draw | null> {
  const nav = navigator as unknown as { gpu?: any };
  if (!nav.gpu) return null;
  const adapter = await nav.gpu.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const ctx = canvas.getContext("webgpu") as any;
  if (!ctx) return null;
  const format = nav.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: "premultiplied" });
  const module = device.createShaderModule({ code: SHADER });

  const { segs, dots } = statics(scene);
  const V = G.GPUBufferUsage.VERTEX | G.GPUBufferUsage.COPY_DST;
  const segBuf = device.createBuffer({ size: Math.max(40, segs.byteLength), usage: V });
  device.queue.writeBuffer(segBuf, 0, segs);
  const dotBuf = device.createBuffer({ size: Math.max(32, dots.byteLength), usage: V });
  device.queue.writeBuffer(dotBuf, 0, dots);
  const moving = new Float32Array((PACKETS + 1) * 8);
  const moveBuf = device.createBuffer({ size: moving.byteLength, usage: V });
  const uBuf = device.createBuffer({ size: 64, usage: G.GPUBufferUsage.UNIFORM | G.GPUBufferUsage.COPY_DST });

  // Light adds, as it does on a phosphor screen.
  const blend = {
    color: { srcFactor: "one", dstFactor: "one", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  };
  const layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: G.GPUShaderStage.VERTEX | G.GPUShaderStage.FRAGMENT, buffer: {} }] });
  const pl = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const bind = device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: uBuf } }] });
  const segPipe = device.createRenderPipeline({
    layout: pl,
    vertex: {
      module,
      entryPoint: "seg_vs",
      buffers: [{
        arrayStride: 40,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x2" },
          { shaderLocation: 1, offset: 8, format: "float32x2" },
          { shaderLocation: 2, offset: 16, format: "float32x2" },
          { shaderLocation: 3, offset: 24, format: "float32x3" },
          { shaderLocation: 4, offset: 36, format: "float32" },
        ],
      }],
    },
    fragment: { module, entryPoint: "seg_fs", targets: [{ format, blend }] },
    primitive: { topology: "triangle-list" },
  });
  const dotLayout = {
    arrayStride: 32,
    stepMode: "instance",
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x2" },
      { shaderLocation: 1, offset: 8, format: "float32" },
      { shaderLocation: 2, offset: 12, format: "float32x3" },
      { shaderLocation: 3, offset: 24, format: "float32" },
      { shaderLocation: 4, offset: 28, format: "float32" },
    ],
  };
  const dotPipe = device.createRenderPipeline({
    layout: pl,
    vertex: { module, entryPoint: "dot_vs", buffers: [dotLayout] },
    fragment: { module, entryPoint: "dot_fs", targets: [{ format, blend }] },
    primitive: { topology: "triangle-list" },
  });
  const nDots = dots.length / 8;

  return (f) => {
    const W = f.w * f.dpr;
    const H = f.h * f.dpr;
    const k = f.k * f.dpr;
    device.queue.writeBuffer(uBuf, 0, new Float32Array([
      f.cx, f.cy, (2 * k) / W, (2 * k) / H, (2 * f.dpr) / W, (2 * f.dpr) / H,
      f.time, f.sig, f.bass, f.mid, f.high, f.kick, scene.length, f.k, 0, 0,
    ]));
    const nMove = movers(scene, f, moving, still);
    device.queue.writeBuffer(moveBuf, 0, moving, 0, nMove * 8);
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
    });
    pass.setBindGroup(0, bind);
    pass.setPipeline(segPipe);
    pass.setVertexBuffer(0, segBuf);
    pass.draw(6, scene.segs.length);
    pass.setPipeline(dotPipe);
    pass.setVertexBuffer(0, dotBuf);
    pass.draw(6, nDots);
    pass.setVertexBuffer(0, moveBuf);
    pass.draw(6, nMove);
    pass.end();
    device.queue.submit([enc.finish()]);
  };
}

/** Without WebGPU: the same board on a 2D canvas, lit copper over dim, nodes, packets, the signal. */
export function flatWiring(canvas: HTMLCanvasElement, scene: WiringScene, still: boolean): Draw {
  const g = canvas.getContext("2d")!;
  const moving = new Float32Array((PACKETS + 1) * 8);
  const css = (c: number[], a: number) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
  return (f) => {
    g.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
    g.clearRect(0, 0, f.w, f.h);
    g.globalCompositeOperation = "lighter";
    const sx = (x: number) => (x - f.cx) * f.k + f.w / 2;
    const sy = (y: number) => (y - f.cy) * f.k + f.h / 2;
    for (const s of scene.segs) {
      const on = Math.max(s.s0, s.s1) <= f.sig;
      g.strokeStyle = css(flowRgb(s.flow), on ? 0.85 : 0.18);
      g.lineWidth = s.stub ? 1.4 : 2.4;
      g.beginPath();
      g.moveTo(sx(s.ax), sy(s.ay));
      g.lineTo(sx(s.bx), sy(s.by));
      g.stroke();
    }
    for (const n of scene.nodes) {
      const on = n.s <= f.sig;
      g.strokeStyle = css(flowRgb(n.flow), on ? 1 : 0.4);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(sx(n.x), sy(n.y), 7, 0, Math.PI * 2);
      g.stroke();
      if (on) {
        g.fillStyle = css(flowRgb(n.flow), 0.9);
        g.beginPath();
        g.arc(sx(n.x), sy(n.y), 4, 0, Math.PI * 2);
        g.fill();
      }
    }
    const nMove = movers(scene, f, moving, still);
    for (let i = 0; i < nMove; i++) {
      const o = i * 8;
      const head = moving[o + 6] > 3.5;
      g.fillStyle = css([moving[o + 3], moving[o + 4], moving[o + 5]], head ? 1 : 0.8);
      g.beginPath();
      g.arc(sx(moving[o]), sy(moving[o + 1]), head ? 9 * (1 + f.bass * 0.6) : 2.2, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = "source-over";
  };
}
