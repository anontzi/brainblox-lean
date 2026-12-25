// Brainblox code check: give it a GitHub link, it clones the repo and checks every Lean and Rust project in it
// on your own computer. Lean projects are built with `lake build` (every proof is checked by Lean), Rust projects
// with `cargo check`. Nothing is downloaded until you run a check; then only what that repo needs (clone, Lean version, packages, crates), and the checking runs offline. No dependencies: Node 20+, git, and Lean (elan) or Rust.
//
//   node check.mjs https://github.com/owner/repo
//
// The Brainblox game uses the same file (as codecheck.mjs) behind its terminal in the bunker.

import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, mkdirSync, rmSync } from 'node:fs'
import { join, relative } from 'node:path'
import { tmpdir, homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const HOME = homedir()
const ENV = { ...process.env, PATH: [join(HOME, '.elan', 'bin'), join(HOME, '.cargo', 'bin'), process.env.PATH].join(':'), GIT_TERMINAL_PROMPT: '0' }
const SKIP = new Set(['.git', '.lake', 'target', 'node_modules', 'build', '.github'])
const MAX_PROJECTS = 6, CLONE_MS = 3 * 60e3, BUILD_MS = (Number(process.env.CHECK_TIMEOUT_MIN) || 90) * 60e3   // big repos take a while on a laptop; CHECK_TIMEOUT_MIN changes it

/** Accepts github.com links only: https://github.com/owner/repo, with or without .git, a trailing slash or /tree/<branch>. */
export function parseGithub(input) {
  const m = String(input || '').trim().match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/tree\/([A-Za-z0-9._\/-]{1,200}))?\/?$/)
  if (!m || m[2] === '.' || m[2] === '..') return null
  return { owner: m[1], repo: m[2], branch: m[3] || null, url: `https://github.com/${m[1]}/${m[2]}.git` }
}

/** Runs a program with no shell; every output line goes to onLine. Resolves with the exit code (or 'timeout'/'missing'). */
function run(cmd, args, cwd, onLine, ms) {
  return new Promise(done => {
    let p; try { p = spawn(cmd, args, { cwd, env: ENV, stdio: ['ignore', 'pipe', 'pipe'] }) } catch { return done('missing') }
    const lines = []; let buf = { out: '', err: '' }
    // download bars redraw one line with \r: treat that as a line too, so progress shows up as it happens
    const feed = (k, d) => { buf[k] += d; const parts = buf[k].split(/\r\n|\n|\r/); buf[k] = parts.pop(); for (const l of parts) { if (!l.trim()) continue; lines.push(l); onLine?.(l) } }
    p.stdout.on('data', d => feed('out', d)); p.stderr.on('data', d => feed('err', d))
    const t = setTimeout(() => { p.kill('SIGKILL'); done({ code: 'timeout', lines }) }, ms)
    p.on('error', () => { clearTimeout(t); done({ code: 'missing', lines }) })
    p.on('close', code => { clearTimeout(t); for (const k of ['out', 'err']) if (buf[k]) { lines.push(buf[k]); onLine?.(buf[k]) } done({ code, lines }) })
  })
}

// Lean comes through elan, Rust through rustup: both install into the home folder, with no password.
const INSTALL = {
  lean: { name: 'Lean (elan)', bin: 'elan', url: 'https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh', args: ['-y', '--default-toolchain', 'none'] },
  rust: { name: 'Rust (rustup)', bin: 'cargo', url: 'https://sh.rustup.rs', args: ['-y', '--profile', 'minimal'] },
}
/** Which of the tools these projects need is missing on this computer. */
export async function missingTools(kinds) {
  const out = []
  for (const k of new Set(kinds)) { const r = await run(INSTALL[k].bin, ['--version'], HOME, null, 30e3); if (r.code !== 0) out.push(k) }
  return out
}
/** Installs Lean (elan) or Rust (rustup) with their official installers. Needs the internet. Resolves true when it worked. */
export async function installTool(kind, onEvent = () => {}) {
  if (kind === 'rust-update') {
    onEvent({ t: 'step', text: 'Updating Rust (rustup update stable, needs the internet)' })
    const u = await run('rustup', ['update', 'stable'], HOME, l => onEvent({ t: 'out', line: l }), 15 * 60e3)
    onEvent({ t: 'step', text: u.code === 0 ? 'Rust is up to date.' : 'Could not update Rust. Run rustup update in a terminal.' })
    return u.code === 0
  }
  const t = INSTALL[kind]; if (!t) return false
  onEvent({ t: 'step', text: `Installing ${t.name} into your home folder (needs the internet, about a minute)` })
  const r = await run('sh', ['-c', `curl -sSfL ${t.url} | sh -s -- ${t.args.join(' ')}`], HOME, l => onEvent({ t: 'out', line: l }), 10 * 60e3)
  const ok = r.code === 0 && !(await missingTools([kind])).length
  onEvent({ t: 'step', text: ok ? `${t.name} is installed.` : `Could not install ${t.name}. Install it by hand: ${kind === 'lean' ? 'https://lean-lang.org/install' : 'https://rustup.rs'}` })
  return ok
}

