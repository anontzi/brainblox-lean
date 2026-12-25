/-!
# Rewards split: a fill never pays out more than the pool

Each player gets `pool * score / total` lamports, rounded down, where `total` is the sum of all
scores. The theorem `payout_le_pool` says the payouts together never exceed the pool.
-/
namespace Brainblox.Split

def sum : List Nat → Nat
  | [] => 0
  | x :: xs => x + sum xs

/-- The lamports each score gets from `pool`, rounded down. -/
def payouts (pool total : Nat) (scores : List Nat) : List Nat :=
  scores.map fun s => pool * s / total

theorem add_div_le (a b c : Nat) : a / c + b / c ≤ (a + b) / c := by
  rcases Nat.eq_zero_or_pos c with hc | hc
  · simp [hc]
  · rw [Nat.le_div_iff_mul_le hc, Nat.add_mul]
    exact Nat.add_le_add (Nat.div_mul_le_self a c) (Nat.div_mul_le_self b c)

theorem sum_payouts_le (pool total : Nat) (scores : List Nat) :
    sum (payouts pool total scores) ≤ pool * sum scores / total := by
  induction scores with
  | nil => simp [payouts, sum]
  | cons s ss ih =>
    simp only [payouts, List.map, sum] at *
    calc pool * s / total + sum (ss.map fun s => pool * s / total)
        ≤ pool * s / total + pool * sum ss / total := Nat.add_le_add_left ih _
      _ ≤ (pool * s + pool * sum ss) / total := add_div_le _ _ _
      _ = pool * (s + sum ss) / total := by rw [Nat.mul_add]

/-- With `total` the real sum of the scores, the payouts fit in the pool. -/
theorem payout_le_pool (pool : Nat) (scores : List Nat) :
    sum (payouts pool (sum scores) scores) ≤ pool := by
  have h := sum_payouts_le pool (sum scores) scores
  by_cases hz : sum scores = 0
  · have z : pool * sum scores / sum scores = 0 := by simp [hz]
    omega
  · rw [Nat.mul_div_cancel _ (Nat.pos_of_ne_zero hz)] at h; exact h

example : sum (payouts 1000000000 (sum [3, 3, 4]) [3, 3, 4]) ≤ 1000000000 := payout_le_pool _ _

end Brainblox.Split
