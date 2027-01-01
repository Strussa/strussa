//! The design and proof as sent in `raise_structure`:
//! network type, points, links, each point (i16 x, y), each link (u8 a, b), each force (40-bit signed),
//! the first link of the build order (2 bytes), then each step (3 bytes). Little-endian.
use crate::{error::*, state::*};
use anchor_lang::prelude::*;
use solana_sha256_hasher::hashv;
use strussa_bridge_check::{check, Challenge as Statics, Link, Point, MAX_LINKS, MAX_POINTS};

struct Reader<'a>(&'a [u8]);
impl Reader<'_> {
    fn take<const N: usize>(&mut self) -> Result<[u8; N]> {
        let (head, rest) = self.0.split_first_chunk::<N>().ok_or(StrussaError::Malformed)?;
        self.0 = rest;
        Ok(*head)
    }
}

pub struct Passed<'a> {
    pub score: u32,
    pub design_id: [u8; 32],
    /// The design's bytes without the prefix.
    pub design: &'a [u8],
}

#[inline(never)]
pub fn verify<'a>(rules: &Rules, proof: &'a [u8]) -> Result<Passed<'a>> {
    let mut r = Reader(proof);
    let [kind, n, m] = r.take()?;
    require!(kind == rules.network_type && kind == BRIDGE, StrussaError::TypeNotOpen);
    let (n, m) = (n as usize, m as usize);
    require!(n <= MAX_POINTS && m <= MAX_LINKS, StrussaError::Size);
    let (mut p, mut l, mut q): ([Point; MAX_POINTS], [Link; MAX_LINKS], _) = ([[0; 2]; MAX_POINTS], [[0; 2]; MAX_LINKS], [0i64; MAX_LINKS]);
    for x in &mut p[..n] {
        let [a, b, c, d] = r.take()?;
        *x = [i16::from_le_bytes([a, b]), i16::from_le_bytes([c, d])];
    }
    for x in &mut l[..m] { *x = r.take()? }
    let design = &proof[..3 + n * 4 + m * 2];
    for x in &mut q[..m] {
        let [a, b, c, d, e] = r.take()?;
        *x = i64::from_le_bytes([0, 0, 0, a, b, c, d, e]) >> 24;
    }
    let start = r.take()?;
    let (steps, rest) = r.0.as_chunks::<3>();
    require!(rest.is_empty(), StrussaError::Malformed);

    let (mut loads, mut required) = ([([0i16; 2], [0i32; 2]); MAX_PARTS], [[[0i16; 2]; 2]; MAX_PARTS]);
    for (to, from) in loads.iter_mut().zip(&rules.loads) { *to = (from.at, from.force) }
    for (to, [a, b, c, d]) in required.iter_mut().zip(&rules.required_links) { *to = [[*a, *b], [*c, *d]] }
    let statics = Statics { supports: &rules.supports, loads: &loads[..rules.loads.len()], required: &required[..rules.required_links.len()] };

    let (code, score) = check(&statics, &p[..n], &l[..m], &q[..m], start, steps);
    if let Some(e) = failure(code) { return Err(e.into()) }
    Ok(Passed {
        score: u32::try_from(score).map_err(|_| StrussaError::Size)?,
        design_id: hashv(&[b"strussa:design:v1", design]).to_bytes(),
        design,
    })
}

/// What a player publishes before revealing. The secret stops anyone guessing a design from its seal.
pub fn seal(player: &Pubkey, challenge: &Pubkey, proof: &[u8], secret: &[u8; 32]) -> [u8; 32] {
    hashv(&[b"strussa:entry:v1", player.as_ref(), challenge.as_ref(), proof, secret]).to_bytes()
}
