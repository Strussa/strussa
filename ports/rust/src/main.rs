//! Prototype Rust port. Fixed-width integers only, as an on-chain program would use. Reads vectors/bridge.json.
use serde_json::Value; use sha2::{Digest, Sha256};
const S: i128 = 1_000_000; const T: u128 = 100_000; const K: u128 = 40_000_000;
fn isqrt(n: u128) -> u128 { if n < 2 { return n } let (mut x, mut y) = (n, (n + 1) / 2); while y < x { x = y; y = (x + n / x) / 2 } x }
type P = (i32, i32);
struct Ch { sup: Vec<P>, loads: Vec<[i32; 4]>, req: Vec<[i32; 4]> }
fn check(ch: &Ch, p: &[P], l: &[(usize, usize)], q: &[Option<i64>], start: (usize, usize), steps: &[[usize; 3]]) -> (&'static str, u64) {
    let n = p.len(); let no = |c| (c, 0u64);
    if n < 2 || n > 32 || l.is_empty() || l.len() > 60 { return no("SIZE") }
    if p.iter().any(|a| a.0.abs() > 1000 || a.1.abs() > 1000) { return no("RANGE") }
    if p.windows(2).any(|w| w[0] >= w[1]) || l.iter().any(|&(a, b)| a >= b || b >= n) || l.windows(2).any(|w| w[0] >= w[1]) { return no("NOT_CANONICAL") }
    let at = |x, y| p.iter().position(|&a| a == (x, y)); let mut adj = [0u32; 32];
    for &(a, b) in l { adj[a] |= 1 << b; adj[b] |= 1 << a }
    let mut fixed = 0u32;
    for s in &ch.sup { match at(s.0, s.1) { Some(i) => fixed |= 1 << i, None => return no("MISSING_POINT") } }
    if ch.loads.iter().any(|f| at(f[0], f[1]).is_none()) { return no("MISSING_POINT") }
    for r in &ch.req { match (at(r[0], r[1]), at(r[2], r[3])) { (Some(a), Some(b)) if adj[a] >> b & 1 == 1 => {}, _ => return no("MISSING_LINK") } }
    if q.len() != l.len() || q.iter().any(|v| v.map_or(true, |v| v.abs() > 100_000_000_000)) { return no("FORCES") }
    let mut r = [[0i128; 2]; 32]; let (mut total, mut score) = (0u128, 0u64);
    for f in &ch.loads { let i = at(f[0], f[1]).unwrap(); r[i][0] += f[2] as i128 * S; r[i][1] += f[3] as i128 * S; total += (f[2].unsigned_abs() + f[3].unsigned_abs()) as u128 }
    for (k, &(a, b)) in l.iter().enumerate() {
        let (v, dx, dy) = (q[k].unwrap() as i128, (p[b].0 - p[a].0) as i128, (p[b].1 - p[a].1) as i128); let l2 = (dx * dx + dy * dy) as u128;
        r[a][0] += v * dx; r[a][1] += v * dy; r[b][0] -= v * dx; r[b][1] -= v * dy;
        let n2 = ((v * v) as u128).checked_mul(l2).expect("overflow");
        if n2 > (T * S as u128).pow(2) { return no("STRENGTH") }
        if v < 0 && n2.checked_mul(l2 * l2).expect("overflow") > (K * S as u128).pow(2) { return no("BUCKLING") }
        score += isqrt(l2 * 10_000) as u64;
    }
    for i in 0..n { if fixed >> i & 1 == 0 && r[i][0].unsigned_abs().max(r[i][1].unsigned_abs()) * 1_000_000 > 100 * total * S as u128 { return no("BALANCE") } }
    if (steps.is_empty() && n > 2) || start.0 >= start.1 || start.1 >= n || adj[start.0] >> start.1 & 1 == 0 { return no("RIGIDITY") }
    let mut seen = 1u64 << start.0 | 1 << start.1;
    for &[c, a, b] in steps {
        if c >= n || a >= n || b >= n || seen >> c & 1 == 1 || seen >> a & 1 == 0 || seen >> b & 1 == 0 || adj[c] >> a & 1 == 0 || adj[c] >> b & 1 == 0 { return no("RIGIDITY") }
        if (p[a].0 - p[c].0) * (p[b].1 - p[c].1) == (p[a].1 - p[c].1) * (p[b].0 - p[c].0) { return no("RIGIDITY") }
        seen |= 1 << c;
    }
    if seen == (1u64 << n) - 1 { ("OK", score) } else { no("RIGIDITY") }
}
fn id(p: &[P], l: &[(usize, usize)]) -> String {
    let mut h = Sha256::new(); h.update(b"strussa:design:v1"); h.update([1, p.len() as u8, l.len() as u8]);
    for a in p { h.update((a.0 as i16).to_le_bytes()); h.update((a.1 as i16).to_le_bytes()) }
    for a in l { h.update([a.0 as u8, a.1 as u8]) }
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}
fn ints(v: &Value) -> Vec<i64> { v.as_array().unwrap().iter().map(|x| x.as_i64().unwrap()).collect() }
fn rows(v: &Value) -> Vec<Vec<i64>> { v.as_array().unwrap().iter().map(ints).collect() }
fn four(v: &Value) -> Vec<[i32; 4]> { rows(v).iter().map(|a| [a[0] as i32, a[1] as i32, a[2] as i32, a[3] as i32]).collect() }
fn main() {
    let v: Value = serde_json::from_str(&std::fs::read_to_string("../../vectors/bridge.json").unwrap()).unwrap(); let mut ok = 0;
    for t in v.as_array().unwrap() {
        let c = &t["challenge"]; let ch = Ch { sup: rows(&c["supports"]).iter().map(|a| (a[0] as i32, a[1] as i32)).collect(), loads: four(&c["loads"]), req: four(&c["required_links"]) };
        let p: Vec<P> = rows(&t["points"]).iter().map(|a| (a[0] as i32, a[1] as i32)).collect();
        let l: Vec<_> = rows(&t["links"]).iter().map(|a| (a[0] as usize, a[1] as usize)).collect();
        let q: Vec<Option<i64>> = t["forces"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().parse().ok()).collect();
        let s = ints(&t["order"]["start"]); let st: Vec<_> = rows(&t["order"]["steps"]).iter().map(|a| [a[0] as usize, a[1] as usize, a[2] as usize]).collect();
        let (code, score) = check(&ch, &p, &l, &q, (s[0] as usize, s[1] as usize), &st); let e = &t["expect"];
        assert_eq!((code, score), (e["code"].as_str().unwrap(), e["score_mm"].as_u64().unwrap()), "{}", t["name"]);
        if code == "OK" { assert_eq!(id(&p, &l), e["design_id"].as_str().unwrap()) } ok += 1;
    }
    println!("rust: {ok} vectors match");
}
