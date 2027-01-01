//! Runs the compiled program (target/deploy/strussa.so) in LiteSVM. Build it first with `anchor build`.
use {
    anchor_lang::{
        prelude::{Clock, Pubkey},
        solana_program::{instruction::Instruction, system_program},
        AccountDeserialize, AccountSerialize, InstructionData, ToAccountMetas,
    },
    litesvm::LiteSVM,
    serde_json::Value,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    ::strussa::{accounts as acc, instruction as ix, proof::seal, state::*},
};

const COMMIT_UNTIL: i64 = 1_000_000;
const REVEAL_UNTIL: i64 = 2_000_000;
const SECRET: [u8; 32] = [7; 32];
const LOADER: Pubkey = Pubkey::from_str_const("BPFLoaderUpgradeab1e11111111111111111111111");

fn pda(seeds: &[&[u8]]) -> Pubkey { Pubkey::find_program_address(seeds, &::strussa::ID).0 }
fn config() -> Pubkey { pda(&[b"config"]) }
/// The same every run, so a challenge's address follows from its number. For tests only.
fn admin() -> Keypair { Keypair::new_from_array([1; 32]) }
fn challenge(id: u32) -> Pubkey { challenge_by(&admin().pubkey(), id) }
fn challenge_by(creator: &Pubkey, id: u32) -> Pubkey { pda(&[b"challenge", creator.as_ref(), &id.to_le_bytes()]) }
fn credits(c: &Pubkey, p: &Pubkey) -> Pubkey { pda(&[b"credits", c.as_ref(), p.as_ref()]) }
fn entry(c: &Pubkey, p: &Pubkey, i: u16) -> Pubkey { pda(&[b"entry", c.as_ref(), p.as_ref(), &i.to_le_bytes()]) }
fn structure(e: &Pubkey) -> Pubkey { pda(&[b"structure", e.as_ref()]) }

fn vectors() -> Vec<Value> { serde_json::from_str(include_str!("../../../vectors/bridge.json")).unwrap() }
fn vector(name: &str) -> Value { vectors().into_iter().find(|v| v["name"] == name).unwrap() }
fn numbers(v: &Value) -> Vec<i64> { v.as_array().unwrap().iter().flat_map(|x| if x.is_array() { numbers(x) } else { vec![x.as_i64().unwrap()] }).collect() }
/// None if a force does not fit in 40 bits.
fn encode(v: &Value) -> Option<Vec<u8>> {
    let mut out = vec![1, v["points"].as_array().unwrap().len() as u8, v["links"].as_array().unwrap().len() as u8];
    for x in numbers(&v["points"]) { out.extend((x as i16).to_le_bytes()) }
    for x in numbers(&v["links"]) { out.push(x as u8) }
    for q in v["forces"].as_array().unwrap() {
        let q: i64 = q.as_str().unwrap().parse().ok()?;
        out.extend(&q.to_le_bytes()[..5]);
    }
    for x in numbers(&v["order"]["start"]).into_iter().chain(numbers(&v["order"]["steps"])) { out.push(x as u8) }
    Some(out)
}
fn king(h: u32) -> Vec<u8> { encode(&vector(&format!("king_{h}"))).unwrap() }

fn rules() -> Rules {
    Rules {
        network_type: BRIDGE, name: "River".into(), supports: vec![[0, 0], [100, 0]], loads: vec![Load { at: [50, 0], force: [0, -10_000] }],
        required_links: vec![[0, 0, 50, 0], [50, 0, 100, 0]], commit_until: COMMIT_UNTIL, reveal_until: REVEAL_UNTIL, credits_per_player: 5,
    }
}

struct World { svm: LiteSVM, admin: Keypair }
type Outcome = Result<u64, String>;

