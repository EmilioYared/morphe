-- source: understandingdeeplearning-02-09-26-c
-- reads: chapter 15, Generative adversarial networks
import Mathlib.Analysis.SpecialFunctions.Log.Basic
import Mathlib.MeasureTheory.Integral.Bochner.Basic
import Formal.Learn

/-!
# Generative adversarial networks

Goodfellow et al., *Generative Adversarial Nets* (2014). A generator turns noise into
samples; a discriminator scores how real a sample looks. The discriminator is trained
to tell real from generated, the generator to fool it.

What is proved here: for a fixed generator, the best discriminator at a point is
`p_data / (p_data + p_g)` (the pointwise core of Proposition 1), and when the generator
matches the data the game is worth `-log 4`. What is stated and not yet proved: that
this is the least the game can be worth (Theorem 1).
-/

open MeasureTheory Real

namespace Formal

/-- The pointwise core of the optimal discriminator: for `a, b > 0`, the function
`y ↦ a log y + b log (1 - y)` on `(0, 1)` is largest at `y = a / (a + b)`. -/
theorem optimal_discriminator_pointwise {a b y : ℝ} (ha : 0 < a) (hb : 0 < b)
    (hy0 : 0 < y) (hy1 : y < 1) :
    a * log y + b * log (1 - y) ≤ a * log (a / (a + b)) + b * log (b / (a + b)) := by
  have hab : 0 < a + b := add_pos ha hb
  have h1y : 0 < 1 - y := by linarith
  have hA : 0 < a / (a + b) := div_pos ha hab
  have hB : 0 < b / (a + b) := div_pos hb hab
  -- log t ≤ t - 1, at the ratio of each term to its value at the optimum.
  have k1 := log_le_sub_one_of_pos (div_pos hy0 hA)
  have k2 := log_le_sub_one_of_pos (div_pos h1y hB)
  rw [log_div hy0.ne' hA.ne'] at k1
  rw [log_div h1y.ne' hB.ne'] at k2
  have e1 : a * (y / (a / (a + b)) - 1) = (a + b) * y - a := by
    field_simp
  have e2 : b * ((1 - y) / (b / (a + b)) - 1) = (a + b) * (1 - y) - b := by
    field_simp
  have m1 := mul_le_mul_of_nonneg_left k1 ha.le
  have m2 := mul_le_mul_of_nonneg_left k2 hb.le
  rw [e1] at m1
  rw [e2] at m2
  nlinarith [m1, m2]

variable {X : Type*} [MeasurableSpace X]

/-- The optimal discriminator for densities `pd` (the data) and `pg` (the generator). -/
noncomputable def optimalDiscriminator (pd pg : X → ℝ) : X → ℝ :=
  fun x => pd x / (pd x + pg x)

/-- What the game is worth to a fixed generator, once the discriminator plays its best:
`C(G) = E_{p_data}[log D*] + E_{p_g}[log (1 - D*)]`, written against a base measure. -/
noncomputable def gameValue (μ : Measure X) (pd pg : X → ℝ) : ℝ :=
  ∫ x, (pd x * log (optimalDiscriminator pd pg x) +
    pg x * log (1 - optimalDiscriminator pd pg x)) ∂μ

/-- When the generator matches the data exactly, the game is worth `-log 4`. -/
theorem gameValue_self (μ : Measure X) (pd : X → ℝ) (hint : ∫ x, pd x ∂μ = 1) :
    gameValue μ pd pd = -log 4 := by
  have h : ∀ x, pd x * log (optimalDiscriminator pd pd x) +
      pd x * log (1 - optimalDiscriminator pd pd x) = pd x * (-log 4) := by
    intro x
    unfold optimalDiscriminator
    by_cases h0 : pd x = 0
    · simp [h0]
    · have : pd x / (pd x + pd x) = 1 / 2 := by field_simp; ring
      rw [this]
      have h4 : log 4 = 2 * log 2 := by
        rw [show (4 : ℝ) = 2 ^ 2 by norm_num, log_pow]; norm_num
      rw [h4, show (1 : ℝ) - 1 / 2 = 1 / 2 by norm_num, one_div, log_inv]
      ring
  unfold gameValue
  simp_rw [h]
  rw [integral_mul_const, hint, one_mul]

/-- **Goodfellow et al., Theorem 1.** For probability densities, no generator does
better than matching the data: the game is worth at least `-log 4`. -/
theorem gameValue_ge (μ : Measure X) (pd pg : X → ℝ)
    (hpd : ∀ x, 0 ≤ pd x) (hpg : ∀ x, 0 ≤ pg x)
    (hd : ∫ x, pd x ∂μ = 1) (hg : ∫ x, pg x ∂μ = 1) :
    -log 4 ≤ gameValue μ pd pg := by
  sorry

/-! ## The two players, as learners -/

section Players

variable {Θg Θd Z S : Type}
  [NormedAddCommGroup Θg] [InnerProductSpace ℝ Θg] [CompleteSpace Θg]
  [NormedAddCommGroup Θd] [InnerProductSpace ℝ Θd] [CompleteSpace Θd]
  [NormedAddCommGroup Z] [InnerProductSpace ℝ Z] [CompleteSpace Z]
  [NormedAddCommGroup S] [InnerProductSpace ℝ S] [CompleteSpace S]

/-- A GAN: a generator from noise `Z` to samples `S`, and a discriminator that scores a
sample, each with its own parameters. -/
structure GAN (Θg Θd Z S : Type) where
  generator : Θg → Z → S
  discriminator : Θd → S → ℝ

/-- The discriminator, as a gradient learner. Trained on the quadratic error, as here,
this is the least-squares GAN (Mao et al., 2017); the original game's cross-entropy
needs a different error, which *Backprop as Functor* allows and this file does not. -/
noncomputable def GAN.discriminatorLearner (G : GAN Θg Θd Z S) (ε : ℝ) : Learner S ℝ :=
  gradLearner ε G.discriminator

/-- The generator is trained through the discriminator: the two learners composed,
so the generator learns from what the discriminator requests of its samples. -/
noncomputable def GAN.generatorLearner (G : GAN Θg Θd Z S) (ε : ℝ) : Learner Z ℝ :=
  (G.discriminatorLearner ε).comp (gradLearner ε G.generator)

end Players

end Formal
