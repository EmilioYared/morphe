-- source: understandingdeeplearning-02-09-26-c
-- reads: chapter 7, Gradients and initialization
import Mathlib.Analysis.InnerProductSpace.PiL2
import Mathlib.Analysis.Calculus.Gradient.Basic
import Mathlib.Logic.Equiv.Prod

/-!
# Learners, after *Backprop as Functor*

Fong, Spivak and Tuyéras, *Backprop as Functor: A compositional perspective on
supervised learning* (2019). A learner is a parametrised function that can also
say how to change its parameters, and what it would rather have been given, when
shown the answer it should have produced. Learners compose, and composing their
requests is backpropagation.
-/

universe u

namespace Formal

/-- A learner from `A` to `B`: a parameter space, a forward pass, an update, and a
request that sends a corrected input back to whatever came before. -/
structure Learner (A B : Type u) where
  /-- The parameters: weights and biases. -/
  P : Type u
  /-- The forward pass. -/
  implement : P → A → B
  /-- Given an input and the output it should have produced, better parameters. -/
  update : P → A → B → P
  /-- Given an input and the output it should have produced, the input it would rather have had. -/
  request : P → A → B → A

namespace Learner

variable {A B C D : Type u}

/-- The learner that passes its input through and learns nothing. -/
def id (A : Type u) : Learner A A where
  P := PUnit
  implement _ a := a
  update p _ _ := p
  request _ _ b := b

/-- Run `f`, then `g`. `g` learns from the answer; `f` learns from what `g` requests. -/
def comp (g : Learner B C) (f : Learner A B) : Learner A C where
  P := f.P × g.P
  implement p a := g.implement p.2 (f.implement p.1 a)
  update p a c :=
    (f.update p.1 a (g.request p.2 (f.implement p.1 a) c), g.update p.2 (f.implement p.1 a) c)
  request p a c := f.request p.1 a (g.request p.2 (f.implement p.1 a) c)

/-- The forward pass of a composite is the composite of the forward passes. -/
theorem comp_implement (g : Learner B C) (f : Learner A B) (p : f.P × g.P) :
    (g.comp f).implement p = g.implement p.2 ∘ f.implement p.1 :=
  rfl

/-- Two learners are the same learner when their parameters correspond and every
part agrees across the correspondence. -/
structure Iso (f g : Learner A B) where
  /-- The correspondence of parameters. -/
  e : f.P ≃ g.P
  implement : ∀ p a, g.implement (e p) a = f.implement p a
  update : ∀ p a b, g.update (e p) a b = e (f.update p a b)
  request : ∀ p a b, g.request (e p) a b = f.request p a b

/-- Composing with the identity on the right changes nothing. -/
def compIdIso (f : Learner A B) : Iso (f.comp (id A)) f where
  e := Equiv.punitProd f.P
  implement _ _ := rfl
  update _ _ _ := rfl
  request _ _ _ := rfl

/-- Composing with the identity on the left changes nothing. -/
def idCompIso (f : Learner A B) : Iso ((id B).comp f) f where
  e := Equiv.prodPUnit f.P
  implement _ _ := rfl
  update _ _ _ := rfl
  request _ _ _ := rfl

/-- Composition is associative: the two bracketings are the same learner. -/
def assocIso (h : Learner C D) (g : Learner B C) (f : Learner A B) :
    Iso (h.comp (g.comp f)) ((h.comp g).comp f) where
  e := Equiv.prodAssoc f.P g.P h.P
  implement _ _ := rfl
  update _ _ _ := rfl
  request _ _ _ := rfl

end Learner

/-! ## Gradient descent as a learner -/

section Gradient

variable {Θ Θ' X Y Z : Type}
  [NormedAddCommGroup Θ] [InnerProductSpace ℝ Θ] [CompleteSpace Θ]
  [NormedAddCommGroup Θ'] [InnerProductSpace ℝ Θ'] [CompleteSpace Θ']
  [NormedAddCommGroup X] [InnerProductSpace ℝ X] [CompleteSpace X]
  [NormedAddCommGroup Y] [InnerProductSpace ℝ Y] [CompleteSpace Y]
  [NormedAddCommGroup Z] [InnerProductSpace ℝ Z] [CompleteSpace Z]

/-- The quadratic error of a forward pass against the output it should have produced. -/
noncomputable def sqError (y t : Y) : ℝ := ‖y - t‖ ^ 2 / 2

/-- A parametrised function, made a learner by gradient descent on the quadratic
error: the parameters step down the error's gradient by `ε`, and the request steps
the input down it by one. -/
noncomputable def gradLearner (ε : ℝ) (I : Θ → X → Y) : Learner X Y where
  P := Θ
  implement := I
  update p x t := p - ε • gradient (fun q => sqError (I q x) t) p
  request p x t := x - gradient (fun x' => sqError (I p x') t) x

/-- Composing two parametrised functions: the parameters are both sets, side by side. -/
def paraComp (g : Θ' → Y → Z) (f : Θ → X → Y) : Θ × Θ' → X → Z :=
  fun p x => g p.2 (f p.1 x)

/-- **Backpropagation is composition.** What a composite of gradient learners asks
of its input is the gradient of the whole error, found by the chain rule: the second
learner's request, passed back through the first. (Fong, Spivak and Tuyéras,
Theorem 3.2, for the request and the quadratic error.) -/
theorem gradLearner_comp_request (ε : ℝ) (f : Θ → X → Y) (g : Θ' → Y → Z)
    (p : Θ) (q : Θ') (x : X) (t : Z)
    (hf : DifferentiableAt ℝ (f p) x) (hg : DifferentiableAt ℝ (g q) (f p x)) :
    ((gradLearner ε g).comp (gradLearner ε f)).request (p, q) x t =
      x - gradient (fun x' => sqError (paraComp g f (p, q) x') t) x := by
  sorry

end Gradient

end Formal
