use anchor_lang::prelude::*;
use strussa_bridge_check::DESIGN_BYTES;

/// The only network type with a checker in this program. The ID is the first byte after the prefix in a design's bytes.
pub const BRIDGE: u8 = 1;
/// Most supports, loads and required links in one challenge.
pub const MAX_PARTS: usize = 8;
/// A stored design leaves out the 17-byte prefix.
pub const STORED_DESIGN: usize = DESIGN_BYTES - 17;

#[account]
#[derive(InitSpace)]
pub struct Config {
    /// May add network types. Cannot touch challenges, entries, credits or structures. Official challenges are the ones this key created.
    pub authority: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct NetworkType {
    pub id: u8,
    pub open: bool,
    #[max_len(32)]
    pub name: String,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub struct Load {
    pub at: [i16; 2],
    /// Newtons. Down is negative.
    pub force: [i32; 2],
}

/// The rules of one challenge. Fixed once created.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct Rules {
    pub network_type: u8,
    #[max_len(32)]
    pub name: String,
    #[max_len(8)]
    pub supports: Vec<[i16; 2]>,
    #[max_len(8)]
    pub loads: Vec<Load>,
    /// x1, y1, x2, y2
    #[max_len(8)]
    pub required_links: Vec<[i16; 4]>,
    /// Sealed entries are accepted before this time, in Unix seconds.
    pub commit_until: i64,
    /// Designs are revealed from `commit_until` until this time.
    pub reveal_until: i64,
    pub credits_per_player: u16,
}

#[account]
#[derive(InitSpace)]
pub struct Challenge {
    pub creator: Pubkey,
    /// Chosen by the creator, and unique among their own challenges.
    pub id: u32,
    pub closed: bool,
    pub bump: u8,
    /// Entries sealed so far. Each entry keeps its place in this count, which breaks ties.
    pub entries: u32,
    pub structures: u32,
    /// Lowest total length in millimetres, and the structure that has it.
    pub best_score: u32,
    pub best_sequence: u32,
    pub best: Option<Pubkey>,
    pub rules: Rules,
}

/// Free, and belongs to one player in one challenge. There is no instruction that moves credits.
#[account]
#[derive(InitSpace)]
pub struct Credits {
    pub challenge: Pubkey,
    pub player: Pubkey,
    pub left: u16,
    pub used: u16,
    pub bump: u8,
}

/// A sealed entry. Closed when its design is raised, so it cannot be used twice.
#[account]
#[derive(InitSpace)]
pub struct Entry {
    pub challenge: Pubkey,
    pub player: Pubkey,
    pub seal: [u8; 32],
    pub sequence: u32,
    pub index: u16,
    pub bump: u8,
}

/// A design that passed. Nothing in the program can change or delete it.
#[account]
#[derive(InitSpace)]
pub struct Structure {
    pub challenge: Pubkey,
    pub player: Pubkey,
    pub design_id: [u8; 32],
    /// Design ID of the structure this one improved on.
    pub parent: Option<[u8; 32]>,
    /// The app the entry came through, if it said so. Not verified.
    pub project: Option<Pubkey>,
    /// Total link length in millimetres.
    pub score: u32,
    pub sequence: u32,
    pub raised_at: i64,
    pub bump: u8,
    /// The design's bytes from docs/PROTOCOL.md without the 17-byte prefix.
    #[max_len(STORED_DESIGN)]
    pub design: Vec<u8>,
}

#[event]
pub struct StructureRaised {
    pub challenge: Pubkey,
    pub structure: Pubkey,
    pub player: Pubkey,
    pub design_id: [u8; 32],
    pub parent: Option<[u8; 32]>,
    pub project: Option<Pubkey>,
    pub score: u32,
}

#[event]
pub struct ChallengeClosed {
    pub challenge: Pubkey,
    pub best: Option<Pubkey>,
    pub best_score: u32,
    pub structures: u32,
}
