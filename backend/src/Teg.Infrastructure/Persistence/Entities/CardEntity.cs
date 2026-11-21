namespace Teg.Infrastructure.Persistence.Entities;

/// <summary>Where a country card is: in the draw pile, in the discard pile or in a hand.</summary>
public enum CardLocation
{
    Draw,
    Discard,
    Hand,
}

/// <summary>
/// A row of <c>game_cards</c>: one of the fifty cards (the id is the id of its country, so a card is in exactly one place). In the
/// draw pile <see cref="Position"/> 0 is the TOP card; in the discard pile it is the order of arrival (oldest first); in a hand it is
/// the order of arrival to that hand. <see cref="HolderSeat"/> is set exactly when the card is in a hand, and only then can
/// <see cref="BonusClaimed"/> be true.
/// </summary>
public sealed class CardEntity
{
    public Guid GameId { get; set; }

    public string TerritoryId { get; set; } = string.Empty;

    public CardLocation Location { get; set; }

    public int Position { get; set; }

    public int? HolderSeat { get; set; }

    public bool BonusClaimed { get; set; }
}
