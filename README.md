# brainblox-lean

Give it a GitHub link, and your own computer checks the code: every Lean 4 proof is checked by Lean itself, every Rust
project by `cargo check`. Then the small AI that runs in [Brainblox](https://github.com/anontzi/brainblox) explains
the errors in plain words. Only the downloads need the internet: the clone, and the first time a repo needs them, its Lean version, Lean packages and Rust crates. Nothing is downloaded until you run a check, and then only what that repo needs. Those downloads happen first, then the tool says the internet can go off, and the checking and the AI run offline.

It runs on its own today. It is built to be the engine behind a CHECK terminal in the Brainblox bunker, which is not in the live game yet.

## In the game (planned, not in the live game yet)

1. Run Brainblox on your computer: `curl -fsSL https://brainblox.world/play.sh | bash`
   (the web version cannot run Lean or cargo on your computer, so the terminal there only shows how to get this one).
2. Walk into the bunker and press E at the CHECK terminal.
3. Type `check https://github.com/owner/repo` and answer `y`.
4. The repo is cloned, every Lean and Rust project in it is found (up to 3 folders down) and checked, with a progress bar
   while Lean builds. You get one line per project, the first errors with file and line, and the AI's explanation.
5. No Lean or Rust on your computer yet? The terminal says which one the repo needs and offers to install it with the
   official installer (elan for Lean, rustup for Rust, into your home folder, no password). Answer `y` and it installs and
   goes on with the check. Anything that still cannot be installed is skipped and shown as skipped.

## On its own

```
node check.mjs https://github.com/owner/repo
node check.mjs https://github.com/owner/repo --install    # install Lean (elan) / Rust (rustup) first if missing
VERBOSE=1 node check.mjs https://github.com/owner/repo     # also print the build output
CHECK_TIMEOUT_MIN=180 node check.mjs …                      # builds stop after 90 minutes unless you change it
```

The exit code is 0 when every project passes. A big repo takes a while the first time: for example toly's
[lean-svm](https://github.com/aeyakovenko/lean-svm) has close to 2,000 build steps.

## What a result means

| Line | Meaning |
|---|---|
| `✓ proofs: every proof checked by Lean (12 theorems)` | `lake build` passed with no `sorry`: Lean accepted every proof. |
| `⚠ proofs: builds, but 2 proofs are left as sorry` | It builds, but some proofs are not done. |
| `✓ tool: compiles (Rust)` | `cargo check` passed. |
| `✗ proofs: 3 errors` | The errors follow, with file, line and Lean's own message. |
| `– tool: skipped, Rust (rustup) is not installed` | That project was not checked because its tool is missing. |
| `– program: skipped, a Solana program` | An on-chain program (`no_std`): it builds with `cargo build-sbf` from the Solana CLI, which is used when installed. |
| `✗ tool: needs a newer Rust` | A dependency needs a newer Rust; the game offers `rustup update`, the CLI does it with `--install`. |

When Lean fails without a `file:line` error (for example while linking a program), the job that failed and its output
are shown instead, so the cause is visible.

Pass or fail comes from Lean and cargo, never from the AI. The AI only explains the errors, and as a small model it can
be wrong.

## Needs

- Node.js 20+ and git
- Lean through [elan](https://lean-lang.org/install) for Lean projects (the tool offers to install it). The first time a project asks for a Lean version
  you don't have, elan downloads it (internet). Projects that use Mathlib also fetch its build cache, about 5 GB the first time.
- [Rust](https://rustup.rs) for Rust projects (the tool offers to install it)

## Safety

Building a project runs its own build steps (`lakefile.lean`, `build.rs`, macros) on your computer, so only check repos
you trust; the game asks before every check. Only `github.com` links are accepted, git runs with no shell, the clone goes
to a temporary folder and is deleted afterwards, and in the game only pages from your own computer can start a check.

## Example: the Brainblox rewards rules

`examples/brainblox-rewards` is a real project to try it on, `check https://github.com/anontzi/brainblox-lean`:

| File | Theorem |
|---|---|
| `Brainblox/Snapshot.lean` | `take_chance`: each hour of a 4-hour slot takes the rewards snapshot with chance exactly 1/4. |
| `Brainblox/Split.lean` | `payout_le_pool`: payouts rounded down to lamports never add up to more than the pool. |
| `Brainblox/Bind.lean` | `parse_bind`: the bind memo the game writes reads back as the same wallet. |

Next to it, `checker/` is `bbx-check`, a small Rust tool for the same rules (`memo`, `bind`, `split`, `snapshot`).
Writing `Split.lean` found that `rewards.mjs` rounded rewards to 9 decimals, which could go over the pool by less than
one lamport per player; it now rounds down, as proved.

## Tests

```
node --test test.mjs
```

Parsing is tested on real Lean 4.15 and cargo output. CI also builds the example and runs its Rust tests.

## License

Apache-2.0, same as Brainblox.
