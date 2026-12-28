using Teg.Domain.Collections;
using Teg.Domain.Rng;

namespace Teg.Domain.State;

/// <summary>Phases of the game (R§3-R§7). <see cref="Finished"/> accepts no more moves.</summary>
public enum GamePhase
{
    InitialPlacement,
    Reinforcement,
    Attack,
    Regroup,
    Card,
    Finished,
}

/// <summary>
/// Immutable snapshot of a game. Every collection has value equality, so two states built independently
/// from the same seed and commands are equal (E10).
/// </summary>
/// <param name="Version">Monotonic counter: 0 after the deal, +1 for every command the engine applies.</param>
/// <param name="Rng">Seed and draws taken so far; enough to rebuild the generator in O(1).</param>
/// <param name="Phase">Current phase.</param>
/// <param name="PlacementRound">Initial placement round (1 or 2) while in <see cref="GamePhase.InitialPlacement"/>.</param>
/// <param name="Round">Round of play; 0 until the first (hostilities) round starts.</param>
/// <param name="FirstSeat">Rank 1 of the initial dice ranking: opens every round (R§3).</param>
/// <param name="ActiveSeat">The participant who acts now.</param>
/// <param name="Ranking">Seats from rank 1 to the last rank of the initial dice ranking.</param>
/// <param name="Participants">In registration order: index = <see cref="Participant.Seat"/>.</param>
/// <param name="Territories">One entry per map country, in map order.</param>
public sealed record GameState(
    int Version,
    RngState Rng,
    GamePhase Phase,
    int PlacementRound,
    int Round,
    int FirstSeat,
    int ActiveSeat,
    ValueArray<int> Ranking,
    ValueArray<Participant> Participants,
    ValueArray<TerritoryState> Territories)
{
    /// <summary>
    /// What belongs to the current turn: the reinforcements still to be placed in Refuerzo, and in Ataque the conquests
    /// made so far and the occupation pending. Created afresh when each turn starts (so counters begin from zero);
    /// <see cref="TurnContext.None"/> when there is nothing to carry.
    /// </summary>
    public TurnContext Turn { get; init; } = TurnContext.None;

    /// <summary>
    /// The draw pile and the discard pile (R§3, R§7): the cards nobody holds. A game created by <c>GameSetup.Create</c> starts
    /// with the 50 cards shuffled in the draw pile; a state built by hand starts with no card anywhere (<c>Deck.Empty</c>).
    /// </summary>
    public Deck Deck { get; init; } = Deck.Empty;

    /// <summary>
    /// The seat that won the game (R§8), or <c>null</c> while it is being played. Set together with <see cref="WinReason"/>
    /// when the phase becomes <see cref="GamePhase.Finished"/>.
    /// </summary>
    public int? Winner { get; init; }

    /// <summary>How the game closed (see <see cref="State.WinReason"/>), or <c>null</c> while the game is being played.</summary>
    public WinReason? WinReason { get; init; }

    /// <summary>
    /// The seat whose action closed the game, or <c>null</c> while it is being played. It is the winner unless a participant who
    /// had fulfilled their mission beat them on score.
    /// </summary>
    public int? ClosedBy { get; init; }

    /// <summary>The round that follows initial placement: no Refuerzo phase, turns are Ataque, Reagrupe, Tarjeta (R§4).</summary>
    public const int HostilitiesRound = 1;

    /// <summary>Seats in turn order: registration order, circular, starting from <see cref="FirstSeat"/> (R§2, R§3).</summary>
    public IReadOnlyList<int> TableOrder =>
        Enumerable.Range(0, Participants.Count)
            .Select(offset => (FirstSeat + offset) % Participants.Count)
            .ToArray();

    /// <summary>Index of <paramref name="seat"/> in <see cref="TableOrder"/>: 0 is the first player.</summary>
    public int TablePosition(int seat) => (seat - FirstSeat + Participants.Count) % Participants.Count;

    /// <summary>True during the first round of play, where turns open in Ataque instead of Refuerzo (R§4).</summary>
    public bool IsHostilitiesRound => Round == HostilitiesRound;

    /// <summary>The country with this id, or <c>null</c> when the board has no such country.</summary>
    public TerritoryState? FindTerritory(string id) => Territories.FirstOrDefault(t => t.Id == id);

    /// <summary>The same state with the counters of <paramref name="seat"/> replaced by what <paramref name="raise"/> makes of them.</summary>
    internal GameState WithStats(int seat, Func<ParticipantStats, ParticipantStats> raise) =>
        this with
        {
            Participants = Participants
                .Select(p => p.Seat == seat ? p with { Stats = raise(p.Stats) } : p)
                .ToValueArray(),
        };
}
