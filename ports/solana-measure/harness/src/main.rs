//! Runs the compiled program in a local Solana virtual machine, checks it against every vector, and prints its cost.
use mollusk_svm::{program::keyed_account_for_system_program, Mollusk};
use serde_json::Value;
use solana_account::Account;
use solana_instruction::{AccountMeta, Instruction};
use solana_message::Message;
use solana_pubkey::Pubkey;

const CODES: [&str; 11] = ["OK", "SIZE", "RANGE", "NOT_CANONICAL", "MISSING_POINT", "MISSING_LINK", "FORCES", "STRENGTH", "BUCKLING", "BALANCE", "RIGIDITY"];
const LIMIT: u64 = 1_400_000;

fn ints(v: &Value) -> Vec<i64> { v.as_array().unwrap().iter().flat_map(|x| if x.is_array() { ints(x) } else { vec![x.as_i64().unwrap()] }).collect() }
fn count(v: &Value) -> u8 { v.as_array().unwrap().len() as u8 }

fn challenge(c: &Value) -> Vec<u8> {
    let mut out = vec![count(&c["supports"]), count(&c["loads"]), count(&c["required_links"])];
    for v in ints(&c["supports"]) { out.extend((v as i16).to_le_bytes()) }
    for load in c["loads"].as_array().unwrap() {
        let v = ints(load);
        for x in &v[..2] { out.extend((*x as i16).to_le_bytes()) }
        for x in &v[2..] { out.extend((*x as i32).to_le_bytes()) }
    }
    for v in ints(&c["required_links"]) { out.extend((v as i16).to_le_bytes()) }
    out
}

/// None if this instruction layout cannot express the case at all.
fn encode(t: &Value, mode: u8) -> Option<Vec<u8>> {
    let forces = t["forces"].as_array().unwrap();
    if forces.len() != count(&t["links"]) as usize { return None }
    let mut out = vec![mode, count(&t["points"]), count(&t["links"])];
    for v in ints(&t["points"]) { out.extend(i16::try_from(v).ok()?.to_le_bytes()) }
    for v in ints(&t["links"]) { out.push(v.try_into().ok()?) }
    for q in forces {
        let q: i64 = q.as_str()?.parse().ok()?;
        if q.unsigned_abs() >= 1 << 39 { return None }
        out.extend(&q.to_le_bytes()[..5]);
    }
    for v in ints(&t["order"]["start"]).into_iter().chain(ints(&t["order"]["steps"])) { out.push(v.try_into().ok()?) }
    Some(out)
}

/// Size of a signed transaction in the format with the 1,232-byte limit: one signer, a compute limit instruction and ours.
fn transaction_bytes(accounts: usize, data: usize) -> usize {
    let (payer, program) = (Pubkey::new_unique(), Pubkey::new_unique());
    let compute_budget: Pubkey = "ComputeBudget111111111111111111111111111111".parse().unwrap();
    let metas = (0..accounts).map(|_| AccountMeta::new(Pubkey::new_unique(), false)).collect();
    let ixs = [Instruction::new_with_bytes(compute_budget, &[2, 0, 0, 0, 0], vec![]), Instruction::new_with_bytes(program, &vec![0; data], metas)];
    1 + 64 + Message::new(&ixs, Some(&payer)).serialize().len()
}

fn main() {
    let program = Pubkey::new_unique();
    let mut vm = Mollusk::new(&program, "strussa_measure");
    vm.compute_budget.compute_unit_limit = LIMIT;
    let run = |t: &Value, mode: u8| -> Option<(u64, usize, Vec<u8>)> {
        let data = encode(t, mode)?;
        let size = data.len();
        let (key, mut account) = (Pubkey::new_unique(), Account::default());
        account.data = challenge(&t["challenge"]);
        account.lamports = 1_000_000_000;
        account.owner = program;
        let ix = Instruction::new_with_bytes(program, &data, vec![AccountMeta::new_readonly(key, false)]);
        let r = vm.process_instruction(&ix, &[(key, account), keyed_account_for_system_program()]);
        assert!(r.program_result.is_ok(), "{}: {:?}", t["name"], r.program_result);
        Some((r.compute_units_consumed, size, r.return_data))
    };
    let agrees = |t: &Value, got: &[u8]| {
        let e = &t["expect"];
        let mut got = got.to_vec();
        got.resize(41, 0);
        let id: String = got[9..].iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!((CODES[got[0] as usize], u64::from_le_bytes(got[1..9].try_into().unwrap())), (e["code"].as_str().unwrap(), e["score_mm"].as_u64().unwrap()), "{}", t["name"]);
        if e["code"] == "OK" { assert_eq!(id, e["design_id"].as_str().unwrap(), "{}", t["name"]) }
    };

    let read = |path: &str| -> Value { serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap() };
    let root = env!("CARGO_MANIFEST_DIR");
    let (vectors, cases) = (read(&format!("{root}/../../../vectors/bridge.json")), read(&format!("{root}/../cases.json")));
    let (vectors, cases) = (vectors.as_array().unwrap(), cases.as_array().unwrap());

    let (mut matched, mut skipped, mut most) = (0, vec![], (0, ""));
    for t in vectors {
        let name = t["name"].as_str().unwrap();
        let Some((cu, _, got)) = run(t, 2) else { skipped.push(name); continue };
        agrees(t, &got);
        matched += 1;
        if cu > most.0 { most = (cu, name) }
    }
    println!("{matched} of {} vectors match on the virtual machine", vectors.len());
    println!("cannot be written in this instruction layout: {skipped:?}");
    println!("most expensive vector: {} compute units ({})\n", most.0, most.1);
    assert_eq!(matched + skipped.len(), 1000);
    assert!(skipped.len() <= 2);

    println!("| Case | Links | Points | Read input | Check | Design ID | Total | Instruction bytes | Transaction bytes |");
    println!("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    let king = vectors.iter().find(|t| t["name"] == "king_20").unwrap();
    for t in std::iter::once(king).chain(cases) {
        let [(a, ..), (b, ..), (c, size, got)] = [0, 1, 2].map(|mode| run(t, mode).unwrap());
        agrees(t, &got);
        println!("| {} | {} | {} | {a} | {} | {} | {c} | {size} | {} |", t["name"].as_str().unwrap(), count(&t["links"]), count(&t["points"]), b - a, c - b, transaction_bytes(1, size));
    }
    let widest = 3 + 31 * 4 + 60 * 2 + 60 * 5 + 2 + 29 * 3;
    println!("\nlargest design that can pass (31 points, 60 links): {widest} instruction bytes");
    println!("the same with 6 accounts besides the payer, a 32-byte secret and a 32-byte parent ID: {} transaction bytes", transaction_bytes(6, widest + 64));
}
