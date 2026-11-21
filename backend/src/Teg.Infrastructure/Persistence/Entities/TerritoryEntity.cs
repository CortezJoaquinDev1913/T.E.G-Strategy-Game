namespace Teg.Infrastructure.Persistence.Entities;

/// <summary>
/// A row of <c>game_territories</c>: who holds a country and with how many armies (at least 1: a CHECK). <see cref="Position"/> is the
/// index of the country in the board of the state, so the board is rebuilt in exactly the order it was saved (state equality depends
/// on it) without the store knowing the map.
/// </summary>
public sealed class TerritoryEntity
{
    public Guid GameId { get; set; }

    public string TerritoryId { get; set; } = string.Empty;

    public int Position { get; set; }

    public int OwnerSeat { get; set; }

    public int Armies { get; set; }
}
