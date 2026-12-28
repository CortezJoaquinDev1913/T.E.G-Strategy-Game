using Teg.Domain.Collections;
using Teg.Domain.State;
using static Teg.Domain.Tests.Support.GameFixtures;

namespace Teg.Domain.Tests.Support;

/// <summary>Builders of the scoring tests: games on the real board where only who owns how many countries, and what they did, matters.</summary>
internal static class ScoringFixtures
{
    /// <summary>
    /// A game in Ataque with <paramref name="active"/> acting where seat N owns <c>counts[N]</c> countries (one army each, in map
    /// order), so the counts must add up to every country of the board. A seat with none is eliminated, as the rules require (R§2).
    /// </summary>
    public static GameState Game(int[] counts, int active = 0, int firstSeat = 0)
    {
        Assert.Equal(RealMap.Territories.Count, counts.Sum());

        var owners = counts.SelectMany((count, seat) => Enumerable.Repeat(seat, count)).ToArray();
        var skeleton = InPlay(counts.Length, GamePhase.Attack, round: 5, activeSeat: active, firstSeat: firstSeat);

        return skeleton with
        {
            Territories = RealMap.Territories.Select((t, index) => new TerritoryState(t.Id, owners[index], Armies: 1)).ToValueArray(),
            Participants = skeleton.Participants.Select(p => p with { Eliminated = counts[p.Seat] == 0 }).ToValueArray(),
        };
    }

    /// <summary>The same game where <paramref name="seat"/> fulfilled their mission in <paramref name="round"/>.</summary>
    public static GameState Latch(GameState state, int seat, int round) =>
        state with
        {
            Participants = state.Participants.Select(p => p.Seat == seat ? p with { MissionFulfilledRound = round } : p).ToValueArray(),
        };
}
