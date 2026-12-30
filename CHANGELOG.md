# Changelog

## 2026-12-31

- README: the CHECK terminal is not in the live game yet.

## 2026-12-26

- Docs: say plainly that nothing is downloaded until you run a check, and then only what that repo needs.
- When you run a check, everything that needs the internet now happens first, under one "keep the internet on" step: the clone, the Lean version (`lake --version`), Lean packages (`lake resolve-deps`), Mathlib's cache and Rust crates (`cargo fetch`). Only after that does it say the internet can go off, and `cargo check` runs `--offline`.
- A Lean build that fails without a `file:line` error now shows the job that failed and its output.
- Solana on-chain programs (`no_std`) are built with `cargo build-sbf` when the Solana CLI is there, and shown as skipped when it is not, instead of failing `cargo check`.
- A dependency that needs a newer Rust is reported as such, with `rustup update` offered (`--install` in the CLI).
- Missing Lean or Rust is no longer a dead end: `check.mjs` says which one a repo needs and installs it with the official installer (elan, rustup) when asked (`--install`, or `y` in the game). What still cannot be installed is skipped and shown as skipped.
- Builds may run 90 minutes by default (`CHECK_TIMEOUT_MIN` changes it), so big repos like lean-svm finish.
- A clear message when the Lean version a repo asks for cannot be downloaded.

## 2026-12-25

- `check.mjs`: give a GitHub link and your computer clones it and checks every Lean (`lake build`) and Rust (`cargo check`) project in it, with errors by file and line. The Brainblox CHECK terminal uses it, and the local AI explains the errors.
- The rewards proofs and `bbx-check` moved to `examples/brainblox-rewards`, as the project to try it on.

- Lean 4 proofs: snapshot chance is 1/k for every hour, payouts never exceed the pool, bind memo reads back the same wallet.
- `bbx-check`, an offline Rust tool for bind memos, splits and snapshot timing, with tests.
- CI for `lake build` and `cargo test`.
