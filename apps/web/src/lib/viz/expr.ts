/**
 * A very small arithmetic language, for the expressions a lesson's figure
 * plots.
 *
 * The tutor writes these, which is the whole reason this file exists rather
 * than a call to `Function` or `eval`. A lesson is generated text; running
 * it as code would mean a model's output executing in the app with the
 * app's privileges, and no amount of prompt wording makes that safe. This
 * parses a grammar that cannot express anything but arithmetic: there is no
 * property access, no call to anything outside the table below, no
 * assignment, and no way to reach a global.
 *
 * What it does support is enough for the figures a maths or machine-learning
 * lesson needs: `1/(1+exp(-k*x))`, `max(0,x)`, `x^2`, `-log(p)`.
 */

export type Expr =
  | { t: "num"; v: number }
  | { t: "var"; name: string }
  | { t: "neg"; a: Expr }
  | { t: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: Expr; b: Expr }
  | { t: "call"; name: string; args: Expr[] };

/** Every function an expression may name, and nothing else.
 *
 *  A whitelist rather than a reach into `Math`: `Math` carries `random`,
 *  which would make a figure draw differently on every frame, and the
 *  surface of a built-in object is not a thing to expose to generated text
 *  by default. */
export const FUNCS: Record<string, { arity: number; f: (...a: number[]) => number }> = {
  abs: { arity: 1, f: Math.abs },
  sign: { arity: 1, f: Math.sign },
  sqrt: { arity: 1, f: Math.sqrt },
  exp: { arity: 1, f: Math.exp },
  log: { arity: 1, f: Math.log },
  log2: { arity: 1, f: Math.log2 },
  log10: { arity: 1, f: Math.log10 },
  sin: { arity: 1, f: Math.sin },
  cos: { arity: 1, f: Math.cos },
  tan: { arity: 1, f: Math.tan },
  atan: { arity: 1, f: Math.atan },
  tanh: { arity: 1, f: Math.tanh },
  floor: { arity: 1, f: Math.floor },
  ceil: { arity: 1, f: Math.ceil },
  round: { arity: 1, f: Math.round },
  min: { arity: 2, f: Math.min },
  max: { arity: 2, f: Math.max },
  pow: { arity: 2, f: Math.pow },
  // Named because they are the subject of half the figures in a machine
  // learning course, and writing them out each time invites a typo in the
  // one line of the lesson nobody proofreads.
  relu: { arity: 1, f: (x) => (x > 0 ? x : 0) },
  sigmoid: { arity: 1, f: (x) => 1 / (1 + Math.exp(-x)) },
  step: { arity: 1, f: (x) => (x >= 0 ? 1 : 0) },
};

export const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };

export class ExprError extends Error {}

type Tok =
  | { k: "num"; v: number }
  | { k: "name"; v: string }
  | { k: "op"; v: string };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    if (c >= "0" && c <= "9") {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      // An exponent, so 1e-3 is one number rather than a subtraction.
      if (src[j] === "e" || src[j] === "E") {
        let k = j + 1;
        if (src[k] === "+" || src[k] === "-") k++;
        if (k < src.length && src[k] >= "0" && src[k] <= "9") {
          j = k;
          while (j < src.length && src[j] >= "0" && src[j] <= "9") j++;
        }
      }
      const v = Number(src.slice(i, j));
      if (!Number.isFinite(v)) throw new ExprError(`not a number: ${src.slice(i, j)}`);
      out.push({ k: "num", v });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[a-zA-Z0-9_]/.test(src[j])) j++;
      out.push({ k: "name", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if ("+-*/^(),".includes(c)) {
      out.push({ k: "op", v: c });
      i++;
      continue;
    }
    throw new ExprError(`unexpected character ${JSON.stringify(c)} at ${i}`);
  }
  return out;
}

/**
 * Parse an expression. Throws `ExprError` on anything it does not accept,
 * which the figure reports rather than silently drawing nothing.
 */
