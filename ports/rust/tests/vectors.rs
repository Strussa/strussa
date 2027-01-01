use serde_json::Value;
use sha2::{Digest, Sha256};
use strussa_bridge_check::*;

fn ints(v: &Value) -> Vec<i64> { v.as_array().unwrap().iter().map(|x| x.as_i64().unwrap()).collect() }
fn rows(v: &Value) -> Vec<Vec<i64>> { v.as_array().unwrap().iter().map(ints).collect() }
fn bytes<const N: usize>(v: &[i64]) -> [u8; N] { core::array::from_fn(|i| v[i].try_into().unwrap()) }
fn point(v: &[i64]) -> Point { [v[0].try_into().unwrap(), v[1].try_into().unwrap()] }

#[test]
fn matches_the_reference() {
    let all: Value = serde_json::from_str(include_str!("../../../vectors/bridge.json")).unwrap();
    let all = all.as_array().unwrap();
    assert_eq!(all.len(), 1000);
    for t in all {
        let c = &t["challenge"];
        let supports: Vec<_> = rows(&c["supports"]).iter().map(|v| point(v)).collect();
        let loads: Vec<_> = rows(&c["loads"]).iter().map(|v| (point(v), [v[2] as i32, v[3] as i32])).collect();
        let required: Vec<_> = rows(&c["required_links"]).iter().map(|v| [point(v), point(&v[2..])]).collect();
        let ch = Challenge { supports: &supports, loads: &loads, required: &required };
        let p: Vec<_> = rows(&t["points"]).iter().map(|v| point(v)).collect();
        let l: Vec<Link> = rows(&t["links"]).iter().map(|v| bytes(v)).collect();
        // A force too big for 64 bits is over the limit whatever its value.
        let q: Vec<i64> = t["forces"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().parse().unwrap_or(i64::MAX)).collect();
        let steps: Vec<[u8; 3]> = rows(&t["order"]["steps"]).iter().map(|v| bytes(v)).collect();
        let (code, score) = check(&ch, &p, &l, &q, bytes(&ints(&t["order"]["start"])), &steps);
        let e = &t["expect"];
        assert_eq!((code.name(), score), (e["code"].as_str().unwrap(), e["score_mm"].as_u64().unwrap()), "{}", t["name"]);
        if code == Code::Ok {
            let (b, n) = design_bytes(&p, &l);
            let id: String = Sha256::digest(&b[..n]).iter().map(|b| format!("{b:02x}")).collect();
            assert_eq!(id, e["design_id"].as_str().unwrap(), "{}", t["name"]);
        }
    }
}

#[test]
fn extreme_inputs_do_not_overflow() {
    let p = [[-1000, -1000], [1000, 1000]];
    let ch = Challenge { supports: &[], loads: &[(p[0], [i32::MIN, i32::MIN])], required: &[] };
    for (q, code) in [(i64::MIN, Code::Forces), (i64::MAX, Code::Forces), (-100_000_000_000, Code::Strength), (35_355_339, Code::Balance), (-35_355_339, Code::Buckling)] {
        assert_eq!(check(&ch, &p, &[[0, 1]], &[q], [0, 1], &[]).0, code, "{q}");
    }
}
