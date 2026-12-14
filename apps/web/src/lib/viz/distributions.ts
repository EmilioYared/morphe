/**
 * The distribution families a `distribution` figure draws, in plain arithmetic: mean and spread,
 * support, density (pdf or pmf), cdf and its inverse. Names and parameters follow scipy.stats, so
 * the numbers mean what they mean there.
 *
 * Ported from wigglystuff's `_distributions.py` (MIT, Copyright (c) 2022 Vincent D. Warmerdam,
 * https://github.com/koaning/wigglystuff); the special functions follow Numerical Recipes 6.1,
 * 6.2 and 6.4 as theirs do.
 */

export interface Family {
  /** The parameters with their defaults, in order: the first is dragged across, the second up and down. */
  params: Record<string, number>;
  discrete?: boolean;
  /** May be any number (otherwise positive). */
  unbounded?: string[];
  /** Strictly between 0 and 1. */
  probability?: string[];
  /** Whole numbers only. */
  integer?: string[];
}

export const FAMILIES: Record<string, Family> = {
  norm: { params: { loc: 0, scale: 1 }, unbounded: ["loc"] },
  lognorm: { params: { scale: 1, s: 0.5 } },
  gamma: { params: { scale: 1, a: 2 } },
  expon: { params: { scale: 1 } },
  weibull_min: { params: { scale: 1, c: 1.5 } },
  uniform: { params: { loc: 0, scale: 1 }, unbounded: ["loc"] },
  laplace: { params: { loc: 0, scale: 1 }, unbounded: ["loc"] },
  logistic: { params: { loc: 0, scale: 1 }, unbounded: ["loc"] },
  beta: { params: { a: 2, b: 2 } },
  poisson: { params: { mu: 4 }, discrete: true },
  binom: { params: { p: 0.5, n: 10 }, discrete: true, integer: ["n"], probability: ["p"] },
  nbinom: { params: { p: 0.5, n: 5 }, discrete: true, probability: ["p"] },
  geom: { params: { p: 0.2 }, discrete: true, probability: ["p"] },
  randint: { params: { low: 0, high: 10 }, discrete: true, integer: ["low", "high"], unbounded: ["low", "high"] },
};

type P = Record<string, number>;
const TINY = 1e-300;

/** ln Γ(x), Lanczos (g = 7, n = 9), with the reflection formula below one half. */
export function lgamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  x -= 1;
  let a = c[0];
  const t = x + g + 0.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

export const gamma = (x: number): number => (x > 0 ? Math.exp(lgamma(x)) : Math.PI / (Math.sin(Math.PI * x) * Math.exp(lgamma(1 - x))));

/** erfc, to about 1e-7 (Numerical Recipes 6.2, erfcc). */
function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 +
        t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

const normCdf = (z: number) => 0.5 * erfc(-z / Math.SQRT2);

export function moments(d: string, p: P): [number, number] {
  switch (d) {
    case "norm":
      return [p.loc, p.scale];
    case "lognorm": {
      const e = Math.exp(p.s ** 2);
      return [p.scale * Math.sqrt(e), p.scale * Math.sqrt((e - 1) * e)];
    }
    case "gamma":
      return [p.a * p.scale, Math.sqrt(p.a) * p.scale];
    case "expon":
      return [p.scale, p.scale];
    case "weibull_min": {
      const g1 = gamma(1 + 1 / p.c), g2 = gamma(1 + 2 / p.c);
      return [p.scale * g1, p.scale * Math.sqrt(g2 - g1 * g1)];
    }
    case "uniform":
      return [p.loc + p.scale / 2, p.scale / Math.sqrt(12)];
    case "laplace":
      return [p.loc, Math.SQRT2 * p.scale];
    case "logistic":
      return [p.loc, (p.scale * Math.PI) / Math.sqrt(3)];
    case "beta": {
      const { a, b } = p;
      return [a / (a + b), Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1)))];
    }
    case "poisson":
      return [p.mu, Math.sqrt(p.mu)];
    case "binom":
      return [p.n * p.p, Math.sqrt(p.n * p.p * (1 - p.p))];
    case "nbinom":
      return [(p.n * (1 - p.p)) / p.p, Math.sqrt(p.n * (1 - p.p)) / p.p];
    case "geom":
      return [1 / p.p, Math.sqrt(1 - p.p) / p.p];
    default: {
      const width = p.high - p.low;
      return [(p.low + p.high - 1) / 2, Math.sqrt((width * width - 1) / 12)];
    }
  }
}

