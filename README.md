# brainblox-lean

Proofs and an offline checker for the rules behind [Brainblox](https://github.com/anontzi/brainblox) rewards.
The Lean 4 files prove the rules hold for every input, not only the cases we tested. The Rust tool runs the
same rules on your machine, with no network.

## What is proved

| File | Rule in the game | Theorem |
|---|---|---|
| `Brainblox/Snapshot.lean` | `rewards.mjs snapshot --once` runs every hour and, if the 4-hour slot has no snapshot yet, takes one with chance 1 / (runs left in the slot). | `take_chance`: every run of a `k`-run slot takes the snapshot with chance exactly `1/k`, so no hour is favoured. |
| `Brainblox/Split.lean` | A fill splits the pool by score: `pool * score / total`. | `payout_le_pool`: with payouts rounded down to lamports, the payouts together never exceed the pool. |
| `Brainblox/Bind.lean` | The game writes `brainblox bind \| wallet <address> \| ML-DSA-44` (`bindText` in `rewards.js`) and the reader takes the first word after the fixed start (`parseBind`). | `parse_bind`: reading back a written memo gives the same address, for any address without spaces. |

The proofs use plain Lean 4 (no Mathlib), so they build in seconds.

```
lake build
```

`Build completed successfully` means every theorem checked. There is no `sorry` in the code.

## Offline checker

```
cd checker
cargo build --release
./target/release/bbx-check memo "brainblox bind | wallet AvXkkxsFTniRzcDkRGi7jbmyqncrwbFuY3LdDSCb6n6n | ML-DSA-44"
./target/release/bbx-check bind <wallet>
./target/release/bbx-check split 1000000000 3 3 4
./target/release/bbx-check snapshot 4 100000
```

- `memo` reads a bind memo and checks the wallet is a 32-byte base58 Solana address.
- `bind` prints the memo the game writes for a wallet.
- `split` gives each score its lamports, rounded down, and shows what is left in the pool.
- `snapshot` simulates the hourly rule and prints how often each run took the snapshot next to the 1/k from the proof.

`cargo test` runs the same checks as tests, including the real bind memo of wallet `AvXkk…` from
Edgenet tx [`46406c62…`](https://explorer.solana.com/tx/46406c6219947e82843ee24a992411d2474f985733b503f1ea3aa5691f82f8d0?cluster=edgenet).

## Notes

- The models are written in Lean next to the JavaScript, not extracted from it. Each file says which function it
  follows, so a change in `rewards.js` or `rewards.mjs` should come with a change here.
- Writing `Split.lean` showed that `rewards.mjs` rounded each reward to 9 decimals, so summed rewards could go over the
  pool by less than one lamport per player. It now rounds down to whole lamports, as in the proof.
- Not covered yet: the ML-DSA-44 signature itself, the XP totals read from memos, and the square-root score.

## Toolchain

Lean `v4.15.0` (see `lean-toolchain`), Rust stable. CI runs both on every push.

## License

Apache-2.0, same as Brainblox.
