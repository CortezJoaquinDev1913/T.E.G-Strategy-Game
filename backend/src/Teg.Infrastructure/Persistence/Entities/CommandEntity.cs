namespace Teg.Infrastructure.Persistence.Entities;

/// <summary>
/// A row of <c>game_commands</c>: an action that was applied to a game. One action produces several events but has ONE command id,
/// so the uniqueness of the id per game (A2: a repeat is refused) lives here, as the primary key, and not on the events.
/// </summary>
public sealed class CommandEntity
{
    public Guid GameId { get; set; }

    public Guid CommandId { get; set; }

    /// <summary>The version of the game after the action.</summary>
    public int Version { get; set; }

    public int ActorSeat { get; set; }

    public DateTimeOffset CreatedAt { get; set; }
}
