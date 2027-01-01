//! Prototype Rust port of reference/bridge_check.py. Fixed-width integers, no allocation, no dependencies,
//! so the vector test and the on-chain measurement run the same code.
#![no_std]

pub const MAX_POINTS: usize = 32;
pub const MAX_LINKS: usize = 60;
const MAX_FORCE: u64 = 100_000_000_000;
const S: i128 = 1_000_000;
const STRENGTH: u128 = (100_000 * 1_000_000u128).pow(2);
const BUCKLING: u128 = (40_000_000 * 1_000_000u128).pow(2);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Code { Ok, Size, Range, NotCanonical, MissingPoint, MissingLink, Forces, Strength, Buckling, Balance, Rigidity }
impl Code {
    pub fn name(self) -> &'static str {
        ["OK", "SIZE", "RANGE", "NOT_CANONICAL", "MISSING_POINT", "MISSING_LINK", "FORCES", "STRENGTH", "BUCKLING", "BALANCE", "RIGIDITY"][self as usize]
    }
}

pub type Point = [i16; 2];
pub type Link = [u8; 2];
pub struct Challenge<'a> {
    pub supports: &'a [Point],
    /// Place, then force in newtons.
    pub loads: &'a [(Point, [i32; 2])],
    pub required: &'a [[Point; 2]],
}

fn isqrt(n: u64) -> u64 {
    if n < 2 { return n }
    let (mut x, mut y) = (n, (n + 1) / 2);
    while y < x { x = y; y = (x + n / x) / 2 }
    x
}

/// Returns the verdict and, for `Ok`, the score in millimetres (0 otherwise).
pub fn check(ch: &Challenge, p: &[Point], l: &[Link], q: &[i64], start: Link, steps: &[[u8; 3]]) -> (Code, u64) {
    match verdict(ch, p, l, q, start, steps) { Ok(score) => (Code::Ok, score), Err(code) => (code, 0) }
}

fn verdict(ch: &Challenge, p: &[Point], l: &[Link], q: &[i64], start: Link, steps: &[[u8; 3]]) -> Result<u64, Code> {
    let n = p.len();
    if !(2..=MAX_POINTS).contains(&n) || l.is_empty() || l.len() > MAX_LINKS { return Err(Code::Size) }
    if p.iter().flatten().any(|v| !(-1000..=1000).contains(v)) { return Err(Code::Range) }
    if p.windows(2).any(|w| w[0] >= w[1]) || l.iter().any(|&[a, b]| a >= b || b as usize >= n) || l.windows(2).any(|w| w[0] >= w[1]) { return Err(Code::NotCanonical) }
    let at = |x: &Point| p.iter().position(|a| a == x);
    let mut adj = [0u32; MAX_POINTS];
    for &[a, b] in l { adj[a as usize] |= 1 << b; adj[b as usize] |= 1 << a }
    let linked = |a: usize, b: usize| adj[a] >> b & 1 == 1;
    let mut fixed = 0u32;
    for s in ch.supports { fixed |= 1 << at(s).ok_or(Code::MissingPoint)? }
    if ch.loads.iter().any(|(x, _)| at(x).is_none()) { return Err(Code::MissingPoint) }
    for [x, y] in ch.required { match (at(x), at(y)) { (Some(a), Some(b)) if linked(a, b) => {} _ => return Err(Code::MissingLink) } }
    if q.len() != l.len() || q.iter().any(|v| v.unsigned_abs() > MAX_FORCE) { return Err(Code::Forces) }

    let mut r = [[0i128; 2]; MAX_POINTS];
    let (mut total, mut score) = (0u128, 0u64);
    for (x, f) in ch.loads {
        let i = at(x).ok_or(Code::MissingPoint)?;
        for d in 0..2 { r[i][d] += f[d] as i128 * S; total += f[d].unsigned_abs() as u128 }
    }
    for (&[a, b], &v) in l.iter().zip(q) {
        let (a, b) = (a as usize, b as usize);
        let (dx, dy) = ((p[b][0] - p[a][0]) as i64, (p[b][1] - p[a][1]) as i64);
        let l2 = (dx * dx + dy * dy) as u64;
        // At most 1e11 * 2000, so these fit in 64 bits.
        let (fx, fy) = ((v * dx) as i128, (v * dy) as i128);
        r[a][0] += fx; r[a][1] += fy; r[b][0] -= fx; r[b][1] -= fy;
        // At most 1e22 * 8e6. Strength first keeps the buckling product under 1e22 * 6.4e13, inside 128 bits.
        let size = v.unsigned_abs() as u128;
        let n2 = size * size * l2 as u128;
        if n2 > STRENGTH { return Err(Code::Strength) }
        if v < 0 && n2 * (l2 * l2) as u128 > BUCKLING { return Err(Code::Buckling) }
        score += isqrt(l2 * 10_000);
    }
    for i in 0..n {
        if fixed >> i & 1 == 0 && r[i][0].unsigned_abs().max(r[i][1].unsigned_abs()) * 1_000_000 > 100 * total * S as u128 { return Err(Code::Balance) }
    }

    let [s, t] = start.map(usize::from);
    if (steps.is_empty() && n > 2) || s >= t || t >= n || !linked(s, t) { return Err(Code::Rigidity) }
    let mut seen = 1u64 << s | 1 << t;
    for step in steps {
        let [c, a, b] = step.map(usize::from);
        if c >= n || a >= n || b >= n || seen >> c & 1 == 1 || seen >> a & 1 == 0 || seen >> b & 1 == 0 || !linked(c, a) || !linked(c, b) { return Err(Code::Rigidity) }
        let d = |i: usize, k: usize| (p[i][k] - p[c][k]) as i32;
        if d(a, 0) * d(b, 1) == d(a, 1) * d(b, 0) { return Err(Code::Rigidity) }
        seen |= 1 << c;
    }
    if seen == (1u64 << n) - 1 { Ok(score) } else { Err(Code::Rigidity) }
}

/// Most bytes a design can take.
pub const DESIGN_BYTES: usize = 20 + MAX_POINTS * 4 + MAX_LINKS * 2;
/// The bytes whose SHA-256 is the design ID, and how many are used. Call it only on designs that `check` accepted.
pub fn design_bytes(p: &[Point], l: &[Link]) -> ([u8; DESIGN_BYTES], usize) {
    let mut out = [0u8; DESIGN_BYTES];
    out[..17].copy_from_slice(b"strussa:design:v1");
    out[17..20].copy_from_slice(&[1, p.len() as u8, l.len() as u8]);
    let mut o = 20;
    for v in p.iter().flatten() { out[o..o + 2].copy_from_slice(&v.to_le_bytes()); o += 2 }
    for v in l.iter().flatten() { out[o] = *v; o += 1 }
    (out, o)
}