export function parse(src: string): Expr {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const eat = (v: string) => {
    const t = toks[p];
    if (!t || t.k !== "op" || t.v !== v) throw new ExprError(`expected ${v}`);
    p++;
  };

  // sum := product (('+' | '-') product)*
  const sum = (): Expr => {
    let a = product();
    for (;;) {
      const t = peek();
      if (t && t.k === "op" && (t.v === "+" || t.v === "-")) {
        p++;
        a = { t: "bin", op: t.v as "+" | "-", a, b: product() };
      } else return a;
    }
  };

  // product := unary (('*' | '/') unary)*
  const product = (): Expr => {
    let a = unary();
    for (;;) {
      const t = peek();
      if (t && t.k === "op" && (t.v === "*" || t.v === "/")) {
        p++;
        a = { t: "bin", op: t.v as "*" | "/", a, b: unary() };
      } else return a;
    }
  };

  const unary = (): Expr => {
    const t = peek();
    if (t && t.k === "op" && t.v === "-") {
      p++;
      return { t: "neg", a: unary() };
    }
    if (t && t.k === "op" && t.v === "+") {
      p++;
      return unary();
    }
    return power();
  };

  // power := atom ('^' unary)?  -- right associative, and the exponent may
  // be negative, which is how `x^-2` parses.
  const power = (): Expr => {
    const a = atom();
    const t = peek();
    if (t && t.k === "op" && t.v === "^") {
      p++;
      return { t: "bin", op: "^", a, b: unary() };
    }
    return a;
  };

  const atom = (): Expr => {
    const t = peek();
    if (!t) throw new ExprError("expression ended early");
    // Described here, before the branches below narrow `t` away: by the
    // final throw the compiler has it as `never` and cannot read its text.
    const saw = String(t.v);
    if (t.k === "num") {
      p++;
      return { t: "num", v: t.v };
    }
    if (t.k === "name") {
      p++;
      const next = peek();
      if (next && next.k === "op" && next.v === "(") {
        if (!Object.hasOwn(FUNCS, t.v)) throw new ExprError(`unknown function ${t.v}`);
        const spec = FUNCS[t.v];
        eat("(");
        const args: Expr[] = [];
        if (!(peek()?.k === "op" && peek()?.v === ")")) {
          args.push(sum());
          while (peek()?.k === "op" && peek()?.v === ",") {
            p++;
            args.push(sum());
          }
        }
        eat(")");
        if (args.length !== spec.arity) {
          throw new ExprError(`${t.v} takes ${spec.arity} argument(s), given ${args.length}`);
        }
        return { t: "call", name: t.v, args };
      }
      return { t: "var", name: t.v };
    }
    if (t.k === "op" && t.v === "(") {
      p++;
      const inner = sum();
      eat(")");
      return inner;
    }
    throw new ExprError(`unexpected ${saw}`);
  };

  const out = sum();
  if (p !== toks.length) throw new ExprError("trailing input");
  return out;
}

/**
 * Evaluate against a set of named values.
 *
 * An unknown name is an error rather than a zero or a NaN: a figure plotting
 * `sigmaid(x)` should say so, not draw a flat line and leave the learner to
 * wonder why the curve is wrong.
 */
export function evaluate(e: Expr, vars: Record<string, number>): number {
  switch (e.t) {
    case "num":
      return e.v;
    case "var": {
      // `Object.hasOwn`, never `in`: `in` walks the prototype chain, so
      // `"constructor" in vars` is true for any plain object and the lookup
      // hands back `Object` -- a function, returned into arithmetic, from
      // an expression written by a model. It cannot be called here, because
      // only the names in `FUNCS` are callable, but a grammar meant to
      // express nothing but numbers should not have a door onto
      // `Object.prototype` at all. The same goes for `toString`,
      // `valueOf`, `hasOwnProperty` and `__proto__`.
      if (Object.hasOwn(vars, e.name)) return vars[e.name];
      if (Object.hasOwn(CONSTS, e.name)) return CONSTS[e.name];
      throw new ExprError(`unknown name ${e.name}`);
    }
    case "neg":
      return -evaluate(e.a, vars);
    case "bin": {
      const a = evaluate(e.a, vars);
      const b = evaluate(e.b, vars);
      switch (e.op) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          return a / b;
        case "^":
          return Math.pow(a, b);
      }
    }
    // eslint-disable-next-line no-fallthrough
    case "call": {
      if (!Object.hasOwn(FUNCS, e.name)) throw new ExprError(`unknown function ${e.name}`);
      const spec = FUNCS[e.name];
      return spec.f(...e.args.map((a) => evaluate(a, vars)));
    }
  }
}

/** Parse once and get back something cheap to call per sample.
 *
 *  A plot evaluates its expression a few hundred times across the x range,
 *  and reparsing for each sample would be the only slow thing in the whole
 *  figure. */
export function compile(src: string): (vars: Record<string, number>) => number {
  const tree = parse(src);
  return (vars) => evaluate(tree, vars);
}

/** Every free name an expression refers to, minus the constants.
 *
 *  Used to check a spec declares a slider for each parameter its curves
 *  mention, so a figure cannot ship with a knob the learner cannot turn. */
export function names(e: Expr, into = new Set<string>()): Set<string> {
  switch (e.t) {
    case "num":
      break;
    case "var":
      if (!(e.name in CONSTS)) into.add(e.name);
      break;
    case "neg":
      names(e.a, into);
      break;
    case "bin":
      names(e.a, into);
      names(e.b, into);
      break;
    case "call":
      for (const a of e.args) names(a, into);
      break;
  }
  return into;
}
