using Teg.Domain.Collections;
using Teg.Domain.State;

namespace Teg.Domain.Commands;

/// <summary>
/// An action a participant asks the engine to perform. <paramref name="Seat"/> is who is acting: it must be the
/// active participant (R§4). Commands are plain data; <see cref="GameEngine.Apply"/> validates and executes them.
/// </summary>
public abstract record GameCommand(int Seat);

/// <summary>Initial placement (R§3): the whole pool of the current round, distributed over own countries.</summary>
public sealed record PlaceInitialArmies(int Seat, ValueArray<ArmyPlacement> Placements) : GameCommand(Seat);

/// <summary>
/// Places part (or all) of the pending reinforcements of the Refuerzo phase on own countries (R§5). It can be issued
/// several times: the phase moves on to Ataque by itself when the last pending army is placed.
/// </summary>
public sealed record PlaceReinforcements(int Seat, ValueArray<ArmyPlacement> Placements) : GameCommand(Seat);

/// <summary>Trades three cards held by the participant (ids of their countries) for armies, in Refuerzo (R§7).</summary>
public sealed record TradeCards(int Seat, ValueArray<string> Cards) : GameCommand(Seat);

/// <summary>Leaves Ataque for Reagrupe: attacking is over for this turn (R§6). Irreversible.</summary>
public sealed record StartRegroup(int Seat) : GameCommand(Seat);

/// <summary>Attack the enemy country <paramref name="To"/> from the own country <paramref name="From"/> (R§6).</summary>
public sealed record Attack(int Seat, string From, string To) : GameCommand(Seat);

/// <summary>
/// Decides the occupation of a country just conquered (R§6): the conquered country ends up with
/// <paramref name="Armies"/> armies (1 to min(3, armies of the origin before the attack - 1)), taken from the origin
/// of the conquering attack, which keeps at least one. The conquering army is already in the country, so this is the
/// TOTAL left there. It is the only command accepted while a conquest is pending.
/// </summary>
public sealed record MoveAfterConquest(int Seat, int Armies) : GameCommand(Seat);

/// <summary>
/// The answer of a participant who just fulfilled their secret objective (R§8): <paramref name="KeepPlaying"/> <c>true</c> goes on
/// playing for the whole board ("Sí, quiero"), <c>false</c> stays with the mission ("No, paso"). It is the only command accepted
/// while the decision is pending, and only for a human: a bot never gets to decide.
/// </summary>
public sealed record DecideAfterMission(int Seat, bool KeepPlaying) : GameCommand(Seat);

/// <summary>Move <paramref name="Armies"/> from the own country <paramref name="From"/> to the own country <paramref name="To"/> (R§6).</summary>
public sealed record Regroup(int Seat, string From, string To, int Armies) : GameCommand(Seat);

/// <summary>Finishes the turn: Tarjeta is resolved and the next living participant becomes active (R§4).</summary>
public sealed record EndTurn(int Seat) : GameCommand(Seat);
