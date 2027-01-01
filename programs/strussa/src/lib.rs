//! Strussa on Solana: sealed entries, checked on-chain, recorded with their history.
//! Players seal a hash before `commit_until`, then reveal the design behind it before `reveal_until`.
//! No tokens, payments or prizes. Nothing here says a design is safe to build.
pub mod error;
pub mod proof;
pub mod state;

use anchor_lang::prelude::*;
pub use error::*;
pub use state::*;

declare_id!("Bdtuj5wzCy7iUAaHfFFgs5SEqkfFpGhWnBPTGQdhgENn");

#[program]
pub mod strussa {
    use super::*;

    /// Only the key that can upgrade the program may call this, so nobody else can claim it first.
    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        ctx.accounts.config.set_inner(Config { authority: ctx.accounts.authority.key(), bump: ctx.bumps.config });
        Ok(())
    }

    pub fn create_network_type(ctx: Context<CreateNetworkType>, id: u8, name: String) -> Result<()> {
        require!(id == BRIDGE && !name.is_empty() && name.len() <= 32, StrussaError::TypeNotOpen);
        ctx.accounts.network_type.set_inner(NetworkType { id, open: true, name, bump: ctx.bumps.network_type });
        Ok(())
    }

    /// Anyone may run a challenge. Each creator has their own numbers, so nobody can take or imitate another's.
    pub fn create_challenge(ctx: Context<CreateChallenge>, id: u32, rules: Rules) -> Result<()> {
        require!(ctx.accounts.network_type.open, StrussaError::TypeNotOpen);
        require!(valid(&rules, Clock::get()?.unix_timestamp), StrussaError::BadChallenge);
        ctx.accounts.challenge.set_inner(Challenge {
            creator: ctx.accounts.creator.key(), id, closed: false, bump: ctx.bumps.challenge, entries: 0, structures: 0, best_score: 0, best_sequence: 0, best: None, rules,
        });
        Ok(())
    }

    /// Once per player and challenge.
    pub fn claim_credits(ctx: Context<ClaimCredits>) -> Result<()> {
        let challenge = &ctx.accounts.challenge;
        require!(Clock::get()?.unix_timestamp < challenge.rules.commit_until, StrussaError::EntriesClosed);
        ctx.accounts.credits.set_inner(Credits {
            challenge: challenge.key(), player: ctx.accounts.player.key(), left: challenge.rules.credits_per_player, used: 0, bump: ctx.bumps.credits,
        });
        Ok(())
    }

    /// Spends one credit to record a seal. See `proof::seal`.
    pub fn commit_entry(ctx: Context<CommitEntry>, seal: [u8; 32]) -> Result<()> {
        let (challenge, credits) = (&mut ctx.accounts.challenge, &mut ctx.accounts.credits);
        require!(Clock::get()?.unix_timestamp < challenge.rules.commit_until, StrussaError::EntriesClosed);
        require!(credits.left > 0, StrussaError::NoCredits);
        ctx.accounts.entry.set_inner(Entry {
            challenge: challenge.key(), player: ctx.accounts.player.key(), seal, sequence: challenge.entries, index: credits.used, bump: ctx.bumps.entry,
        });
        credits.left = credits.left.checked_sub(1).ok_or(StrussaError::NoCredits)?;
        credits.used = credits.used.checked_add(1).ok_or(StrussaError::NoCredits)?;
        challenge.entries = challenge.entries.checked_add(1).ok_or(StrussaError::EntriesClosed)?;
        Ok(())
    }

    /// Reveals a sealed design, checks it, and records it for good. Fails, leaving the entry as it was, if the design does not pass.
    /// `project` is the address of the app that sent the player here. It is the app's own claim and is not checked.
    pub fn raise_structure(ctx: Context<RaiseStructure>, proof: Vec<u8>, secret: [u8; 32], project: Option<Pubkey>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let (player, challenge_key) = (ctx.accounts.player.key(), ctx.accounts.challenge.key());
        let (challenge, entry) = (&mut ctx.accounts.challenge, &ctx.accounts.entry);
        require!(!challenge.closed && now >= challenge.rules.commit_until && now < challenge.rules.reveal_until, StrussaError::NotRevealTime);
        require!(proof::seal(&player, &challenge_key, &proof, &secret) == entry.seal, StrussaError::WrongSeal);
        let passed = proof::verify(&challenge.rules, &proof)?;
        let parent = match &ctx.accounts.parent {
            None => None,
            Some(p) => {
                require!(p.design_id != passed.design_id && p.design.first() == passed.design.first(), StrussaError::BadParent);
                Some(p.design_id)
            }
        };

        let (score, sequence, structure) = (passed.score, entry.sequence, ctx.accounts.structure.key());
        ctx.accounts.structure.set_inner(Structure {
            challenge: challenge_key, player, design_id: passed.design_id, parent, project, score, sequence, raised_at: now, bump: ctx.bumps.structure, design: passed.design.to_vec(),
        });
        challenge.structures = challenge.structures.checked_add(1).ok_or(StrussaError::NotRevealTime)?;
        // Lower is better. A tie goes to whoever sealed first, whatever order they reveal in.
        if challenge.best.is_none() || (score, sequence) < (challenge.best_score, challenge.best_sequence) {
            (challenge.best_score, challenge.best_sequence, challenge.best) = (score, sequence, Some(structure));
        }
        emit!(StructureRaised { challenge: challenge_key, structure, player, design_id: passed.design_id, parent, project, score });
        Ok(())
    }

    /// Anyone may close a challenge once reveals are over. The result was already final.
    pub fn close_challenge(ctx: Context<CloseChallenge>) -> Result<()> {
        let c = &mut ctx.accounts.challenge;
        require!(!c.closed, StrussaError::AlreadyClosed);
        require!(Clock::get()?.unix_timestamp >= c.rules.reveal_until, StrussaError::StillRunning);
        c.closed = true;
        emit!(ChallengeClosed { challenge: c.key(), best: c.best, best_score: c.best_score, structures: c.structures });
        Ok(())
    }

    /// Returns the deposit on an entry that was never raised, after reveals are over.
    pub fn reclaim_entry(ctx: Context<ReclaimEntry>) -> Result<()> {
        require!(Clock::get()?.unix_timestamp >= ctx.accounts.challenge.rules.reveal_until, StrussaError::StillRunning);
        Ok(())
    }
}