export function support(d: string, p: P): [number, number] {
  if (d === "norm" || d === "laplace" || d === "logistic") return [-Infinity, Infinity];
  if (["lognorm", "gamma", "expon", "weibull_min", "poisson", "nbinom"].includes(d)) return [0, Infinity];
  if (d === "uniform") return [p.loc, p.loc + p.scale];
  if (d === "beta") return [0, 1];
  if (d === "binom") return [0, p.n];
  if (d === "geom") return [1, Infinity];
  return [p.low, p.high - 1];
}

/** pdf for a continuous family, pmf for a discrete one. */
export function density(d: string, p: P, x: number): number {
  const [low, high] = support(d, p);
  if (!(low <= x && x <= high)) return 0;
  switch (d) {
    case "norm": {
      const z = (x - p.loc) / p.scale;
      return Math.exp(-0.5 * z * z) / (p.scale * Math.sqrt(2 * Math.PI));
    }
    case "lognorm": {
      if (x === 0) return 0;
      const z = (Math.log(x) - Math.log(p.scale)) / p.s;
      return Math.exp(-0.5 * z * z) / (x * p.s * Math.sqrt(2 * Math.PI));
    }
    case "gamma": {
      if (x === 0) return p.a < 1 ? Infinity : p.a === 1 ? 1 / p.scale : 0;
      return Math.exp((p.a - 1) * Math.log(x) - x / p.scale - lgamma(p.a) - p.a * Math.log(p.scale));
    }
    case "expon":
      return Math.exp(-x / p.scale) / p.scale;
    case "weibull_min": {
      if (x === 0) return p.c < 1 ? Infinity : p.c === 1 ? 1 / p.scale : 0;
      const z = x / p.scale;
      return (p.c / p.scale) * z ** (p.c - 1) * Math.exp(-(z ** p.c));
    }
    case "uniform":
      return 1 / p.scale;
    case "laplace":
      return Math.exp(-Math.abs(x - p.loc) / p.scale) / (2 * p.scale);
    case "logistic": {
      const z = (x - p.loc) / p.scale;
      return Math.abs(z) > 700 ? 0 : 1 / (4 * p.scale * Math.cosh(z / 2) ** 2);
    }
    case "beta": {
      if (x === 0 || x === 1) return 0;
      const logBeta = lgamma(p.a) + lgamma(p.b) - lgamma(p.a + p.b);
      return Math.exp((p.a - 1) * Math.log(x) + (p.b - 1) * Math.log1p(-x) - logBeta);
    }
  }
  if (x !== Math.floor(x)) return 0;
  const k = x;
  switch (d) {
    case "poisson":
      return Math.exp(k * Math.log(p.mu) - p.mu - lgamma(k + 1));
    case "binom": {
      const n = Math.round(p.n);
      return Math.exp(lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1) + k * Math.log(p.p) + (n - k) * Math.log1p(-p.p));
    }
    case "nbinom":
      return Math.exp(lgamma(k + p.n) - lgamma(p.n) - lgamma(k + 1) + p.n * Math.log(p.p) + k * Math.log1p(-p.p));
    case "geom":
      return Math.exp((k - 1) * Math.log1p(-p.p)) * p.p;
    default:
      return 1 / (p.high - p.low);
  }
}

function gammainc(a: number, x: number): number {
  if (x <= 0) return 0;
  const front = -x + a * Math.log(x) - lgamma(a);
  if (x < a + 1) {
    let term = 1 / a, total = term, ap = a;
    for (let i = 0; i < 1000; i++) {
      ap += 1;
      term *= x / ap;
      total += term;
      if (Math.abs(term) < Math.abs(total) * 1e-15) break;
    }
    return total * Math.exp(front);
  }
  let b = x + 1 - a, c = 1 / TINY, d = 1 / b, h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < TINY) d = TINY;
    c = b + an / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-15) break;
  }
  return 1 - Math.exp(front) * h;
}

function betacf(a: number, b: number, x: number): number {
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - (qab * x) / qap;
  d = 1 / (Math.abs(d) < TINY ? TINY : d);
  let h = d;
  for (let m = 1; m < 1000; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    d = 1 / (Math.abs(d) < TINY ? TINY : d);
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    d = 1 / (Math.abs(d) < TINY ? TINY : d);
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-15) break;
  }
  return h;
}

function betainc(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log1p(-x);
  if (x < (a + 1) / (a + b + 2)) return (Math.exp(front) * betacf(a, b, x)) / a;
  return 1 - (Math.exp(front) * betacf(b, a, 1 - x)) / b;
}

