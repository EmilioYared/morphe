/**
 * Every explorable figure a lesson can hold, each as the JSON a tutor writes in a ```viz block, so
 * they can be tried by hand (sandbox/figures) and are checked by the tests. The first four follow
 * wigglystuff's TangleLatex demo (MIT, Copyright (c) 2022 Vincent D. Warmerdam); the rest show the
 * other kinds on material from the roadmap.
 */
export const FIGURES: { title: string; why: string; spec: object }[] = [
  {
    title: "formula: a quadratic",
    why: "Drag a, b or c across, or click one to type it. The curve follows; the one from before the drag stays dashed until you let go.",
    spec: {
      kind: "formula",
      tex: String.raw`y = \note{bend}{\tangle{a}}x^2 + \tangle{b}x + \tangle{c}`,
      params: {
        a: { value: 1.5, min: -5, max: 5, step: 0.1, digits: 1 },
        b: { value: -2, min: -10, max: 10, step: 0.5, digits: 1 },
        c: { value: 1, min: -10, max: 10, step: 0.5, digits: 1 },
      },
      notes: { bend: "how sharply it bends; below $0$ flips it" },
      plot: { x: [-4, 4], curves: [{ f: "a*x^2 + b*x + c", label: "y" }] },
    },
  },
  {
    title: "formula: the normal distribution, symbols until dragged",
    why: "μ and σ show as symbols; dragging one shows its number. Each note's arrow points at the part it explains, and lights up while its number moves.",
    spec: {
      kind: "formula",
      tex: String.raw`p(x) = \note{norm}{\frac{1}{\tangle{sigma}\sqrt{2\pi}}}\exp\!\left(-\frac{(x-\note{center}{\tangle{mu}})^2}{2\note{width}{\tangle{sigma}}^2}\right)`,
      params: {
        mu: { value: 0, min: -4, max: 4, step: 0.1, digits: 1, display: "symbol", symbol: String.raw`\mu`, label: "mean", tone: 3 },
        sigma: { value: 1, min: 0.2, max: 3, step: 0.1, digits: 1, display: "symbol", symbol: String.raw`\sigma`, label: "standard deviation", tone: 4 },
      },
      notes: {
        norm: "keeps the area under the curve at $1$",
        center: "**mean**: where the bell is centred",
        width: "**standard deviation**: how wide the bell is",
      },
      plot: { x: [-6, 6], curves: [{ f: "exp(-((x-mu)^2)/(2*sigma^2))/(sigma*sqrt(2*pi))", label: "p(x)", tone: 3 }] },
    },
  },
  {
    title: "formula: a straight line",
    why: "m tilts the line about where it crosses the y axis; c slides it up and down.",
    spec: {
      kind: "formula",
      tex: String.raw`y = \note{slope}{\tangle{m}}\,x + \note{lift}{\tangle{c}}`,
      params: { m: { value: 0.5, min: -3, max: 3, step: 0.1 }, c: { value: 1, min: -5, max: 5, step: 0.5 } },
      notes: { slope: "the **slope**: how much $y$ rises for each step in $x$", lift: "the **intercept**: where it crosses $x = 0$" },
      plot: { x: [-5, 5], y: [-8, 8], curves: [{ f: "m*x + c", label: "y" }] },
    },
  },
  {
    title: "formula: a matrix warps the unit square",
    why: "Each column is where a basis vector lands. Drag the entries: the grid, the basis vectors and the square's area (the determinant) follow, and the square before the drag stays dashed.",
    spec: {
      kind: "formula",
      tex: String.raw`A = \begin{pmatrix} \tangle{a} & \tangle{b} \\ \tangle{c} & \tangle{d} \end{pmatrix}`,
      params: {
        a: { value: 1, min: -3, max: 3, step: 0.1 },
        b: { value: 0.5, min: -3, max: 3, step: 0.1 },
        c: { value: 0, min: -3, max: 3, step: 0.1 },
        d: { value: 1, min: -3, max: 3, step: 0.1 },
      },
      plane: { matrix: [["a", "b"], ["c", "d"]], show: { square: true, eigen: true }, extent: 3 },
    },
  },
  {
    title: "sentence: numbers you drag inside the words",
    why: "Bret Victor's Tangle: the numbers in the sentence are the controls, and the outputs follow. Click the optimiser to change it.",
    spec: {
      kind: "sentence",
      text: "A gradient of {g} with a learning rate of {lr} moves the weight by {step} under {opt}.",
      params: { g: { value: 10, min: 0.01, max: 100, step: 0.01, digits: 2 }, lr: { value: 0.01, min: 0.001, max: 0.5, step: 0.001, digits: 3 } },
      choices: { opt: ["plain gradient descent", "Adam, which divides by the gradient's size"] },
      // A choice is its option's index: 0 plain, 1 Adam (whose step is about the learning rate, whatever the gradient).
      outputs: { step: { f: "lr * (g * (1 - opt) + opt)", digits: 4 } },
    },
  },
  {
    title: "distribution: drag across for the median, up and down for the spread",
    why: "One number carries a whole distribution: across changes its first parameter, up and down its second. The curve before the drag stays dashed.",
    spec: {
      kind: "distribution",
      family: "lognorm",
      params: { scale: 10, s: 0.4 },
      template: "{mean} ± {sd}",
      text: "A run takes {dist} days.",
      digits: 1,
    },
  },
  {
    title: "derivation: the quadratic formula",
    why: "Step through it with the arrows or the keys: the line before stays above, dimmed; the result is framed at the end.",
    spec: {
      kind: "derivation",
      title: "The abc-formula",
      steps: [
        { tex: String.raw`ax^2 + bx + c = 0`, note: "A quadratic equation, with $a \\neq 0$." },
        { tex: String.raw`x^2 + \tfrac{b}{a}x + \tfrac{c}{a} = 0`, note: "Divide by $a$: the leading coefficient becomes 1." },
        { tex: String.raw`\left(x + \tfrac{b}{2a}\right)^2 = \tfrac{b^2 - 4ac}{4a^2}`, note: "Complete the square." },
        { tex: String.raw`x = \dfrac{-b \pm \sqrt{b^2 - 4ac}}{2a}`, note: "Take the square root of both sides." },
      ],
    },
  },
  {
    title: "formulas: a network wired by where each output is used",
    why: "Each \\use draws an arrow from the formula that produces it. Drag k and the band's value follows down the arrows; hover a formula to see what it depends on and what depends on it.",
    spec: {
      kind: "formulas",
      formulas: {
        mu: { tex: String.raw`\mu = \tfrac{1}{n}\textstyle\sum_i x_i`, label: "mean", f: "5" },
        var: { tex: String.raw`\sigma^2 = \tfrac{1}{n}\textstyle\sum_i (x_i - \use{mu})^2`, label: "variance", f: "4" },
        sigma: { tex: String.raw`\sigma = \sqrt{\use{var}}`, label: "standard deviation", f: "sqrt(var)" },
        z: { tex: String.raw`z_i = \frac{x_i - \use{mu}}{\note{scale}{\use{sigma}}}`, label: "standardised" },
        band: { tex: String.raw`b = \use{mu} + \tangle{k}\,\use{sigma}`, label: "upper band", f: "mu + k*sigma" },
      },
      params: { k: { value: 2, min: 0, max: 4, step: 0.5 } },
      notes: { scale: "measured in standard deviations" },
    },
  },
  {
    title: "geogebra: a matrix is where the basis vectors land",
    why: "Drag the tips of î and ĵ. The grid's image, the unit square and the matrix A, whose columns are those tips, follow; v is sent to 2·î + 1·ĵ wherever they land.",
    spec: {
      kind: "geogebra",
      commands: [
        "I=(1,0)", "J=(0,1)",
        "SetColor(I,\"#2f9e44\")", "SetColor(J,\"#e03131\")",
        "i=Vector(I)", "j=Vector(J)",
        "SetColor(i,\"#2f9e44\")", "SetColor(j,\"#e03131\")",
        "SetLineThickness(i,8)", "SetLineThickness(j,8)",
        "sq=Polygon((0,0),I,I+J,J)", "SetColor(sq,\"#f08c00\")",
        "v=Vector(2*I+1*J)", "SetCaption(v,\"v = 2î + ĵ\")", "ShowLabel(v,true)",
        "A={{x(I),x(J)},{y(I),y(J)}}",
        "det=Determinant(A)",
        "Text(\"det = \"+det, (-3.5,3.3))",
      ],
      window: [-4, 4, -3, 3.8],
      algebra: true,
      height: 440,
    },
  },
  {
    title: "geogebra: the cross product in 3D",
    why: "Drag a and b (in the 3D view, drag a point to move it in the plane, or along its line). a × b stays perpendicular to both, and its length is the area of the parallelogram they span.",
    spec: {
      kind: "geogebra",
      view: "3d",
      commands: [
        "A=(2,0,0)", "B=(1,2,0)",
        "a=Vector(A)", "b=Vector(B)",
        "c=Vector(Cross(A,B))", "SetColor(c,\"#ae3ec9\")", "SetLineThickness(c,7)",
        "P=Polygon((0,0,0),A,A+B,B)", "SetColor(P,\"#f08c00\")",
        "area=Length(c)",
      ],
      height: 460,
    },
  },
  {
    title: "geogebra: gradient descent on a valley, steep one way and flat the other",
    why: "The loss is x² + 10y². Slide the learning rate α: too small and the path crawls along the flat direction; too large and it bounces across the steep one. Drag the start S.",
    spec: {
      kind: "geogebra",
      commands: [
        "f(x,y)=x^2+10y^2",
        "Sequence(x^2+10y^2=k^2, k, 1, 5, 0.5)",
        "α=Slider(0.01,0.11,0.005)", "SetValue(α,0.04)",
        "S=(-4,1.5)",
        "L=IterationList((x(p)-α*2x(p), y(p)-α*20y(p)), p, {S}, 40)",
        "path=Polyline(L)", "SetColor(path,\"#1971c2\")", "SetLineThickness(path,5)",
        "end=Last(L)",
      ],
      window: [-5, 5, -2.5, 2.5],
      height: 400,
    },
  },
  {
    title: "mermaid: one step of training",
    why: "A Mermaid flowchart: the model writes the boxes and arrows, Mermaid lays them out.",
    spec: {
      kind: "mermaid",
      code: "flowchart LR\n  x[inputs x] --> f[\"model f(x; θ)\"]\n  f --> yhat[prediction ŷ]\n  yhat --> L[\"loss L(ŷ, y)\"]\n  y[labels y] --> L\n  L -->|backpropagation| g[\"gradient ∂L/∂θ\"]\n  g -->|θ ← θ − α·g| f",
    },
  },
  {
    title: "mermaid: backpropagation as a sequence",
    why: "A Mermaid sequence diagram: values go forward, gradients come back.",
    spec: {
      kind: "mermaid",
      code: "sequenceDiagram\n  participant X as input\n  participant H as hidden layer\n  participant Y as output\n  participant L as loss\n  X->>H: h = ReLU(W1 x)\n  H->>Y: ŷ = W2 h\n  Y->>L: L = (ŷ − y)²\n  L-->>Y: ∂L/∂ŷ = 2(ŷ − y)\n  Y-->>H: ∂L/∂h = W2ᵀ ∂L/∂ŷ\n  H-->>X: ∂L/∂W1 via the ReLU's slope",
    },
  },
  {
    title: "tikz: a commutative square (naturality)",
    why: "tikz-cd, the standard for commutative diagrams in mathematics: a natural transformation η between functors F and G, square by square.",
    spec: {
      kind: "tikz",
      code: String.raw`\begin{tikzcd}[column sep=large, row sep=large]
F(A) \arrow[r, "F(f)"] \arrow[d, "\eta_A"'] & F(B) \arrow[d, "\eta_B"] \\
G(A) \arrow[r, "G(f)"'] & G(B)
\end{tikzcd}`,
      caption: "Going right then down equals going down then right: $\\eta_B \\circ F(f) = G(f) \\circ \\eta_A$.",
    },
  },
  {
    title: "tikz: a sum of ReLU kinks (pgfplots)",
    why: "pgfplots, a textbook plot: three ReLU units, each a kink, weighted and summed into a piecewise-linear function.",
    spec: {
      kind: "tikz",
      code: String.raw`\begin{tikzpicture}
\begin{axis}[width=9cm, height=5.5cm, axis lines=middle, xmin=-2, xmax=2, ymin=-1.5, ymax=2.5, samples=200, legend pos=north west, legend style={font=\small}]
\addplot[blue, thick, domain=-2:2] {0.9*max(0, x+1) - 1.8*max(0, x) + 1.5*max(0, x-0.8)};
\addlegendentry{$y = \sum_d \phi_d\,\mathrm{ReLU}(\theta_{d0} + \theta_{d1}x)$}
\addplot[gray, dashed, domain=-2:2] {0.9*max(0, x+1)};
\addplot[gray, dashed, domain=-2:2] {-1.8*max(0, x)};
\addplot[gray, dashed, domain=-2:2] {1.5*max(0, x-0.8)};
\end{axis}
\end{tikzpicture}`,
    },
  },
];
