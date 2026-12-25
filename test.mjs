// node --test test.mjs: parsing of real Lean and cargo output, links, project finding. No network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseGithub, parseErrors, sorryWarnings, findProjects, leanStats, summary, explainPrompt, failedJobs, isSolanaProgram, rustTooOld } from './check.mjs'

const LEAN = `✖ [2/4] Building Bad.A
trace: .> LEAN_PATH=././.lake/build/lib lean ././././Bad/A.lean
error: ././././Bad/A.lean:1:30: tactic 'decide' proved that the proposition
  1 + 1 = 3
is false
warning: ././././Bad/A.lean:2:8: declaration uses 'sorry'
error: ././././Bad/A.lean:3:15: type mismatch
  "x"
has type
  String : Type
but is expected to have type
  Nat : Type
error: Lean exited with code 1
Some required builds logged failures:
- Bad.A
error: build failed`.split('\n')

const RUST = `    Checking bad v0.1.0 (/tmp/bad/rust)
error[E0425]: cannot find value \`y\` in this scope
 --> src/main.rs:1:46
  |
error[E0308]: mismatched types
 --> src/main.rs:1:26
error: could not compile \`bad\` (bin "bad") due to 2 previous errors
error[E0425]: cannot find value \`y\` in this scope
 --> src/main.rs:1:46
error: could not compile \`bad\` (bin "bad" test) due to 2 previous errors`.split('\n')

test('github links', () => {
  assert.deepEqual(parseGithub('https://github.com/anontzi/brainblox-lean'), { owner: 'anontzi', repo: 'brainblox-lean', branch: null, url: 'https://github.com/anontzi/brainblox-lean.git' })
  assert.equal(parseGithub('github.com/a/b.git/').repo, 'b')
  assert.equal(parseGithub('https://github.com/a/b/tree/dev').branch, 'dev')
  for (const bad of ['https://gitlab.com/a/b', 'https://github.com/a', 'file:///etc', 'https://github.com/a/b;rm -rf ~', '--upload-pack=x', 'https://github.com/a/..']) assert.equal(parseGithub(bad), null, bad)
})

test('lean errors', () => {
  const e = parseErrors('lean', LEAN)
  assert.equal(e.length, 2)
  assert.deepEqual([e[0].file, e[0].line], ['Bad/A.lean', 1])
  assert.match(e[0].msg, /is false/)
  assert.match(e[1].msg, /expected to have type\n  Nat/)
  assert.equal(sorryWarnings(LEAN), 1)
})

test('cargo errors, one per place', () => {
  const e = parseErrors('rust', RUST)
  assert.deepEqual(e.map(x => [x.file, x.line]), [['src/main.rs', 1], ['src/main.rs', 1]])
  assert.match(e[0].msg, /E0425/)
})

test('finds projects and counts theorems', () => {
  const d = mkdtempSync(join(tmpdir(), 'bbx-'))
  mkdirSync(join(d, 'proofs/Foo'), { recursive: true }); mkdirSync(join(d, 'tool/src'), { recursive: true }); mkdirSync(join(d, 'ws/a'), { recursive: true })
  writeFileSync(join(d, 'proofs/lakefile.lean'), ''); writeFileSync(join(d, 'proofs/Foo/A.lean'), 'theorem a : True := trivial\n-- theorem not_this\n/- lemma nor_this -/\n@[simp] lemma b : True := by sorry\n')
  writeFileSync(join(d, 'tool/Cargo.toml'), '[package]'); writeFileSync(join(d, 'ws/Cargo.toml'), '[workspace]\nmembers=["a"]'); writeFileSync(join(d, 'ws/a/Cargo.toml'), '[package]')
  const p = findProjects(d).map(x => [x.kind, x.dir.slice(d.length + 1)]).sort()
  assert.deepEqual(p, [['lean', 'proofs'], ['rust', 'tool'], ['rust', 'ws']])
  assert.deepEqual(leanStats(join(d, 'proofs')), { theorems: 2, sorry: 1 })
})

test('summary and the question for the AI', () => {
  const res = { ok: false, projects: [{ kind: 'lean', path: '.', ok: false, errors: parseErrors('lean', LEAN), theorems: 2, sorry: 1 }, { kind: 'rust', path: 'tool', ok: true, errors: [] }] }
  assert.equal(summary(res), '✗ .: 2 errors (2 theorems, 1 sorry)\n✓ tool: compiles (Rust)')
  assert.match(explainPrompt(res), /Lean 4 compiler errors[\s\S]*Bad\/A.lean:1/)
  assert.equal(explainPrompt({ projects: [{ errors: [] }] }), null)
})

test('skipped projects', () => {
  assert.equal(summary({ projects: [{ kind: 'rust', path: 'tool', ok: false, skipped: true, errors: [], reason: 'skipped, Rust (rustup) is not installed' }] }), '– tool: skipped, Rust (rustup) is not installed')
})

test('failed lake jobs without a file:line error', () => {
  const lines = ['✔ [2089/2092] Built LeanSVM.Main:c.o (2.1s)', '✖ [2091/2092] Linking lean-svm', 'trace: .> leanc -o lean-svm …', 'ld: library not found for -lSystem', 'clang: error: linker command failed with exit code 1', 'error: Lean exited with code 1', 'Some required builds logged failures:']
  const j = failedJobs(lines)
  assert.equal(j.length, 1)
  assert.equal(j[0].file, 'Linking lean-svm')
  assert.match(j[0].msg, /library not found/)
  assert.doesNotMatch(j[0].msg, /trace:/)
})

test('Solana programs and old Rust', () => {
  const d = mkdtempSync(join(tmpdir(), 'bbx-')); mkdirSync(join(d, 'src'))
  writeFileSync(join(d, 'Cargo.toml'), '[package]\nname="c"\n[lib]\ncrate-type = ["cdylib"]'); writeFileSync(join(d, 'src/lib.rs'), '#![no_std]\n')
  assert.equal(isSolanaProgram(d), true)
  writeFileSync(join(d, 'src/lib.rs'), 'fn main() {}\n')
  assert.equal(isSolanaProgram(d), false)
  assert.equal(rustTooOld(['error: rustc 1.91.1 is not supported by the following packages:', '  foo@2.0 requires rustc 1.92']), true)
  assert.equal(rustTooOld(['error[E0308]: mismatched types']), false)
})
