/-!
# Rewards snapshot: every hour of a slot is equally likely

`rewards.mjs snapshot --once` runs once an hour. A slot is `k` hours long (4 in Brainblox).
At run `i` (0-based) of the slot, if no snapshot was taken yet, it takes one with chance
`1 / (k - i)`, the number of runs left in the slot.

The chance that run `i` is the one that takes it is

  (1 - 1/k) · (1 - 1/(k-1)) · … · (1 - 1/(k-i+1)) · 1/(k-i)

We keep it as a fraction of natural numbers: `skip k i / den k i` is the chance that runs
`0 … i-1` all skipped, and the chance for run `i` is `skip k i / (den k i * (k - i))`.
The theorem `take_chance` says that fraction equals `1 / k` for every `i < k`.
-/
namespace Brainblox.Snapshot

/-- Numerator of the chance that the first `i` runs of a `k`-run slot all skipped. -/
def skip (k : Nat) : Nat → Nat
  | 0 => 1
  | i + 1 => skip k i * (k - i - 1)

/-- Denominator of the same chance. -/
def den (k : Nat) : Nat → Nat
  | 0 => 1
  | i + 1 => den k i * (k - i)

/-- After `i` skips the chance left is `(k - i) / k`. -/
theorem skip_left (k i : Nat) (h : i ≤ k) : skip k i * k = den k i * (k - i) := by
  induction i with
  | zero => simp [skip, den]
  | succ i ih =>
    have ih := ih (by omega)
    have e : k - i = (k - i - 1) + 1 := by omega
    calc skip k (i + 1) * k = (skip k i * k) * (k - i - 1) := by
            simp only [skip]; rw [Nat.mul_right_comm]
      _ = den k i * (k - i) * (k - i - 1) := by rw [ih]
      _ = den k (i + 1) * (k - (i + 1)) := by
            simp only [den]; congr 1

/-- Run `i` takes the snapshot with chance `1 / k`: `skip / (den * (k - i)) = 1 / k`,
written without division as `skip * k = den * (k - i) * 1`. -/
theorem take_chance (k i : Nat) (h : i < k) :
    skip k i * k = den k i * (k - i) * 1 := by
  rw [Nat.mul_one]; exact skip_left k i (Nat.le_of_lt h)

/-- The denominator is never zero inside the slot, so the fraction is well defined. -/
theorem den_pos (k i : Nat) (h : i ≤ k) : 0 < den k i * (k - i) ∨ i = k := by
  by_cases hik : i = k
  · exact Or.inr hik
  · left
    apply Nat.mul_pos _ (by omega)
    induction i with
    | zero => simp [den]
    | succ i ih => simp only [den]; exact Nat.mul_pos (ih (by omega) (by omega)) (by omega)

/-- The Brainblox slot: 4 hourly runs, each with chance 1/4. -/
example : skip 4 0 * 4 = den 4 0 * 4 ∧ skip 4 1 * 4 = den 4 1 * 3 ∧
    skip 4 2 * 4 = den 4 2 * 2 ∧ skip 4 3 * 4 = den 4 3 * 1 := by decide

end Brainblox.Snapshot
