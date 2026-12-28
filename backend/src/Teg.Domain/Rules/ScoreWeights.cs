namespace Teg.Domain.Rules;

/// <summary>
/// What each thing a participant did is worth in the final score (R§8). The ONLY place where the weights are written down: the
/// score, the final standings and whatever shows them to a player read them from here. There is no bonus for the mission.
/// </summary>
public static class ScoreWeights
{
    /// <summary>Per country owned when the game closes.</summary>
    public const decimal CountriesAtEnd = 5m;

    /// <summary>Per country conquered with an attack along the game, whether it is still owned or not.</summary>
    public const decimal CountriesConquered = 2m;

    /// <summary>Per participant eliminated by the participant.</summary>
    public const decimal Eliminations = 20m;

    /// <summary>Per army placed (initial placement, reinforcements and card premiums).</summary>
    public const decimal ArmiesPlaced = 0.5m;

    /// <summary>Per card earned in the card phase.</summary>
    public const decimal CardsEarned = 3m;
}
