use anchor_lang::prelude::*;
use strussa_bridge_check::Code;

#[error_code]
pub enum StrussaError {
    #[msg("Only the Strussa authority can do this")]
    NotAuthority,
    #[msg("This network type is closed or has no checker")]
    TypeNotOpen,
    #[msg("The challenge is not valid")]
    BadChallenge,
    #[msg("Entries for this challenge are closed")]
    EntriesClosed,
    #[msg("Designs can only be revealed after entries close and before the reveal deadline")]
    NotRevealTime,
    #[msg("This can only be done after the reveal deadline")]
    StillRunning,
    #[msg("The challenge is already closed")]
    AlreadyClosed,
    #[msg("No credits left for this challenge")]
    NoCredits,
    #[msg("The design, proof or secret does not match the sealed entry")]
    WrongSeal,
    #[msg("The design and proof cannot be read")]
    Malformed,
    #[msg("The parent is the same design, or a different network type")]
    BadParent,
    #[msg("SIZE: too many or too few points or links")]
    Size,
    #[msg("RANGE: a point is outside the allowed area")]
    Range,
    #[msg("NOT_CANONICAL: points or links are out of order or repeated")]
    NotCanonical,
    #[msg("MISSING_POINT: a support or load has no point")]
    MissingPoint,
    #[msg("MISSING_LINK: a required link is missing")]
    MissingLink,
    #[msg("FORCES: a force is missing or too large")]
    Forces,
    #[msg("STRENGTH: a link carries too much")]
    Strength,
    #[msg("BUCKLING: a squeezed link is too long for its load")]
    Buckling,
    #[msg("BALANCE: forces at a point do not balance")]
    Balance,
    #[msg("RIGIDITY: the build order does not reach every point")]
    Rigidity,
}

/// None when the design passed.
pub fn failure(code: Code) -> Option<StrussaError> {
    use StrussaError::*;
    Some(match code {
        Code::Ok => return None,
        Code::Size => Size,
        Code::Range => Range,
        Code::NotCanonical => NotCanonical,
        Code::MissingPoint => MissingPoint,
        Code::MissingLink => MissingLink,
        Code::Forces => Forces,
        Code::Strength => Strength,
        Code::Buckling => Buckling,
        Code::Balance => Balance,
        Code::Rigidity => Rigidity,
    })
}