impl World {
    fn bare() -> Self {
        let (mut svm, admin) = (LiteSVM::new(), admin());
        svm.add_program(::strussa::ID, &std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/strussa.so")).expect("run `anchor build` first")).unwrap();
        svm.airdrop(&admin.pubkey(), 1_000_000_000_000).unwrap();
        let mut w = World { svm, admin };
        // Say who can upgrade the program, as a real deployment would.
        let mut data = w.svm.get_account(&w.program_data()).unwrap();
        data.data[12] = 1;
        data.data[13..45].copy_from_slice(w.admin.pubkey().as_ref());
        let at = w.program_data();
        w.svm.set_account(at, data).unwrap();
        w.at(1000);
        w
    }
    /// With challenge 1 open.
    fn new() -> Self {
        let mut w = Self::bare();
        let admin = w.admin.insecure_clone();
        w.initialize(&admin).unwrap();
        w.send(&admin, ix::CreateNetworkType { id: BRIDGE, name: "Bridge".into() }, acc::CreateNetworkType { authority: admin.pubkey(), config: config(), network_type: pda(&[b"type", &[BRIDGE]]), system_program: system_program::ID }).unwrap();
        w.create(&admin, 1, rules()).unwrap();
        w
    }
    fn program_data(&self) -> Pubkey { Pubkey::find_program_address(&[::strussa::ID.as_ref()], &LOADER).0 }
    fn at(&mut self, time: i64) { let mut c: Clock = self.svm.get_sysvar(); c.unix_timestamp = time; self.svm.set_sysvar(&c); }
    fn player(&mut self) -> Keypair { let k = Keypair::new(); self.svm.airdrop(&k.pubkey(), 100_000_000_000).unwrap(); k }
    fn send(&mut self, who: &Keypair, data: impl InstructionData, accounts: impl ToAccountMetas) -> Outcome {
        self.svm.expire_blockhash();
        let i = Instruction::new_with_bytes(::strussa::ID, &data.data(), accounts.to_account_metas(None));
        let m = Message::new_with_blockhash(&[i], Some(&who.pubkey()), &self.svm.latest_blockhash());
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(m), &[who]).unwrap();
        match self.svm.send_transaction(tx) {
            Ok(m) => Ok(m.compute_units_consumed),
            // Anchor logs "Error Code: Name." for its own errors and ours.
            Err(e) => Err(e.meta.logs.iter().find_map(|l| l.split("Error Code: ").nth(1)).and_then(|l| l.split('.').next()).map(String::from).unwrap_or(format!("{:?}", e.err))),
        }
    }
    fn read<T: AccountDeserialize>(&self, at: &Pubkey) -> T { T::try_deserialize(&mut &self.svm.get_account(at).unwrap().data[..]).unwrap() }
    fn exists(&self, at: &Pubkey) -> bool { self.svm.get_account(at).is_some_and(|a| a.lamports > 0) }
    fn initialize(&mut self, who: &Keypair) -> Outcome {
        let program_data = self.program_data();
        self.send(who, ix::Initialize {}, acc::Initialize { authority: who.pubkey(), config: config(), program: ::strussa::ID, program_data, system_program: system_program::ID })
    }
    fn create(&mut self, who: &Keypair, id: u32, rules: Rules) -> Outcome {
        self.send(who, ix::CreateChallenge { id, rules }, acc::CreateChallenge { creator: who.pubkey(), network_type: pda(&[b"type", &[BRIDGE]]), challenge: challenge_by(&who.pubkey(), id), system_program: system_program::ID })
    }
    fn claim(&mut self, who: &Keypair, id: u32) -> Outcome {
        let c = challenge(id);
        self.send(who, ix::ClaimCredits {}, acc::ClaimCredits { player: who.pubkey(), challenge: c, credits: credits(&c, &who.pubkey()), system_program: system_program::ID })
    }
    fn commit(&mut self, who: &Keypair, id: u32, index: u16, proof: &[u8]) -> Outcome {
        let c = challenge(id);
        self.commit_with(who, seal(&who.pubkey(), &c, proof, &SECRET), id, index, credits(&c, &who.pubkey()))
    }
    fn commit_with(&mut self, who: &Keypair, seal: [u8; 32], id: u32, index: u16, credits: Pubkey) -> Outcome {
        let c = challenge(id);
        self.send(who, ix::CommitEntry { seal }, acc::CommitEntry { player: who.pubkey(), challenge: c, credits, entry: entry(&c, &who.pubkey(), index), system_program: system_program::ID })
    }
    fn raise(&mut self, who: &Keypair, id: u32, index: u16, proof: &[u8]) -> Outcome { self.raise_with(who, id, entry(&challenge(id), &who.pubkey(), index), proof, SECRET, None) }
    fn raise_with(&mut self, who: &Keypair, id: u32, entry: Pubkey, proof: &[u8], secret: [u8; 32], parent: Option<Pubkey>) -> Outcome {
        self.send(who, ix::RaiseStructure { proof: proof.to_vec(), secret, project: None }, acc::RaiseStructure { player: who.pubkey(), challenge: challenge(id), entry, structure: structure(&entry), parent, system_program: system_program::ID })
    }
    /// A player with a sealed entry, ready to reveal.
    fn sealed(&mut self, proof: &[u8]) -> Keypair {
        let p = self.player();
        self.claim(&p, 1).unwrap();
        self.commit(&p, 1, 0, proof).unwrap();
        p
    }
}
fn fails(got: Outcome, want: &str) { assert_eq!(got.unwrap_err(), want) }

