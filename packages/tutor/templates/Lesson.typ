// The lesson format, by example.
//
// Every function here is defined in PREVIEW_PRELUDE in
// apps/desktop/src-tauri/src/preview.rs, which the app injects before each
// render. Nothing is imported and nothing needs to be.
//
// The point of the format: a lesson is its own record. #answer holds what
// the learner wrote, #verdict holds the grade, and #hint carries a
// `revealed` flag that is flipped in the source. There is no separate save
// step, because the document IS the state.
//
// This file is checked by packages/ontology/check_vault_renders.py, so a
// change to the prelude that breaks the format fails there rather than in
// front of a learner.

#show: lesson.with(
  "Python 01 — Introduction",
  course: "onedrive-1-10-6-2026",
  chapter: 2,
  taught: "2026-10-07",
)

#beat(1, "Every value has a type")[
  In Python every value is an object with a type, and Python works the type
  out from the value itself.

  ```python
  x = 5       # type(x) -> int
  x = 3.14    # type(x) -> float
  x = "CSC243"  # type(x) -> str
  ```

  The same name `x` holds three different types at different times. *The
  variable is only a label. The object carries the type.*
]

#checkpoint(id: "c1", rung: 4)[
  `x = 5` then `x = 5.0`. The name did not change. What did?
]

#answer(id: "c1")[
  at the low level x is just a pointer when you first gave it to point to 5
  it pointed to the memory where we had 5 as an object saved, when you gave
  it 5.0 it pointed to a new object so we had newer data and another object
  different from the first one
]

#verdict(id: "c1", correct: true)[
  Each assignment makes `x` refer to an object, and `5.0` is a new float
  object, so the type changes with the object rather than with the name.

  One wording point: "pointer" is closer to C than to Python. Here `x` is a
  *name bound to an object*. Same idea, different vocabulary.
]

#beat(2, "What arithmetic gives back")[
  The result type depends on the operator as much as the operands.

  ```python
  12 / 4   # 3.0  float — / always gives a float
  12 // 4  # 3    int   — integer division
  7 % 2    # 1    int   — the remainder
  ```
]

#checkpoint(id: "c2", rung: 4)[
  What does `8 * 3 % 5` evaluate to? Show the order you used.
]

#hint(id: "c2", level: 1, revealed: false)[
  `*` and `%` share one precedence level, so they run left to right.
]

#answer(id: "c2")[
  16 % 5 which gives 1
]

#verdict(id: "c2", correct: false)[
  Your last step gives 1 from 16, so the question is where the 16 came
  from. Walk me through how you got it from `8 * 3`.
]

#answer(id: "c2")[
  24 % 5 gives 4 my bad
]

#verdict(id: "c2", correct: true)[
  `24 % 5` is 4. Your first slip was in the multiplication, not in the
  precedence — the order you used was right.
]

#aside[
  `//` on negative numbers floors rather than truncating, so `-7 // 2` is
  `-4` and not `-3`. The chapter uses `//` without building this.
]

#beat(3, "Strings")[
  A string is a sequence of characters, and each character has a position.

  ```python
  st = "LAU"
  st[0]   # 'L'
  st[-1]  # 'U'   negative counts from the end
  len(st) # 3
  ```
]

#checkpoint(id: "c3", rung: 5)[
  Given `s = "CSC243"`, what do `s[2]`, `s[-2]` and `len(s)` return, and
  what type is each?
]

#produced(
  "Names are bound to objects, not to values",
  "Operator precedence in arithmetic expressions",
)
