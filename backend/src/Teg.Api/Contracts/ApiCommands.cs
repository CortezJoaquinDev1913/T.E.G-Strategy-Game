using System.Text.Json.Serialization;

namespace Teg.Api.Contracts;

/// <summary>An amount of armies put on one country.</summary>
public sealed record Placement(string TerritoryId, int Armies);

/// <summary>
/// What a participant asks the engine to do. A JSON object with a <c>type</c> (the name of the command, the same as in the rules
/// engine) and the properties of that command; <c>seat</c> is who is acting (it must be the active participant). One member per
/// command of the game.
/// </summary>
[JsonPolymorphic(TypeDiscriminatorPropertyName = "type")]
[JsonDerivedType(typeof(PlaceInitialArmiesCommand), "PlaceInitialArmies")]
[JsonDerivedType(typeof(PlaceReinforcementsCommand), "PlaceReinforcements")]
[JsonDerivedType(typeof(TradeCardsCommand), "TradeCards")]
[JsonDerivedType(typeof(StartRegroupCommand), "StartRegroup")]
[JsonDerivedType(typeof(AttackCommand), "Attack")]
[JsonDerivedType(typeof(RegroupCommand), "Regroup")]
[JsonDerivedType(typeof(MoveAfterConquestCommand), "MoveAfterConquest")]
[JsonDerivedType(typeof(EndTurnCommand), "EndTurn")]
public abstract record ApiCommand(int Seat);

/// <summary>Initial placement: the whole pool of the round, distributed over own countries.</summary>
public sealed record PlaceInitialArmiesCommand(int Seat, IReadOnlyList<Placement> Placements) : ApiCommand(Seat);

/// <summary>Places part (or all) of the pending reinforcements on own countries.</summary>
public sealed record PlaceReinforcementsCommand(int Seat, IReadOnlyList<Placement> Placements) : ApiCommand(Seat);

/// <summary>Trades three cards of the hand (the ids of their countries) for armies.</summary>
public sealed record TradeCardsCommand(int Seat, IReadOnlyList<string> Cards) : ApiCommand(Seat);

/// <summary>Leaves the attack phase for the regroup phase (irreversible).</summary>
public sealed record StartRegroupCommand(int Seat) : ApiCommand(Seat);

/// <summary>Attacks the enemy country <c>to</c> from the own country <c>from</c>.</summary>
public sealed record AttackCommand(int Seat, string From, string To) : ApiCommand(Seat);

/// <summary>Moves <c>armies</c> from the own country <c>from</c> to the own country <c>to</c>.</summary>
public sealed record RegroupCommand(int Seat, string From, string To, int Armies) : ApiCommand(Seat);

/// <summary>Decides the occupation of a country just conquered: the TOTAL of armies it ends up with (1 to 3).</summary>
public sealed record MoveAfterConquestCommand(int Seat, int Armies) : ApiCommand(Seat);

/// <summary>Finishes the turn.</summary>
public sealed record EndTurnCommand(int Seat) : ApiCommand(Seat);