#[test]
fn every_vector_gets_the_expected_verdict() {
    let mut w = World::new();
    let admin = w.admin.insecure_clone();
    w.create(&admin, 2, Rules { credits_per_player: 1000, ..rules() }).unwrap();
    let (p, c, all) = (w.player(), challenge(2), vectors());
    w.claim(&p, 2).unwrap();
    let proofs: Vec<_> = all.iter().filter_map(|v| Some((v, encode(v)?))).collect();
    for (i, (_, proof)) in proofs.iter().enumerate() { w.commit(&p, 2, i as u16, proof).unwrap(); }
    w.at(COMMIT_UNTIL);
    let (mut best, mut most, mut passed) = (u64::MAX, 0, 0);
    for (i, (v, proof)) in proofs.iter().enumerate() {
        let (name, want) = (&v["name"], &v["expect"]);
        let got = w.raise(&p, 2, i as u16, proof);
        let e = entry(&c, &p.pubkey(), i as u16);
        if want["code"] == "OK" {
            most = most.max(got.unwrap_or_else(|e| panic!("{name}: {e}")));
            let s: Structure = w.read(&structure(&e));
            let id: String = s.design_id.iter().map(|b| format!("{b:02x}")).collect();
            assert_eq!((s.score as u64, id.as_str()), (want["score_mm"].as_u64().unwrap(), want["design_id"].as_str().unwrap()), "{name}");
            best = best.min(s.score as u64);
            passed += 1;
        } else {
            // One force short, so the bytes run out before the design does.
            let code = if name == "force_count" { "MALFORMED" } else { want["code"].as_str().unwrap() };
            assert_eq!(got.unwrap_err().to_uppercase(), code.replace('_', ""), "{name}");
            assert!(w.exists(&e) && !w.exists(&structure(&e)), "{name}");
        }
    }
    assert_eq!((all.len(), proofs.len()), (1000, 999), "only force_overflow does not fit the layout");
    let c: Challenge = w.read(&c);
    assert_eq!((c.structures, c.best_score as u64, c.entries), (passed, best, 999));
    println!("{passed} structures raised, at most {most} compute units each");
}

