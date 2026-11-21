using Teg.Domain.State;

namespace Teg.Infrastructure.Persistence.Entities;

/// <summary>Which of the cases of <c>Objective</c> a participant holds.</summary>
public enum ObjectiveType
{
    None,
    Common,
    Occupation,
    Destruction,
}

/// <summary>A row of <c>participants</c>: one player of a game, keyed by its seat. The hand is in <c>game_cards</c>.</summary>
public sealed class ParticipantEntity
{
    public Guid GameId { get; set; }

    public int Seat { get; set; }

    public string Name { get; set; } = string.Empty;

    public ParticipantKind Kind { get; set; }

    /// <summary>Unique per game.</summary>
    public PlayerColor Color { get; set; }

    public bool Eliminated { get; set; }

    public int TradesDone { get; set; }

    public ObjectiveType ObjectiveType { get; set; }

    /// <summary>The number of the objective of the table of R§8 (occupation 1-9, destruction 10-15); null for none and common.</summary>
    public int? ObjectiveNumber { get; set; }

    /// <summary>The colour a destruction objective has to destroy; null otherwise.</summary>
    public PlayerColor? ObjectiveTargetColor { get; set; }
}