/** P(X <= x). */
export function cdf(d: string, p: P, x: number): number {
  const [low, high] = support(d, p);
  if (x < low) return 0;
  if (x >= high) return 1;
  switch (d) {
    case "norm":
      return normCdf((x - p.loc) / p.scale);
    case "lognorm":
      return x === 0 ? 0 : normCdf((Math.log(x) - Math.log(p.scale)) / p.s);
    case "gamma":
      return gammainc(p.a, x / p.scale);
    case "expon":
      return -Math.expm1(-x / p.scale);
    case "weibull_min":
      return -Math.expm1(-((x / p.scale) ** p.c));
    case "uniform":
      return (x - p.loc) / p.scale;
    case "laplace": {
      const z = (x - p.loc) / p.scale;
      return z < 0 ? 0.5 * Math.exp(z) : 1 - 0.5 * Math.exp(-z);
    }
    case "logistic": {
      const z = (x - p.loc) / p.scale;
      return z > -700 ? 1 / (1 + Math.exp(-z)) : 0;
    }
    case "beta":
      return betainc(p.a, p.b, x);
  }
  const k = Math.floor(x);
  switch (d) {
    case "poisson":
      return 1 - gammainc(k + 1, p.mu);
    case "binom":
      return betainc(p.n - k, k + 1, 1 - p.p);
    case "nbinom":
      return betainc(p.n, k + 1, p.p);
    case "geom":
      return -Math.expm1(k * Math.log1p(-p.p));
    default:
      return (k - p.low + 1) / (p.high - p.low);
  }
}

/** The smallest x with P(X <= x) >= q. */
export function ppf(d: string, p: P, q: number): number {
  if (!(q >= 0 && q <= 1)) return NaN;
  const [low, high] = support(d, p);
  if (q === 0) return low;
  if (q === 1) return high;
  const [mean, sd] = moments(d, p);
  let width = sd;
  let lo = Math.max(low, mean - width);
  while (lo > low && cdf(d, p, lo) > q) {
    width *= 2;
    lo = Math.max(low, mean - width);
  }
  width = sd;
  let hi = Math.min(high, mean + width);
  while (hi < high && cdf(d, p, hi) < q) {
    width *= 2;
    hi = Math.min(high, mean + width);
  }
  if (FAMILIES[d]?.discrete) {
    lo = Math.floor(lo);
    hi = Math.ceil(hi);
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (cdf(d, p, mid) >= q - 1e-12) hi = mid;
      else lo = mid;
    }
    return cdf(d, p, lo) >= q - 1e-12 ? lo : hi;
  }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (cdf(d, p, mid) < q) lo = mid;
    else hi = mid;
    if (hi - lo <= 1e-12 * Math.max(1, Math.abs(mid))) break;
  }
  return (lo + hi) / 2;
}

/** Bounds a parameter is kept inside while dragged: [low, high], either end open. */
export function bounds(d: string, name: string, step: number): [number | null, number | null] {
  const f = FAMILIES[d];
  if (f.unbounded?.includes(name)) return [null, null];
  if (f.probability?.includes(name)) return [step, 1 - step];
  if (d === "binom" && name === "n") return [1, null];
  return [step, null];
}

/** A drag step that suits a starting value: 1 for whole numbers, else a power of ten. */
export function defaultStep(d: string, name: string, value: number): number {
  if (FAMILIES[d].integer?.includes(name)) return 1;
  if (FAMILIES[d].probability?.includes(name)) return 0.01;
  const mag = Math.abs(value) || 1;
  return 10 ** (Math.floor(Math.log10(mag)) - 1);
}

/** The range a chart of the distribution shows: its support, or mean ± 4 sd where that is open. */
export function shownRange(d: string, p: P): [number, number] {
  const [low, high] = support(d, p);
  const [mean, sd] = moments(d, p);
  const lo = Number.isFinite(low) ? low : mean - 4 * sd;
  const hi = Number.isFinite(high) ? high : Math.max(ppf(d, p, 0.995), mean + 3 * sd);
  return FAMILIES[d].discrete ? [Math.floor(lo), Math.ceil(hi)] : [lo, hi];
}

/** Fill a template: `{mean}`, `{sd}` and the family's parameters, each with an optional `:.Nf`. */
export function fillTemplate(template: string, d: string, p: P, digits: number): string {
  const [mean, sd] = moments(d, p);
  const fields: Record<string, number> = { ...p, mean, sd };
  return template.replace(/\{([A-Za-z_]+)(?::\.(\d+)f)?\}/g, (whole, name: string, n?: string) => {
    if (!(name in fields)) return whole;
    const whole_ = FAMILIES[d].integer?.includes(name);
    return fields[name].toFixed(n !== undefined ? Number(n) : whole_ ? 0 : digits);
  });
}