#[test]
fn the_largest_design_fits_in_one_transaction() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("../../../ports/solana-measure/cases.json")).unwrap();
    let proof = encode(cases.iter().find(|c| c["name"] == "arch_60").unwrap()).unwrap();
    let mut w = World::new();
    let (first, p) = (w.sealed(&king(30)), w.sealed(&proof));
    w.at(COMMIT_UNTIL);
    w.raise(&first, 1, 0, &king(30)).unwrap();
    let (e, parent) = (entry(&challenge(1), &p.pubkey(), 0), structure(&entry(&challenge(1), &first.pubkey(), 0)));
    let c = Pubkey::new_unique();
    let accounts = || acc::RaiseStructure { player: p.pubkey(), challenge: challenge(1), entry: e, structure: structure(&e), parent: Some(parent), system_program: system_program::ID };
    let used = w.send(&p, ix::RaiseStructure { proof: proof.clone(), secret: SECRET, project: Some(c) }, accounts()).unwrap();
    println!("60 links with a parent: {used} compute units");
    assert!(used < 200_000, "fits the default limit");
    let i = Instruction::new_with_bytes(::strussa::ID, &ix::RaiseStructure { proof, secret: SECRET, project: Some(c) }.data(), accounts().to_account_metas(None));
    let keys = 7 * 32 + i.data.len() + 1 + 64 + 4 + 32 + 1 + 1 + 1 + 6 + 2;
    println!("{keys} transaction bytes");
    assert!(keys <= 1232 - 100, "leaves room for what wallets add");
}

#[test]
fn only_the_upgrade_key_sets_up_and_adds_network_types() {
    let mut w = World::bare();
    let (admin, stranger) = (w.admin.insecure_clone(), w.player());
    fails(w.initialize(&stranger), "NotAuthority");
    w.initialize(&admin).unwrap();
    assert!(w.initialize(&admin).is_err());
    let mut w = World::new();
    let stranger = w.player();
    let accounts = acc::CreateNetworkType { authority: stranger.pubkey(), config: config(), network_type: pda(&[b"type", &[BRIDGE]]), system_program: system_program::ID };
    assert!(w.send(&stranger, ix::CreateNetworkType { id: BRIDGE, name: "Mine".into() }, accounts).is_err());
    let accounts = acc::CreateNetworkType { authority: stranger.pubkey(), config: config(), network_type: pda(&[b"type", &[2]]), system_program: system_program::ID };
    fails(w.send(&stranger, ix::CreateNetworkType { id: 2, name: "Mine".into() }, accounts), "NotAuthority");
}

#[test]
fn anyone_can_run_a_challenge_without_touching_anyone_elses() {
    let mut w = World::new();
    let (admin, maker, p) = (w.admin.insecure_clone(), w.player(), w.player());
    assert!(w.create(&admin, 1, rules()).is_err(), "a challenge cannot be replaced");
    w.create(&maker, 1, Rules { name: "Campus cup".into(), ..rules() }).unwrap();
    assert!(w.create(&maker, 1, rules()).is_err());
    let (ours, theirs) = (challenge(1), challenge_by(&maker.pubkey(), 1));
    assert_eq!((w.read::<Challenge>(&ours).creator, w.read::<Challenge>(&theirs).creator), (admin.pubkey(), maker.pubkey()));
    // Nobody can create one in another person's name.
    let forged = acc::CreateChallenge { creator: maker.pubkey(), network_type: pda(&[b"type", &[BRIDGE]]), challenge: challenge(5), system_program: system_program::ID };
    fails(w.send(&maker, ix::CreateChallenge { id: 5, rules: rules() }, forged), "ConstraintSeeds");

    // A whole entry in the outside challenge, sent through an outside project.
    let (me, project) = (p.pubkey(), Pubkey::new_unique());
    let (cr, e) = (credits(&theirs, &me), entry(&theirs, &me, 0));
    w.send(&p, ix::ClaimCredits {}, acc::ClaimCredits { player: me, challenge: theirs, credits: cr, system_program: system_program::ID }).unwrap();
    w.send(&p, ix::CommitEntry { seal: seal(&me, &theirs, &king(20), &SECRET) }, acc::CommitEntry { player: me, challenge: theirs, credits: cr, entry: e, system_program: system_program::ID }).unwrap();
    w.at(COMMIT_UNTIL);
    let raise = acc::RaiseStructure { player: me, challenge: theirs, entry: e, structure: structure(&e), parent: None, system_program: system_program::ID };
    w.send(&p, ix::RaiseStructure { proof: king(20), secret: SECRET, project: Some(project) }, raise).unwrap();
    assert_eq!(w.read::<Structure>(&structure(&e)).project, Some(project));
    assert_eq!((w.read::<Challenge>(&ours).structures, w.read::<Challenge>(&theirs).structures), (0, 1));
}

