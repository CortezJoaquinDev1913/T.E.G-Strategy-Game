using Teg.Application.Views;
using Teg.Domain.State;

namespace Teg.Infrastructure.Persistence.Entities;

/// <summary>
/// The row of <c>games</c>: the scalar part of a saved <c>GameState</c> plus the things only the store knows about (the id, the
/// timestamps). The participants, the countries and the cards are rows of their own tables; only what belongs to the current turn
/// is kept as a document in <see cref="TurnContext"/>. Persistence classes, deliberately NOT the domain's types.
/// </summary>
public sealed class GameEntity
{
    public Guid Id { get; set; }

    /// <summary>The saved <c>GameState.Version</c>; the optimistic concurrency token: a change is made against the version it read.</summary>
    public int Version { get; set; }

    /// <summary>Whether the game is still being played: a column of its own so that the resume list can filter and sort without reading the board.</summary>
    public GameStatus Status { get; set; }

    public GamePhase Phase { get; set; }

    public long RngSeed { get; set; }

    public long RngDraws { get; set; }

    public int PlacementRound { get; set; }

    public int Round { get; set; }

    public int FirstSeat { get; set; }

    public int ActiveSeat { get; set; }

    /// <summary>Seats from rank 1 to the last rank (<c>integer[]</c>).</summary>
    public int[] Ranking { get; set; } = [];

    public int? WinnerSeat { get; set; }

    public WinReason? WinReason { get; set; }

    /// <summary>
    /// The seat whose action closed the game; null while it is being played. Set exactly when <see cref="WinnerSeat"/> is: the closer
    /// is the winner unless a participant with a fulfilled mission beat them on score. The games that finished before the score existed
    /// have it from the migration (the winner closed them).
    /// </summary>
    public int? ClosedBy { get; set; }

    /// <summary>The <c>jsonb</c> document of the current turn (free armies, continent pools, pending conquest, pending mission decision, regroup quotas, conquests, bot actions).</summary>
    public string TurnContext { get; set; } = "{}";

    /// <summary>Set by the infrastructure from the <see cref="TimeProvider"/>, never by the domain.</summary>
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>When the game last changed (an accepted action): the resume list sorts by it, newest first.</summary>
    public DateTimeOffset UpdatedAt { get; set; }

    public List<ParticipantEntity> Participants { get; } = [];

    public List<TerritoryEntity> Territories { get; } = [];

    public List<CardEntity> Cards { get; } = [];
}
