namespace Teg.Infrastructure.Persistence.Entities;

/// <summary>
/// A row of <c>game_events</c>: one event of the history, stored in FULL (the masking of what the table may read is the Application's
/// job). <see cref="Seq"/> counts the events of the game from 1 without gaps; <see cref="Type"/> names the event record and
/// <see cref="Payload"/> is its <c>jsonb</c> document.
/// </summary>
public sealed class EventEntity
{
    public Guid GameId { get; set; }

    public int Seq { get; set; }

    /// <summary>The version of the game after the action that produced the event.</summary>
    public int Version { get; set; }

    public Guid CommandId { get; set; }

    public int ActorSeat { get; set; }

    public string Type { get; set; } = string.Empty;

    public string Payload { get; set; } = "{}";

    public DateTimeOffset CreatedAt { get; set; }
}