#[test]
fn refuses_challenges_that_make_no_sense() {
    let mut w = World::new();
    let admin = w.admin.insecure_clone();
    let load = |at, force| vec![Load { at, force }];
    for (i, bad) in [
        Rules { supports: vec![[0, 0]], ..rules() }, Rules { supports: vec![[0, 0]; 2], ..rules() }, Rules { supports: vec![[0, 0], [1001, 0]], ..rules() },
        Rules { supports: (0..9).map(|x| [x, 0]).collect(), ..rules() }, Rules { loads: vec![], ..rules() }, Rules { loads: load([50, 0], [0, 0]), ..rules() },
        Rules { loads: load([50, 0], [0, i32::MIN]), ..rules() }, Rules { loads: load([0, 0], [0, -1]), ..rules() }, Rules { required_links: vec![[1, 1, 1, 1]], ..rules() },
        Rules { commit_until: 1000, ..rules() }, Rules { reveal_until: COMMIT_UNTIL, ..rules() }, Rules { reveal_until: 1001 + 366 * 86_400, ..rules() }, Rules { reveal_until: i64::MAX, ..rules() }, Rules { credits_per_player: 0, ..rules() }, Rules { name: "".into(), ..rules() },
    ].into_iter().enumerate() { assert_eq!(w.create(&admin, 50, bad).unwrap_err(), "BadChallenge", "case {i}") }
}

#[test]
fn deadlines_hold() {
    let mut w = World::new();
    let p = w.sealed(&king(20));
    w.at(COMMIT_UNTIL - 1);
    fails(w.raise(&p, 1, 0, &king(20)), "NotRevealTime");
    let late = w.player();
    w.claim(&late, 1).unwrap();
    w.at(COMMIT_UNTIL);
    fails(w.commit(&late, 1, 0, &king(20)), "EntriesClosed");
    let later = w.player();
    fails(w.claim(&later, 1), "EntriesClosed");
    w.at(REVEAL_UNTIL);
    fails(w.raise(&p, 1, 0, &king(20)), "NotRevealTime");
    w.at(REVEAL_UNTIL - 1);
    w.raise(&p, 1, 0, &king(20)).unwrap();
}

#[test]
fn an_entry_works_once_and_credits_run_out() {
    let mut w = World::new();
    let p = w.sealed(&king(20));
    assert!(w.claim(&p, 1).is_err(), "no second helping");
    for i in 1..5 { w.commit(&p, 1, i, &king(20)).unwrap(); }
    fails(w.commit(&p, 1, 5, &king(20)), "NoCredits");
    assert!(w.commit(&p, 1, 0, &king(25)).is_err(), "cannot overwrite a sealed entry");
    w.at(COMMIT_UNTIL);
    w.raise(&p, 1, 0, &king(20)).unwrap();
    assert!(!w.exists(&entry(&challenge(1), &p.pubkey(), 0)));
    assert!(w.raise(&p, 1, 0, &king(20)).is_err(), "cannot raise twice");
    assert_eq!(w.read::<Challenge>(&challenge(1)).structures, 1);
}

#[test]
fn a_seal_belongs_to_one_wallet_challenge_design_and_secret() {
    let mut w = World::new();
    let admin = w.admin.insecure_clone();
    w.create(&admin, 2, rules()).unwrap();
    let (p, thief) = (w.sealed(&king(20)), w.player());
    let (c, c2) = (challenge(1), challenge(2));
    // The thief copies the seal exactly, here and in another challenge.
    let copied = seal(&p.pubkey(), &c, &king(20), &SECRET);
    for id in [1, 2] { w.claim(&thief, id).unwrap(); w.commit_with(&thief, copied, id, 0, credits(&challenge(id), &thief.pubkey())).unwrap(); }
    // The player's own seal, used in the wrong challenge.
    w.claim(&p, 2).unwrap();
    w.commit_with(&p, copied, 2, 0, credits(&c2, &p.pubkey())).unwrap();
    w.at(COMMIT_UNTIL);
    fails(w.raise(&thief, 1, 0, &king(20)), "WrongSeal");
    fails(w.raise(&thief, 2, 0, &king(20)), "WrongSeal");
    fails(w.raise(&p, 2, 0, &king(20)), "WrongSeal");
    fails(w.raise(&p, 1, 0, &king(25)), "WrongSeal");
    fails(w.raise_with(&p, 1, entry(&c, &p.pubkey(), 0), &king(20), [8; 32], None), "WrongSeal");
    w.raise(&p, 1, 0, &king(20)).unwrap();
}

