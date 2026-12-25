# Changelog

## 2026-12-25

- `check.mjs`: give a GitHub link and your computer clones it and checks every Lean (`lake build`) and Rust (`cargo check`) project in it, with errors by file and line. The Brainblox CHECK terminal uses it, and the local AI explains the errors.
- The rewards proofs and `bbx-check` moved to `examples/brainblox-rewards`, as the project to try it on.

- Lean 4 proofs: snapshot chance is 1/k for every hour, payouts never exceed the pool, bind memo reads back the same wallet.
- `bbx-check`, an offline Rust tool for bind memos, splits and snapshot timing, with tests.
- CI for `lake build` and `cargo test`.
