/-!
# Bind memo: what the game writes is what the reader reads back

The game writes `brainblox bind | wallet <address> | ML-DSA-44` (`bindText` in `rewards.js`).
The reader takes the text after `brainblox bind | wallet ` up to the next space (`parseBind`).
Modelled on lists of characters, `parse_bind` says reading back a written memo gives the same
address, for any address without spaces (base58 has none).
-/
namespace Brainblox.Bind

def head : List Char := "brainblox bind | wallet ".toList
def tail : List Char := " | ML-DSA-44".toList

def bindText (w : List Char) : List Char := head ++ w ++ tail

/-- Characters up to the first space. -/
def word : List Char → List Char
  | [] => []
  | c :: cs => if c = ' ' then [] else c :: word cs

/-- Reads the address back: drop the fixed start, keep the first word. -/
def parseBind (m : List Char) : Option (List Char) :=
  if head.isPrefixOf m then
    let w := word (m.drop head.length)
    if w.isEmpty then none else some w
  else none

theorem word_append (w rest : List Char) (hw : ' ' ∉ w) (hr : rest.head? = some ' ') :
    word (w ++ rest) = w := by
  induction w with
  | nil =>
    cases rest with
    | nil => simp at hr
    | cons c cs => simp at hr; subst hr; simp [word]
  | cons c cs ih =>
    have hc : c ≠ ' ' := fun e => hw (e ▸ List.mem_cons_self _ _)
    have hcs : ' ' ∉ cs := fun m => hw (List.mem_cons_of_mem _ m)
    simp [word, hc, ih hcs]

theorem prefix_head (w : List Char) : head.isPrefixOf (bindText w) = true := by
  rw [List.isPrefixOf_iff_prefix]; simp [bindText, List.append_assoc]

/-- Writing a memo and reading it back gives the same address. -/
theorem parse_bind (w : List Char) (hw : ' ' ∉ w) (hne : w ≠ []) :
    parseBind (bindText w) = some w := by
  have hd : (bindText w).drop head.length = w ++ tail := by
    simp [bindText, List.append_assoc]
  have ht : tail.head? = some ' ' := by decide
  simp only [parseBind, prefix_head, if_true, hd, word_append w tail hw ht]
  cases w with
  | nil => exact absurd rfl hne
  | cons _ _ => rfl

example : parseBind (bindText "AvXkkxsFTniRzcDkRGi7jbmyqncrwbFuY3LdDSCb6n6n".toList)
    = some "AvXkkxsFTniRzcDkRGi7jbmyqncrwbFuY3LdDSCb6n6n".toList := by
  apply parse_bind <;> decide

end Brainblox.Bind