#[test]
fn accounts_cannot_be_swapped() {
    let mut w = World::new();
    let admin = w.admin.insecure_clone();
    w.create(&admin, 2, rules()).unwrap();
    let (p, thief) = (w.sealed(&king(20)), w.sealed(&king(25)));
    let (c, c2) = (challenge(1), challenge(2));
    // Spending someone else's credits, or credits from another challenge.
    fails(w.commit_with(&thief, [0; 32], 1, 1, credits(&c, &p.pubkey())), "ConstraintSeeds");
    let fresh = w.player();
    w.claim(&fresh, 2).unwrap();
    fails(w.commit_with(&fresh, [0; 32], 1, 0, credits(&c2, &fresh.pubkey())), "ConstraintSeeds");
    w.at(COMMIT_UNTIL);
    // Revealing someone else's entry, or an entry from another challenge.
    let theirs = entry(&c, &p.pubkey(), 0);
    assert!(w.raise_with(&thief, 1, theirs, &king(20), SECRET, None).is_err());
    assert!(w.raise_with(&p, 2, theirs, &king(20), SECRET, None).is_err());
    // A fake challenge with easy rules, owned by another program.
    let (real, fake) = (w.read::<Challenge>(&c), Pubkey::new_unique());
    let mut copy = w.svm.get_account(&c).unwrap();
    copy.owner = Pubkey::new_unique();
    w.svm.set_account(fake, copy.clone()).unwrap();
    let swapped = |challenge, parent| acc::RaiseStructure { player: p.pubkey(), challenge, entry: theirs, structure: structure(&theirs), parent, system_program: system_program::ID };
    fails(w.send(&p, ix::RaiseStructure { proof: king(20), secret: SECRET, project: None }, swapped(fake, None)), "AccountOwnedByWrongProgram");
    // The same, if it could somehow belong to our program: it is still at the wrong address.
    copy.owner = ::strussa::ID;
    let mut data = vec![];
    Challenge { id: 77, ..real }.try_serialize(&mut data).unwrap();
    copy.data[..data.len()].copy_from_slice(&data);
    w.svm.set_account(fake, copy).unwrap();
    fails(w.send(&p, ix::RaiseStructure { proof: king(20), secret: SECRET, project: None }, swapped(fake, None)), "ConstraintSeeds");
    // A parent that is not a structure.
    fails(w.send(&p, ix::RaiseStructure { proof: king(20), secret: SECRET, project: None }, swapped(c, Some(c))), "AccountDiscriminatorMismatch");
    w.raise(&p, 1, 0, &king(20)).unwrap();
}

