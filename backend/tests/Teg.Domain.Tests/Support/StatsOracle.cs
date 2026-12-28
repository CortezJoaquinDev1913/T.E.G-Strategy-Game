using Teg.Domain.Events;
using Teg.Domain.State;

namespace Teg.Domain.Tests.Support;

/// <summary>
/// The counters of the final score written a DIFFERENT way than the rules raise them: folded from the EVENTS of a game, the
/// public history, one event at a time. The rules raise a counter where they emit the matching event; this oracle only reads the
/// events, so a counter that drifts from its event (a placement counted twice, a trade counted as armies placed, an inherited
/// card counted as earned) makes the two disagree.
/// </summary>
internal static class StatsOracle
{
    /// <summary>The counters of each seat after <paramref name="events"/>, starting from zero for <paramref name="participants"/> seats.</summary>
    public static ParticipantStats[] Fold(int participants, IEnumerable<GameEvent> events)
    {
        var stats = Enumerable.Repeat(ParticipantStats.Zero, participants).ToArray();

        foreach (var gameEvent in events)
        {
            switch (gameEvent)
            {
                case InitialArmiesPlaced placed:
                    stats[placed.Seat] = stats[placed.Seat] with { ArmiesPlaced = stats[placed.Seat].ArmiesPlaced + placed.Placements.Sum(p => p.Armies) };
                    break;
                case ReinforcementsPlaced placed:
                    stats[placed.Seat] = stats[placed.Seat] with { ArmiesPlaced = stats[placed.Seat].ArmiesPlaced + placed.Placements.Sum(p => p.Armies) };
                    break;
                case BonusArmiesPlaced premium:
                    stats[premium.Seat] = stats[premium.Seat] with { ArmiesPlaced = stats[premium.Seat].ArmiesPlaced + premium.Armies };
                    break;
                case TerritoryConquered conquest:
                    stats[conquest.Seat] = stats[conquest.Seat] with { CountriesConquered = stats[conquest.Seat].CountriesConquered + 1 };
                    break;
                case ParticipantEliminated elimination:
                    stats[elimination.By] = stats[elimination.By] with { Eliminations = stats[elimination.By].Eliminations + 1 };
                    break;
                case CardAwarded award:
                    stats[award.Seat] = stats[award.Seat] with { CardsEarned = stats[award.Seat].CardsEarned + 1 };
                    break;
            }
        }

        return stats;
    }
}
