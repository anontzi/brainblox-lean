//! bbx-check: the same rules as the Lean proofs in ../Brainblox, as a small offline tool.
//! Needs no network. Run `bbx-check help`.

use std::env;
use std::process::exit;

const HEAD: &str = "brainblox bind | wallet ";
const TAIL: &str = " | ML-DSA-44";

/// The memo the game writes (`bindText` in rewards.js, `bindText` in Bind.lean).
pub fn bind_text(wallet: &str) -> String {
    format!("{HEAD}{wallet}{TAIL}")
}

/// Reads the wallet back (`parseBind`): the first word after the fixed start.
pub fn parse_bind(memo: &str) -> Option<&str> {
    let rest = memo.strip_prefix(HEAD)?;
    let w = rest.split(' ').next().unwrap_or("");
    if w.is_empty() { None } else { Some(w) }
}

/// A Solana address is base58 for exactly 32 bytes.
pub fn is_solana_address(w: &str) -> bool {
    matches!(bs58::decode(w).into_vec(), Ok(b) if b.len() == 32)
}

/// Lamports for each score, rounded down (`payouts` in Split.lean).
pub fn payouts(pool: u128, scores: &[u128]) -> Vec<u128> {
    let total: u128 = scores.iter().sum();
    scores.iter().map(|s| if total == 0 { 0 } else { pool * s / total }).collect()
}

/// Simulates the hourly snapshot rule: run i takes it with chance 1/(k - i).
/// Returns how often each run took it. A small xorshift keeps it dependency-free.
pub fn snapshot_sim(k: usize, trials: u64, mut seed: u64) -> Vec<u64> {
    let mut hits = vec![0u64; k];
    for _ in 0..trials {
        for i in 0..k {
            seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17;
            let r = (seed >> 11) as f64 / (1u64 << 53) as f64;
            if r * ((k - i) as f64) < 1.0 { hits[i] += 1; break; }
        }
    }
    hits
}

fn help() {
    println!("bbx-check: offline checks for Brainblox

  bbx-check memo \"<memo text>\"          read a bind memo and check the wallet address
  bbx-check bind <wallet>               print the memo the game writes for a wallet
  bbx-check split <pool_lamports> <score>...   payouts per score, rounded down
  bbx-check snapshot [runs] [trials]    simulate the hourly snapshot chance (default 4, 100000)");
}

fn main() {
    let a: Vec<String> = env::args().skip(1).collect();
    match a.first().map(String::as_str) {
        Some("memo") if a.len() == 2 => match parse_bind(&a[1]) {
            Some(w) if is_solana_address(w) => println!("ok: binds wallet {w}"),
            Some(w) => { println!("bad: {w} is not a 32-byte base58 address"); exit(1) }
            None => { println!("bad: not a Brainblox bind memo"); exit(1) }
        },
        Some("bind") if a.len() == 2 => {
            if !is_solana_address(&a[1]) { println!("bad: not a Solana address"); exit(1) }
            println!("{}", bind_text(&a[1]))
        }
        Some("split") if a.len() >= 3 => {
            let nums: Result<Vec<u128>, _> = a[1..].iter().map(|x| x.parse::<u128>()).collect();
            let Ok(nums) = nums else { println!("bad: numbers only"); exit(1) };
            let (pool, scores) = (nums[0], &nums[1..]);
            let out = payouts(pool, scores);
            for (s, p) in scores.iter().zip(&out) { println!("score {s}: {p} lamports") }
            let paid: u128 = out.iter().sum();
            println!("paid {paid} of {pool}, left in pool {}", pool - paid);
        }
        Some("snapshot") => {
            let k = a.get(1).and_then(|x| x.parse().ok()).unwrap_or(4usize);
            let n = a.get(2).and_then(|x| x.parse().ok()).unwrap_or(100_000u64);
            if k == 0 { println!("bad: runs must be at least 1"); exit(1) }
            for (i, h) in snapshot_sim(k, n, 0x9E3779B97F4A7C15).iter().enumerate() {
                println!("run {}: {:.2}%  (proof says {:.2}%)", i + 1, *h as f64 * 100.0 / n as f64, 100.0 / k as f64)
            }
        }
        _ => help(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const W: &str = "AvXkkxsFTniRzcDkRGi7jbmyqncrwbFuY3LdDSCb6n6n";

    #[test] fn memo_round_trip() { assert_eq!(parse_bind(&bind_text(W)), Some(W)); assert!(is_solana_address(W)) }
    #[test] fn real_memo() { assert_eq!(parse_bind("brainblox bind | wallet AvXkkxsFTniRzcDkRGi7jbmyqncrwbFuY3LdDSCb6n6n | ML-DSA-44"), Some(W)) }
    #[test] fn not_a_memo() { assert_eq!(parse_bind("brainblox xp | total 5"), None) }
    #[test] fn split_fits_pool() {
        for pool in [0u128, 1, 7, 1_000_000_000] {
            let p = payouts(pool, &[3, 3, 4, 0, 11]); assert!(p.iter().sum::<u128>() <= pool)
        }
        assert_eq!(payouts(5, &[0, 0]), vec![0, 0]);
    }
    #[test] fn snapshot_even() {
        let h = snapshot_sim(4, 200_000, 42);
        assert_eq!(h.iter().sum::<u64>(), 200_000);
        for x in h { assert!((x as f64 / 200_000.0 - 0.25).abs() < 0.01) }
    }
}
