using Teg.Domain.Collections;
using Teg.Domain.State;

namespace Teg.Domain.Events;

/// <summary>
/// A fact that happened while applying a command. Events are the history of the game (R§9) and have value
/// equality, so a replay of the same seed and commands produces equal events (E10).
/// </summary>
public abstract record GameEvent;

/// <summary>A participant placed the pool of an initial placement round (R§3).</summary>
public sealed record InitialArmiesPlaced(int Seat, int PlacementRound, ValueArray<ArmyPlacement> Placements) : GameEvent;

/// <summary>
/// The Refuerzo pool of the turn that just started (R§5): <paramref name="CountryArmies"/> for the countries and the
/// bonus of every continent owned in full. Trades add their own armies later (<see cref="CardsTraded"/>).
/// </summary>
public sealed record ReinforcementPoolComputed(int Seat, int CountryArmies, ValueArray<ContinentPool> ContinentBonuses) : GameEvent;

/// <summary>Part (or all) of the pending reinforcements were placed (R§5).</summary>
public sealed record ReinforcementsPlaced(int Seat, ValueArray<ArmyPlacement> Placements) : GameEvent;

/// <summary>Three cards were traded for <paramref name="Armies"/> armies (R§7); the cards went to the discard pile.</summary>
public sealed record CardsTraded(int Seat, ValueArray<string> Cards, int Armies) : GameEvent;

/// <summary>
/// The card phase gave <paramref name="Seat"/> the top card of the draw pile: <paramref name="Card"/> is its country id
/// (R§7). The card is a hand secret (R§2): a UI may mask <paramref name="Card"/> for everybody but the holder in the public
/// history; the engine records it in full so that a replay can be checked card by card.
/// </summary>
public sealed record CardAwarded(int Seat, string Card) : GameEvent;

/// <summary>
/// The card phase paid the premium of a card in the hand of <paramref name="Seat"/> (R§7): <paramref name="Armies"/> armies
/// (2) were added to <paramref name="TerritoryId"/>, which the participant owns. Once per card.
/// </summary>
public sealed record BonusArmiesPlaced(int Seat, string TerritoryId, int Armies) : GameEvent;

/// <summary>
/// An attack was fought (R§6). Both dice lists are SORTED FROM THE HIGHEST DIE TO THE LOWEST, the order they are compared
/// in; they were rolled attacker first, then defender. Each lost pair cost its loser one army.
/// </summary>
public sealed record AttackResolved(
    int Seat,
    string From,
    string To,
    ValueArray<int> AttackerDice,
    ValueArray<int> DefenderDice,
    int AttackerLosses,
    int DefenderLosses) : GameEvent;

/// <summary>
/// The attack emptied <paramref name="To"/>: it now belongs to <paramref name="Seat"/> (its conquering army is already
/// there) and the occupation is pending (R§6). <paramref name="PreviousOwner"/> is who lost it.
/// </summary>
public sealed record TerritoryConquered(int Seat, string From, string To, int PreviousOwner) : GameEvent;

/// <summary>
/// <paramref name="Eliminated"/> lost their last country to <paramref name="By"/>, who inherits
/// <paramref name="InheritedCards"/> (their hand, which is now empty) (R§6).
/// </summary>
public sealed record ParticipantEliminated(int Eliminated, int By, ValueArray<string> InheritedCards) : GameEvent;

/// <summary>
/// The destruction objective of <paramref name="Seat"/> became the common one because ANOTHER participant eliminated its target
/// (R§8). It is history only: the rules call for no announcement, and a UI must not reveal it, as it would reveal the
/// objective of a participant who keeps it secret.
/// </summary>
public sealed record ObjectiveFellBackToCommon(int Seat) : GameEvent;

/// <summary>
/// <paramref name="Seat"/> fulfilled their secret objective in <paramref name="Round"/> (R§8). PRIVATE: it is history for the
/// engine and for the participant, and no view of the game may show it to anybody else while the game is on.
/// </summary>
public sealed record MissionFulfilled(int Seat, int Round) : GameEvent;

/// <summary>
/// <paramref name="Seat"/> answered the decision their fulfilled objective opened: <paramref name="KeepPlaying"/> says whether they
/// go on playing. PRIVATE, like <see cref="MissionFulfilled"/>.
/// </summary>
public sealed record MissionDecisionMade(int Seat, bool KeepPlaying) : GameEvent;

/// <summary>
/// <paramref name="Seat"/> won the game (R§8): the game is over, it accepts no more commands. It is always the LAST event of the
/// action that decided it. <paramref name="Reason"/> says how the game CLOSED, and the participant who closed it,
/// <paramref name="ClosedBy"/>, is not always the winner: when several participants had fulfilled their mission the highest score
/// wins (<paramref name="ByScore"/>). A game saved before that carries no <paramref name="ClosedBy"/>: the winner closed it.
/// </summary>
public sealed record GameWon(int Seat, WinReason Reason, int? ClosedBy = null, bool ByScore = false) : GameEvent;

/// <summary>After a conquest the attacker left <paramref name="Armies"/> armies in total on <paramref name="To"/>, taken from <paramref name="From"/> (R§6).</summary>
public sealed record ArmiesMovedAfterConquest(int Seat, string From, string To, int Armies) : GameEvent;

/// <summary><paramref name="Armies"/> armies moved from the own country <paramref name="From"/> to the own country <paramref name="To"/> in Reagrupe (R§6).</summary>
public sealed record ArmiesRegrouped(int Seat, string From, string To, int Armies) : GameEvent;

/// <summary>The active participant moved on to <paramref name="To"/> inside their own turn.</summary>
public sealed record PhaseChanged(int Seat, GamePhase From, GamePhase To) : GameEvent;

/// <summary>
/// <paramref name="Seat"/>'s turn begins in <paramref name="Phase"/> (the first phase of the turn: Refuerzo, or
/// Ataque in the hostilities round) during <paramref name="Round"/> (0 while initial placement is running).
/// </summary>
public sealed record TurnStarted(int Seat, int Round, GamePhase Phase) : GameEvent;

/// <summary><paramref name="Seat"/>'s turn is over.</summary>
public sealed record TurnEnded(int Seat) : GameEvent;

/// <summary>The rotation returned to the first player: the round counter is now <paramref name="Round"/> (R§4).</summary>
public sealed record RoundAdvanced(int Round) : GameEvent;
