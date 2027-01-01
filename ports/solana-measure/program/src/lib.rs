//! Measurement only. Never deploy this: it stores nothing and checks no owners or signers.
//! Instruction: mode, points, links, points (i16 x, y), links (u8 a, b), forces (i40 each), start (2), steps (3 each).
//! Mode 0 only reads the input, 1 also checks it, 2 also makes the design ID.
//! Account 0 holds the challenge: three counts, then supports (i16 x2), loads (i16 x2, i32 x2), required links (i16 x4).
#![no_std]
use pinocchio::{error::ProgramError, no_allocator, nostd_panic_handler, program_entrypoint, AccountView, Address, ProgramResult};
use strussa_bridge_check::{check, design_bytes, Challenge, Code, Link, Point, MAX_LINKS, MAX_POINTS};

program_entrypoint!(run);
no_allocator!();
#[cfg(target_os = "solana")]
nostd_panic_handler!();

struct Reader<'a>(&'a [u8]);
impl Reader<'_> {
    fn take<const N: usize>(&mut self) -> Result<[u8; N], ProgramError> {
        let (head, rest) = self.0.split_first_chunk::<N>().ok_or(ProgramError::InvalidInstructionData)?;
        self.0 = rest;
        Ok(*head)
    }
    fn point(&mut self) -> Result<Point, ProgramError> {
        let [a, b, c, d] = self.take()?;
        Ok([i16::from_le_bytes([a, b]), i16::from_le_bytes([c, d])])
    }
}

const CAP: usize = 8;   // plenty for a measurement

pub fn run(_program: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let mut r = Reader(data);
    let [mode, n, m] = r.take()?;
    let (n, m) = (n as usize, m as usize);
    if n > MAX_POINTS || m > MAX_LINKS { return reply(Code::Size, 0, None) }
    let (mut p, mut l, mut q) = ([[0i16; 2]; MAX_POINTS], [[0u8; 2]; MAX_LINKS], [0i64; MAX_LINKS]);
    for x in &mut p[..n] { *x = r.point()? }
    for x in &mut l[..m] { *x = r.take()? }
    for x in &mut q[..m] {
        let [a, b, c, d, e] = r.take()?;
        *x = i64::from_le_bytes([0, 0, 0, a, b, c, d, e]) >> 24;
    }
    let start: Link = r.take()?;
    let (steps, rest) = r.0.as_chunks::<3>();
    if !rest.is_empty() { return Err(ProgramError::InvalidInstructionData) }

    let account = accounts.first().ok_or(ProgramError::NotEnoughAccountKeys)?;
    let stored = account.try_borrow()?;
    let mut c = Reader(&stored);
    let [ns, nl, nr] = c.take::<3>()?.map(usize::from);
    if ns > CAP || nl > CAP || nr > CAP { return Err(ProgramError::InvalidAccountData) }
    let (mut supports, mut loads, mut required) = ([[0i16; 2]; CAP], [([0i16; 2], [0i32; 2]); CAP], [[[0i16; 2]; 2]; CAP]);
    for x in &mut supports[..ns] { *x = c.point()? }
    for x in &mut loads[..nl] { *x = (c.point()?, [i32::from_le_bytes(c.take()?), i32::from_le_bytes(c.take()?)]) }
    for x in &mut required[..nr] { *x = [c.point()?, c.point()?] }

    let ch = Challenge { supports: &supports[..ns], loads: &loads[..nl], required: &required[..nr] };
    if mode == 0 { return reply(Code::Ok, 0, None) }
    let (code, score) = check(&ch, &p[..n], &l[..m], &q[..m], start, steps);
    let id = (mode == 2 && code == Code::Ok).then(|| { let (b, len) = design_bytes(&p[..n], &l[..m]); sha256(&b[..len]) });
    reply(code, score, id)
}

fn reply(code: Code, score: u64, id: Option<[u8; 32]>) -> ProgramResult {
    let mut out = [0u8; 41];
    out[0] = code as u8;
    out[1..9].copy_from_slice(&score.to_le_bytes());
    out[9..].copy_from_slice(&id.unwrap_or_default());
    #[cfg(target_os = "solana")]
    unsafe { solana_define_syscall::definitions::sol_set_return_data(out.as_ptr(), out.len() as u64) };
    #[cfg(not(target_os = "solana"))]
    core::hint::black_box(&out);
    Ok(())
}

fn sha256(data: &[u8]) -> [u8; 32] {
    let mut out = [0u8; 32];
    #[cfg(target_os = "solana")]
    {
        let parts: [&[u8]; 1] = [data];
        unsafe { solana_define_syscall::definitions::sol_sha256(parts.as_ptr() as *const u8, 1, out.as_mut_ptr()) };
    }
    #[cfg(not(target_os = "solana"))]
    { let _ = (data, &mut out); unimplemented!("on-chain only") }
    #[allow(unreachable_code)]
    out
}