#[test]
fn damaged_and_extreme_proofs_fail_cleanly() {
    let good = king(20);
    let forces = 3 + 4 * 4 + 5 * 2;
    let with = |at: usize, bytes: &[u8]| { let mut b = good.clone(); b[at..at + bytes.len()].copy_from_slice(bytes); b };
    let cases: Vec<(Vec<u8>, &str)> = vec![
        (vec![], "Malformed"), (vec![1], "Malformed"), (good[..good.len() - 1].to_vec(), "Malformed"), ([&good[..], &[0]].concat(), "Malformed"),
        (with(0, &[2]), "TypeNotOpen"), (with(1, &[33]), "Size"), (with(2, &[61]), "Size"), (with(1, &[255, 255]), "Size"), (vec![1, 0, 0, 0, 0], "Size"),
        (with(3, &i16::MIN.to_le_bytes()), "Range"), (with(3 + 16, &[255, 255]), "NotCanonical"),
        (with(forces, &[0, 0, 0, 0, 0x80]), "Forces"), (with(forces, &[0xff, 0xff, 0xff, 0xff, 0x7f]), "Forces"),
        (with(good.len() - 1, &[255]), "Rigidity"),
    ];
    for (i, (proof, want)) in cases.into_iter().enumerate() {
        let mut w = World::new();
        let p = w.sealed(&proof);
        w.at(COMMIT_UNTIL);
        assert_eq!(w.raise(&p, 1, 0, &proof).unwrap_err(), want, "case {i}");
    }
}

#[test]
fn the_lightest_wins_and_ties_go_to_the_first_seal() {
    let mut w = World::new();
    let (heavy, first, second) = (w.sealed(&king(30)), w.sealed(&king(20)), w.sealed(&king(20)));
    w.at(COMMIT_UNTIL);
    let at = |p: &Keypair| structure(&entry(&challenge(1), &p.pubkey(), 0));
    for (p, h, leader) in [(&heavy, 30, &heavy), (&second, 20, &second), (&first, 20, &first)] {
        w.raise(p, 1, 0, &king(h)).unwrap();
        assert_eq!(w.read::<Challenge>(&challenge(1)).best, Some(at(leader)));
    }
}

#[test]
fn structures_remember_their_parent() {
    let mut w = World::new();
    let (a, b) = (w.sealed(&king(30)), w.sealed(&king(20)));
    let c = w.sealed(&king(30));
    w.at(COMMIT_UNTIL);
    w.raise(&a, 1, 0, &king(30)).unwrap();
    let e = |p: &Keypair| entry(&challenge(1), &p.pubkey(), 0);
    let parent = structure(&e(&a));
    fails(w.raise_with(&c, 1, e(&c), &king(30), SECRET, Some(parent)), "BadParent");
    w.raise_with(&b, 1, e(&b), &king(20), SECRET, Some(parent)).unwrap();
    let (old, new): (Structure, Structure) = (w.read(&parent), w.read(&structure(&e(&b))));
    assert_eq!((old.parent, new.parent), (None, Some(old.design_id)));
    assert_eq!(new.design, king(20)[..new.design.len()]);
}

#[test]
fn closing_waits_for_the_deadline_and_deposits_come_back() {
    let mut w = World::new();
    let (p, other) = (w.sealed(&king(20)), w.sealed(&king(25)));
    let c = challenge(1);
    let close = || acc::CloseChallenge { challenge: c };
    let reclaim = |who: &Keypair, owner: &Keypair| acc::ReclaimEntry { player: who.pubkey(), challenge: c, entry: entry(&c, &owner.pubkey(), 0) };
    w.at(COMMIT_UNTIL);
    w.raise(&p, 1, 0, &king(20)).unwrap();
    w.at(REVEAL_UNTIL - 1);
    fails(w.send(&p, ix::CloseChallenge {}, close()), "StillRunning");
    fails(w.send(&other, ix::ReclaimEntry {}, reclaim(&other, &other)), "StillRunning");
    w.at(REVEAL_UNTIL);
    w.send(&p, ix::CloseChallenge {}, close()).unwrap();
    fails(w.send(&p, ix::CloseChallenge {}, close()), "AlreadyClosed");
    assert!(w.send(&p, ix::ReclaimEntry {}, reclaim(&p, &other)).is_err(), "not someone else's deposit");
    let before = w.svm.get_balance(&other.pubkey()).unwrap();
    w.send(&other, ix::ReclaimEntry {}, reclaim(&other, &other)).unwrap();
    assert!(w.svm.get_balance(&other.pubkey()).unwrap() > before);
    assert_eq!(w.read::<Challenge>(&c).best, Some(structure(&entry(&c, &p.pubkey(), 0))));
}
