// A picture, enhanced: tubes of glass with light inside them, against the dark.
//
// Each tube arrives already on the screen (`project` in lib/enhance.ts): both ends in pixels, their
// depth and radius. A pixel takes the nearest tube in front of it and lights it as a cylinder seen
// from the side: a bright core, a soft fall to its edges, a glass rim where it turns away, a
// highlight from a light above and to the left. Every tube also glows on the dark around it, and
// the glows add, as light does. The stars behind are faint and few.

struct Params {
  res: vec2f,
  time: f32,
  count: f32,
}
struct Tube {
  a: vec4f,   // x, y in pixels, depth, radius in pixels
  b: vec4f,
  c: vec4f,   // colour, glow
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> tubes: array<Tube>;

fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = uv * params.res;
  let n = u32(params.count);

  var col = vec3f(0.006, 0.008, 0.02);
  // A few stars, twinkling slowly.
  let cell = floor(p / 3.0);
  let star = step(0.997, hash(cell));
  col += vec3f(0.6, 0.7, 1.0) * star * (0.4 + 0.6 * sin(params.time * 1.3 + hash(cell + 7.0) * 40.0));

  var front = -1e9;
  var surf = vec3f(0.0);
  var hit = false;
  var glow = vec3f(0.0);
  for (var i = 0u; i < n; i++) {
    let t = tubes[i];
    let ab = t.b.xy - t.a.xy;
    let k = clamp(dot(p - t.a.xy, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    let q = t.a.xy + ab * k;
    let r = max(mix(t.a.w, t.b.w, k), 0.6);
    let d = length(p - q);
    // The glow on the dark around it: a halo just off the tube's surface, its reach capped so a
    // tube seen close up does not flood the frame.
    let reach = min(r, 14.0) * 2.2 + 3.0;
    glow += t.c.rgb * t.c.w * exp(-max(d - r, 0.0) / reach) * 0.055 * (14.0 / max(r, 14.0));
    if (d < r) {
      // Shade across the tube only: where two pieces of a tube meet, their round ends would each
      // shade as a cap and the joint would show as a ring.
      let dir = ab / max(length(ab), 1e-4);
      let off = p - q;
      let u = (off - dir * dot(off, dir)) / r;
      let nz = sqrt(max(0.0, 1.0 - dot(u, u)));
      let depth = mix(t.a.z, t.b.z, k) + nz * r;
      if (depth > front) {
        front = depth;
        hit = true;
        let nrm = normalize(vec3f(u.x, -u.y, nz));
        let light = normalize(vec3f(-0.45, 0.6, 0.66));
        let diff = max(dot(nrm, light), 0.0);
        let spec = pow(max(dot(reflect(-light, nrm), vec3f(0.0, 0.0, 1.0)), 0.0), 36.0);
        let rim = pow(1.0 - nz, 2.5);
        let core = pow(nz, 3.0);
        surf = t.c.rgb * (0.18 + 0.55 * diff) + t.c.rgb * core * (0.55 + 0.5 * t.c.w)
          + vec3f(1.0) * spec * 0.85 + mix(t.c.rgb, vec3f(0.75, 0.85, 1.0), 0.5) * rim * 0.9;
      }
    }
  }
  col += glow;
  if (hit) { col = surf + glow * 0.35; }
  // Light adds past white; bring it back gently.
  col = col / (1.0 + col * 0.3);
  return vec4f(col, 1.0);
}
