namespace Teg.Domain.State;

/// <summary>
/// What a participant has done in the game so far, raised by the rules at the very place where they emit the matching event, so
/// the same seed and commands always give the same counters (they are what the final score is made of).
/// </summary>
/// <param name="CountriesConquered">Each country the participant took from another with an attack (<c>TerritoryConquered</c>).</param>
/// <param name="Eliminations">Each participant whose last country they took (<c>ParticipantEliminated</c>).</param>
/// <param name="ArmiesPlaced">
/// Armies put on the board by the participant, when they are PLACED: initial placement, reinforcements and the country premiums of
/// the card phase. A trade adds armies to the pool but counts none; the army of the deal, the occupation after a conquest and a
/// regroup are not placements.
/// </param>
/// <param name="CardsEarned">
/// Cards the card phase awarded (<c>CardAwarded</c>). The hand inherited from an eliminated participant is not earned: the
/// elimination already pays for it.
/// </param>
public sealed record ParticipantStats(int CountriesConquered, int Eliminations, int ArmiesPlaced, int CardsEarned)
{
    /// <summary>Nothing done yet: where every participant starts, and what a game saved before the counters existed reads as.</summary>
    public static readonly ParticipantStats Zero = new(0, 0, 0, 0);
}
