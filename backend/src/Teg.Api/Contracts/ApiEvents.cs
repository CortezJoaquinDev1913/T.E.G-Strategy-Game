using System.Text.Json.Serialization;
using Teg.Application.Views;
using Teg.Domain.State;

namespace Teg.Api.Contracts;

/// <summary>
/// A fact that happened in the game, as the whole table may read it: a JSON object with a <c>type</c> (the name of the event) and
/// the properties of that event. Which card was drawn or inherited is never shown (<c>""</c>), and neither the announcement that a
/// destruction objective became the common one nor the two events of the missions (the latch of a fulfilled one and the answer to the
/// decision it opens) exist here at all.
/// </summary>
[JsonPolymorphic(TypeDiscriminatorPropertyName = "type")]
[JsonDerivedType(typeof(InitialArmiesPlacedEvent), "InitialArmiesPlaced")]
[JsonDerivedType(typeof(ReinforcementPoolComputedEvent), "ReinforcementPoolComputed")]
[JsonDerivedType(typeof(ReinforcementsPlacedEvent), "ReinforcementsPlaced")]
[JsonDerivedType(typeof(CardsTradedEvent), "CardsTraded")]
[JsonDerivedType(typeof(CardAwardedEvent), "CardAwarded")]
[JsonDerivedType(typeof(BonusArmiesPlacedEvent), "BonusArmiesPlaced")]
[JsonDerivedType(typeof(AttackResolvedEvent), "AttackResolved")]
[JsonDerivedType(typeof(TerritoryConqueredEvent), "TerritoryConquered")]
[JsonDerivedType(typeof(ParticipantEliminatedEvent), "ParticipantEliminated")]
[JsonDerivedType(typeof(GameWonEvent), "GameWon")]
[JsonDerivedType(typeof(ArmiesMovedAfterConquestEvent), "ArmiesMovedAfterConquest")]
[JsonDerivedType(typeof(ArmiesRegroupedEvent), "ArmiesRegrouped")]
[JsonDerivedType(typeof(PhaseChangedEvent), "PhaseChanged")]
[JsonDerivedType(typeof(TurnStartedEvent), "TurnStarted")]
[JsonDerivedType(typeof(TurnEndedEvent), "TurnEnded")]
[JsonDerivedType(typeof(RoundAdvancedEvent), "RoundAdvanced")]
public abstract record ApiEvent;

public sealed record InitialArmiesPlacedEvent(int Seat, int PlacementRound, IReadOnlyList<Placement> Placements) : ApiEvent;

/// <summary>The Refuerzo pool of the turn that just started: the armies of the countries and the bonus of every continent owned in full.</summary>
public sealed record ReinforcementPoolComputedEvent(int Seat, int CountryArmies, IReadOnlyList<ContinentPoolView> ContinentBonuses) : ApiEvent;

public sealed record ReinforcementsPlacedEvent(int Seat, IReadOnlyList<Placement> Placements) : ApiEvent;

public sealed record CardsTradedEvent(int Seat, IReadOnlyList<string> Cards, int Armies) : ApiEvent;

/// <summary><c>card</c> is always <c>""</c>: which card was drawn is a secret of the participant.</summary>
public sealed record CardAwardedEvent(int Seat, string Card) : ApiEvent;

public sealed record BonusArmiesPlacedEvent(int Seat, string TerritoryId, int Armies) : ApiEvent;

/// <summary>Both dice lists are sorted from the highest die to the lowest, the order they are compared in.</summary>
public sealed record AttackResolvedEvent(
    int Seat,
    string From,
    string To,
    IReadOnlyList<int> AttackerDice,
    IReadOnlyList<int> DefenderDice,
    int AttackerLosses,
    int DefenderLosses) : ApiEvent;

public sealed record TerritoryConqueredEvent(int Seat, string From, string To, int PreviousOwner) : ApiEvent;

/// <summary><c>inheritedCards</c> holds one <c>""</c> per card: how many, not which.</summary>
public sealed record ParticipantEliminatedEvent(int Eliminated, int By, IReadOnlyList<string> InheritedCards) : ApiEvent;

/// <summary>
/// <c>seat</c> won the game. <c>reason</c> says how the game CLOSED, <c>closedBy</c> is the participant whose action closed it (it is
/// <c>seat</c> unless somebody who had fulfilled their mission beat them on score, and for a game that finished before the score
/// existed), and <c>byScore</c> that the score decided between several participants.
/// </summary>
public sealed record GameWonEvent(int Seat, WinReason Reason, int ClosedBy, bool ByScore) : ApiEvent;

public sealed record ArmiesMovedAfterConquestEvent(int Seat, string From, string To, int Armies) : ApiEvent;

public sealed record ArmiesRegroupedEvent(int Seat, string From, string To, int Armies) : ApiEvent;

public sealed record PhaseChangedEvent(int Seat, GamePhase From, GamePhase To) : ApiEvent;

public sealed record TurnStartedEvent(int Seat, int Round, GamePhase Phase) : ApiEvent;

public sealed record TurnEndedEvent(int Seat) : ApiEvent;

public sealed record RoundAdvancedEvent(int Round) : ApiEvent;