/** Finds Lean (lakefile.lean / lakefile.toml) and Rust (Cargo.toml) projects, at the top or up to 3 folders down. */
export function findProjects(dir) {
  const out = []
  const walk = (d, depth) => {
    if (out.length >= MAX_PROJECTS) return
    let names; try { names = readdirSync(d) } catch { return }
    if (names.includes('lakefile.lean') || names.includes('lakefile.toml')) out.push({ kind: 'lean', dir: d })
    else if (names.includes('Cargo.toml') && !isWorkspaceMember(d, dir)) out.push({ kind: 'rust', dir: d })
    if (depth >= 3) return
    for (const n of names) if (!SKIP.has(n) && !n.startsWith('.')) { const p = join(d, n); try { if (statSync(p).isDirectory()) walk(p, depth + 1) } catch {} }
  }
  walk(dir, 0)
  return out
}
// A crate inside a Cargo workspace is checked with the workspace, not on its own.
function isWorkspaceMember(d, top) {
  for (let p = join(d, '..'); p.startsWith(top) && p !== d; p = join(p, '..')) {
    const f = join(p, 'Cargo.toml'); if (existsSync(f) && /^\s*\[workspace\]/m.test(readFileSync(f, 'utf8'))) return true
    if (p === top) break
  }
  return false
}

function leanFiles(dir) {
  const out = []
  const walk = d => { for (const n of readdirSync(d)) { if (SKIP.has(n) || n.startsWith('.')) continue; const p = join(d, n); const s = statSync(p); if (s.isDirectory()) walk(p); else if (n.endsWith('.lean') && !/^lakefile/.test(n)) out.push(p) } }
  walk(dir); return out
}

/** Theorems and lemmas written in the project, and how many proofs still say `sorry`. */
export function leanStats(dir) {
  let theorems = 0, sorry = 0
  for (const f of leanFiles(dir)) {
    const src = readFileSync(f, 'utf8').replace(/\/-[\s\S]*?-\//g, '').replace(/--.*$/gm, '')
    theorems += (src.match(/^\s*(?:@\[[^\]]*\]\s*)?(?:private\s+|protected\s+)?(?:theorem|lemma)\s/gm) || []).length
    sorry += (src.match(/\bsorry\b/g) || []).length
  }
  return { theorems, sorry }
}

/** Errors from Lean (`file:line:col: error: …`) and from cargo (`error[E0308]: …` with ` --> file:line:col`). */
export function parseErrors(kind, lines) {
  const errs = []
  const clean = f => f.replace(/^(\.\/)+/, '')
  if (kind === 'lean') {
    // Lean 4.x prints `error: file.lean:1:2: msg`; older versions `file.lean:1:2: error: msg`. The message goes on
    // over the next lines until the next error, warning or build line.
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^error: (.+?\.lean):(\d+):(\d+): (.*)$/) || lines[i].match(/^(.+?\.lean):(\d+):(\d+): error: (.*)$/)
      if (!m) continue
      let msg = m[4]
      for (let j = i + 1; j < lines.length && j < i + 12 && !/^(error|warning|info|trace):|^[✖✔⚠]|^\S+\.lean:\d+:\d+:|^Some required/.test(lines[j]); j++) msg += '\n' + lines[j]
      errs.push({ file: clean(m[1]), line: +m[2], msg: msg.trim() })
    }
  } else {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^error(\[E\d+\])?: (.*)$/)
      if (!m || /^could not compile|^aborting due/.test(m[2])) continue
      const at = lines.slice(i + 1, i + 4).map(l => l.match(/-->\s+(.+?):(\d+):\d+/)).find(Boolean)
      errs.push({ file: at ? clean(at[1]) : '', line: at ? +at[2] : 0, msg: (m[1] ? m[1] + ' ' : '') + m[2] })
    }
  }
  // cargo check --all-targets reports the same error once per target (bin, test): keep one
  const seen = new Set()
  return errs.filter(e => { const k = `${e.file}:${e.line}:${e.msg}`; if (seen.has(k)) return false; seen.add(k); return true })
}
/** Lake marks a failed job with `✖ [n/m] Building Module`; the lines after it (until the next job) say why. */
export function failedJobs(lines) {
  const out = []
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*✖\s*\[\d+\/\d+\]\s*(.+?)(?:\s*\([\d.]+m?s\))?$/)
    if (!m) continue
    const why = []
    for (let j = i + 1; j < lines.length && why.length < 12 && !/^\s*[✔✖⚠]\s*\[|^Some required builds/.test(lines[j]); j++) if (!/^trace:/.test(lines[j].trim())) why.push(lines[j])
    out.push({ file: m[1].trim(), line: 0, msg: why.join('\n').trim() || 'failed (no message)' })
  }
  return out
}
export const sorryWarnings = lines => lines.filter(l => /declaration uses 'sorry'/.test(l)).length