/// Deposits on unrevealed entries come back after the reveal deadline, so a creator cannot put that off for ever.
const LONGEST: i64 = 366 * 86_400;

fn valid(r: &Rules, now: i64) -> bool {
    let place = |p: &[i16]| p.iter().all(|v| (-1000..=1000).contains(v));
    let count = |n: usize, least: usize| (least..=MAX_PARTS).contains(&n);
    !r.name.is_empty() && r.name.len() <= 32
        && count(r.supports.len(), 2) && count(r.loads.len(), 1) && count(r.required_links.len(), 0)
        && r.supports.iter().all(|p| place(p))
        && (1..r.supports.len()).all(|i| !r.supports[..i].contains(&r.supports[i]))
        && r.loads.iter().all(|l| place(&l.at) && l.force != [0, 0] && l.force.iter().all(|f| f.unsigned_abs() <= 1_000_000_000) && !r.supports.contains(&l.at))
        && r.required_links.iter().all(|l| place(l) && l[..2] != l[2..])
        && now < r.commit_until && r.commit_until < r.reveal_until && r.reveal_until <= now + LONGEST
        && r.credits_per_player > 0
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(init, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ StrussaError::NotAuthority)]
    pub program: Program<'info, program::Strussa>,
    #[account(constraint = program_data.upgrade_authority_address == Some(authority.key()) @ StrussaError::NotAuthority)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(id: u8)]
pub struct CreateNetworkType<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump, has_one = authority @ StrussaError::NotAuthority)]
    pub config: Account<'info, Config>,
    #[account(init, payer = authority, space = 8 + NetworkType::INIT_SPACE, seeds = [b"type", &[id][..]], bump)]
    pub network_type: Account<'info, NetworkType>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(id: u32, rules: Rules)]
pub struct CreateChallenge<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(seeds = [b"type", &[rules.network_type][..]], bump = network_type.bump)]
    pub network_type: Account<'info, NetworkType>,
    #[account(init, payer = creator, space = 8 + Challenge::INIT_SPACE, seeds = [b"challenge", creator.key().as_ref(), &id.to_le_bytes()[..]], bump)]
    pub challenge: Box<Account<'info, Challenge>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClaimCredits<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [b"challenge", challenge.creator.as_ref(), &challenge.id.to_le_bytes()[..]], bump = challenge.bump)]
    pub challenge: Box<Account<'info, Challenge>>,
    #[account(init, payer = player, space = 8 + Credits::INIT_SPACE, seeds = [b"credits", challenge.key().as_ref(), player.key().as_ref()], bump)]
    pub credits: Account<'info, Credits>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CommitEntry<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(mut, seeds = [b"challenge", challenge.creator.as_ref(), &challenge.id.to_le_bytes()[..]], bump = challenge.bump)]
    pub challenge: Box<Account<'info, Challenge>>,
    #[account(mut, seeds = [b"credits", challenge.key().as_ref(), player.key().as_ref()], bump = credits.bump)]
    pub credits: Account<'info, Credits>,
    #[account(init, payer = player, space = 8 + Entry::INIT_SPACE, seeds = [b"entry", challenge.key().as_ref(), player.key().as_ref(), &credits.used.to_le_bytes()[..]], bump)]
    pub entry: Account<'info, Entry>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RaiseStructure<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(mut, seeds = [b"challenge", challenge.creator.as_ref(), &challenge.id.to_le_bytes()[..]], bump = challenge.bump)]
    pub challenge: Box<Account<'info, Challenge>>,
    #[account(mut, close = player, has_one = player, has_one = challenge,
        seeds = [b"entry", challenge.key().as_ref(), player.key().as_ref(), &entry.index.to_le_bytes()[..]], bump = entry.bump)]
    pub entry: Box<Account<'info, Entry>>,
    #[account(init, payer = player, space = 8 + Structure::INIT_SPACE, seeds = [b"structure", entry.key().as_ref()], bump)]
    pub structure: Box<Account<'info, Structure>>,
    /// The structure this design improves on, if any.
    pub parent: Option<Box<Account<'info, Structure>>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CloseChallenge<'info> {
    #[account(mut, seeds = [b"challenge", challenge.creator.as_ref(), &challenge.id.to_le_bytes()[..]], bump = challenge.bump)]
    pub challenge: Box<Account<'info, Challenge>>,
}

#[derive(Accounts)]
pub struct ReclaimEntry<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [b"challenge", challenge.creator.as_ref(), &challenge.id.to_le_bytes()[..]], bump = challenge.bump)]
    pub challenge: Box<Account<'info, Challenge>>,
    #[account(mut, close = player, has_one = player, has_one = challenge,
        seeds = [b"entry", challenge.key().as_ref(), player.key().as_ref(), &entry.index.to_le_bytes()[..]], bump = entry.bump)]
    pub entry: Account<'info, Entry>,
}