/**
 * Clones a GitHub repo and checks it. onEvent gets { t: 'step' | 'out' | 'project', … } as it goes.
 * Resolves with { ok, repo, projects: [{ kind, path, ok, errors, theorems, sorry, reason }] }.
 */
export async function checkRepo(link, onEvent = () => {}, { skipMissing = false } = {}) {
  const gh = parseGithub(link)
  if (!gh) return { ok: false, reason: 'Give a GitHub link, like https://github.com/owner/repo' }
  const base = join(tmpdir(), 'brainblox-check'); mkdirSync(base, { recursive: true })
  const dir = join(base, `${gh.owner}-${gh.repo}-${Date.now()}`)
  try {
    onEvent({ t: 'step', text: `Downloading everything this check needs for ${gh.owner}/${gh.repo}. Keep the internet on until it says you can turn it off.` })
    onEvent({ t: 'out', line: `cloning ${gh.owner}/${gh.repo}` })
    const args = ['clone', '--depth', '1', '--quiet', ...(gh.branch ? ['--branch', gh.branch] : []), gh.url, dir]
    const c = await run('git', args, base, l => onEvent({ t: 'out', line: l }), CLONE_MS)
    if (c.code === 'missing') return { ok: false, reason: 'git is not installed. On a Mac: xcode-select --install' }
    if (c.code !== 0) return { ok: false, reason: c.lines.some(l => /resolve host|unable to access|Could not resolve|timed out/i.test(l)) ? 'Could not reach GitHub. Turn the internet on for the clone, then run check again.' : 'Could not clone it. Is the repo public and the link right?' }
    const found = findProjects(dir)
    if (!found.length) return { ok: false, reason: 'No Lean (lakefile) or Rust (Cargo.toml) project in this repo.' }
    const missing = await missingTools(found.map(p => p.kind))
    if (missing.length && !skipMissing) return { ok: false, missing, repo: `${gh.owner}/${gh.repo}`, reason: `This repo needs ${missing.map(k => INSTALL[k].name).join(' and ')}, which ${missing.length > 1 ? 'are' : 'is'} not on this computer yet.` }
    // Everything that needs the internet happens here, before any checking: the Lean version a project asks for,
    // Mathlib's cache, and Rust crates. Only then does it say the internet can go off.
    const out = l => onEvent({ t: 'out', line: l })
    for (const p of found) {
      if (missing.includes(p.kind)) continue
      if (p.kind === 'lean') {
        const v = existsSync(join(p.dir, 'lean-toolchain')) ? readFileSync(join(p.dir, 'lean-toolchain'), 'utf8').trim() : ''
        out(`getting ${v || 'Lean'} for ${relative(dir, p.dir) || gh.repo} (only the first time)`)
        await run('lake', ['--version'], p.dir, out, BUILD_MS)
        const manifest = existsSync(join(p.dir, 'lake-manifest.json')) ? readFileSync(join(p.dir, 'lake-manifest.json'), 'utf8') : ''
        if (/"packages":\s*\[\s*\{/.test(manifest)) { out('getting the Lean packages it depends on'); await run('lake', ['resolve-deps'], p.dir, out, BUILD_MS) }
        if (/"name":\s*"mathlib"/.test(manifest)) { out('getting Mathlib and its build cache (about 5 GB the first time)'); await run('lake', ['exe', 'cache', 'get'], p.dir, out, BUILD_MS) }
      } else if (!isSolanaProgram(p.dir)) {
        out(`getting the Rust crates for ${relative(dir, p.dir) || gh.repo}`)
        await run('cargo', ['fetch'], p.dir, out, BUILD_MS)
      }
    }
    onEvent({ t: 'step', text: 'All downloaded. You can turn the internet off now: the check runs offline from here.' })
    const projects = []
    for (const p of found) {
      const path = relative(dir, p.dir) || gh.repo
      onEvent({ t: 'project', kind: p.kind, path })
      if (missing.includes(p.kind)) { projects.push({ kind: p.kind, path, ok: false, skipped: true, errors: [], reason: `skipped, ${INSTALL[p.kind].name} is not installed`, ...(p.kind === 'lean' ? leanStats(p.dir) : {}) }); continue }
      projects.push(p.kind === 'lean' ? await checkLean(p.dir, path, onEvent) : await checkRust(p.dir, path, onEvent))
    }
    const fixes = [...new Set(projects.map(p => p.fix).filter(Boolean))]
    return { ok: projects.some(p => !p.skipped) && projects.every(p => p.ok || p.skipped), repo: `${gh.owner}/${gh.repo}`, projects, ...(fixes.length ? { fixes } : {}) }
  } finally { try { rmSync(dir, { recursive: true, force: true }) } catch {} }
}

async function checkLean(dir, path, onEvent) {
  const stats = leanStats(dir), out = l => onEvent({ t: 'out', line: l })
  onEvent({ t: 'step', text: `lake build in ${path}` })
  const r = await run('lake', ['build'], dir, out, BUILD_MS)
  if (r.code === 'missing') return { kind: 'lean', path, ok: false, reason: 'Lean is not installed. Install elan: https://lean-lang.org/install', errors: [], ...stats }
  if (r.code === 'timeout') return { kind: 'lean', path, ok: false, reason: `The build took longer than ${BUILD_MS / 60e3} minutes and was stopped.`, errors: [], ...stats }
  const errors = parseErrors('lean', r.lines)
  stats.sorry = sorryWarnings(r.lines) || stats.sorry
  const ok = r.code === 0 && !errors.length
  if (!ok && !errors.length) errors.push(...failedJobs(r.lines))
  if (!ok && !errors.length && r.lines.some(l => /error during download/.test(l))) return { kind: 'lean', path, ok: false, errors, ...stats, reason: 'Could not download the Lean version this repo asks for. That needs the internet the first time.' }
  return { kind: 'lean', path, ok, errors, ...stats, reason: ok ? null : errors.length ? null : (r.lines.filter(l => /error/i.test(l)).slice(-3).join('\n') || `lake build stopped (code ${r.code})`) }
}

/** A Solana on-chain program (no_std, built with cargo build-sbf), not a crate cargo check can build for this computer. */
export function isSolanaProgram(dir) {
  const toml = existsSync(join(dir, 'Cargo.toml')) ? readFileSync(join(dir, 'Cargo.toml'), 'utf8') : ''
  const lib = existsSync(join(dir, 'src', 'lib.rs')) ? readFileSync(join(dir, 'src', 'lib.rs'), 'utf8') : ''
  return /solana-program|pinocchio|solana_program|\[package\.metadata\.solana\]|anchor-lang/.test(toml) || (/#!\[no_std\]/.test(lib) && /cdylib/.test(toml))
}
/** cargo says a dependency needs a newer Rust. */
export const rustTooOld = lines => lines.some(l => /rustc [\d.]+ is not supported by the following packages|requires rustc [\d.]+ or newer|package `[^`]+` cannot be built because it requires rustc/.test(l))

async function checkRust(dir, path, onEvent) {
  if (isSolanaProgram(dir)) {
    if ((await run('cargo', ['build-sbf', '--version'], dir, null, 30e3)).code !== 0) return { kind: 'rust', path, ok: false, skipped: true, errors: [], reason: 'skipped, a Solana program: it builds with cargo build-sbf (Solana CLI), which is not on this computer' }
    onEvent({ t: 'step', text: `cargo build-sbf in ${path} (Solana program)` })
    const b = await run('cargo', ['build-sbf'], dir, l => onEvent({ t: 'out', line: l }), BUILD_MS)
    const errors = parseErrors('rust', b.lines)
    return { kind: 'rust', path, ok: b.code === 0, errors, reason: b.code === 0 || errors.length ? null : (b.lines.slice(-3).join('\n') || `cargo build-sbf stopped (code ${b.code})`) }
  }
  onEvent({ t: 'step', text: `cargo check in ${path}` })
  const r = await run('cargo', ['check', '--all-targets', '--color', 'never', '--offline'], dir, l => onEvent({ t: 'out', line: l }), BUILD_MS)
  if (r.code === 'missing') return { kind: 'rust', path, ok: false, reason: 'Rust is not installed. Install it: https://rustup.rs', errors: [] }
  if (r.code === 'timeout') return { kind: 'rust', path, ok: false, reason: `The check took longer than ${BUILD_MS / 60e3} minutes and was stopped.`, errors: [] }
  if (r.code !== 0 && rustTooOld(r.lines)) return { kind: 'rust', path, ok: false, errors: [], fix: 'rust-update', reason: 'needs a newer Rust than this computer has (update: rustup update)' }
  const errors = parseErrors('rust', r.lines), ok = r.code === 0
  return { kind: 'rust', path, ok, errors, reason: ok || errors.length ? null : (r.lines.slice(-3).join('\n') || `cargo check stopped (code ${r.code})`) }
}

/** One line per project, for the terminal. */
export function summary(res) {
  if (!res.projects) return `✗ ${res.reason}`
  return res.projects.map(p => {
    const what = p.kind === 'lean' ? `${p.theorems} theorem${p.theorems === 1 ? '' : 's'}${p.sorry ? `, ${p.sorry} sorry` : ''}` : 'Rust'
    if (p.skipped) return `– ${p.path}: ${p.reason}`
    if (p.ok) return p.kind === 'lean' && p.sorry ? `⚠ ${p.path}: builds, but ${p.sorry} proof${p.sorry === 1 ? ' is' : 's are'} left as sorry (${what})` : `✓ ${p.path}: ${p.kind === 'lean' ? 'every proof checked by Lean' : 'compiles'} (${what})`
    return `✗ ${p.path}: ${p.errors.length ? `${p.errors.length} error${p.errors.length === 1 ? '' : 's'}` : p.reason} (${what})`
  }).join('\n')
}

/** The question for the local AI: explain the first errors in plain words. Null when there is nothing to explain. */
export function explainPrompt(res) {
  const errs = (res.projects || []).flatMap(p => p.errors.map(e => ({ ...e, kind: p.kind }))).slice(0, 3)
  if (!errs.length) return null
  const lang = errs[0].kind === 'lean' ? 'Lean 4' : 'Rust'
  return `These are ${lang} compiler errors. For each one, say in one or two plain sentences what is wrong and how to fix it.\n\n` +
    errs.map(e => `${e.file}:${e.line}\n${e.msg.slice(0, 600)}`).join('\n\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const link = process.argv.slice(2).find(a => !a.startsWith('--')), install = process.argv.includes('--install')
  if (!link) { console.log('Usage: node check.mjs https://github.com/owner/repo [--install]'); process.exit(1) }
  const show = e => {
    if (e.t === 'step') console.log(`> ${e.text}`)
    else if (e.t === 'project') console.log(`\n# ${e.kind === 'lean' ? 'Lean' : 'Rust'} project: ${e.path}`)
    else if (e.t === 'out' && process.env.VERBOSE) console.log(`  ${e.line}`)
  }
  let res = await checkRepo(link, show)
  if (res.missing) {
    if (!install) { console.log(`\n${res.reason}\nRun again with --install to install it, or install it yourself.`); process.exit(1) }
    for (const k of res.missing) await installTool(k, show)
    res = await checkRepo(link, show, { skipMissing: true })
  }
  if (res.fixes?.length) {
    if (!install) console.log(`\nSome projects need a newer Rust. Run again with --install to update it (rustup update).`)
    else { for (const f of res.fixes) await installTool(f, show); res = await checkRepo(link, show, { skipMissing: true }) }
  }
  console.log('\n' + summary(res))
  for (const p of res.projects || []) for (const e of p.errors.slice(0, 5)) console.log(`\n  ${e.line ? `${p.path}/${e.file}:${e.line}` : `${p.path}: ${e.file}`}\n  ${e.msg.split('\n').join('\n  ')}`)
  process.exit(res.ok ? 0 : 1)
}
