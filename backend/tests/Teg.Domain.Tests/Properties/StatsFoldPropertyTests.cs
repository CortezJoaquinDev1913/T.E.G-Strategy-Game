using FsCheck.Xunit;
using Teg.Domain.Events;
using Teg.Domain.State;
using Teg.Domain.Tests.Support;
using static Teg.Domain.Tests.Support.GameFixtures;

namespace Teg.Domain.Tests.Properties;

/// <summary>
/// SC1, SC-e, SC4: over whole random games of 2, 3 and 4 participants (the seeded policy of <see cref="Playout"/>, one seat playing to
/// win now and then so that eliminations happen), the counters of every participant are, after EVERY command, exactly the fold of
/// all the events emitted so far (<see cref="StatsOracle"/>), and the same seed with the same commands gives identical counters.
/// </summary>
public sealed class StatsFoldPropertyTests
{
    private const int Cap = 700;

    private sealed class Totals
    {
        public int Steps;
        public int Conquered;
        public int Eliminations;
        public int Armies;
        public int Cards;
    }

    /// <summary>Plays a game checking, after every command, that the counters equal the fold of the events; the counters of the end.</summary>
    private static ParticipantStats[] PlayAndCheck(GameState start, long choiceSeed, int? conqueror, Totals totals)
    {
        var events = new List<GameEvent>();
        var last = start;

        foreach (var step in Playout.Run(start, choiceSeed, Cap, conqueror: conqueror))
        {
            events.AddRange(step.After.Events);
            var expected = StatsOracle.Fold(start.Participants.Count, events);

            Assert.Equal(expected, step.After.State.Participants.Select(p => p.Stats).ToArray());
            totals.Steps++;
            last = step.After.State;
        }

        var final = last.Participants.Select(p => p.Stats).ToArray();
        totals.Conquered += final.Sum(s => s.CountriesConquered);
        totals.Eliminations += final.Sum(s => s.Eliminations);
        totals.Armies += final.Sum(s => s.ArmiesPlaced);
        totals.Cards += final.Sum(s => s.CardsEarned);

        return final;
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    public void SC1_TheCountersOfEveryParticipant_AreTheFoldOfTheEventsOfTheGame_AfterEveryCommand(int participants)
    {
        var totals = new Totals();

        for (var seed = 1L; seed <= 4; seed++)
        {
            PlayAndCheck(Deal(participants, seed), choiceSeed: seed * 7919, conqueror: null, totals);
        }

        for (var seed = 1L; seed <= 16; seed++) // one seat plays to win, so that eliminations happen
        {
            PlayAndCheck(Deal(participants, seed), choiceSeed: seed * 104729, conqueror: (int)(seed % participants), totals);
        }

        // Not vacuous: the games placed armies, earned cards, conquered countries and eliminated participants.
        Assert.True(totals.Steps > 1000, $"{totals.Steps} commands.");
        Assert.True(totals.Armies > 100, $"{totals.Armies} armies placed.");
        Assert.True(totals.Conquered > 20, $"{totals.Conquered} countries conquered.");
        Assert.True(totals.Cards > 3, $"{totals.Cards} cards earned.");
        Assert.True(totals.Eliminations > 0, $"{totals.Eliminations} eliminations.");
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    public void SCe_TheSameSeedAndTheSameCommands_GiveIdenticalCounters(int participants)
    {
        var totals = new Totals();

        var first = PlayAndCheck(Deal(participants, seed: 9), choiceSeed: 31, conqueror: null, totals);
        var again = PlayAndCheck(Deal(participants, seed: 9), choiceSeed: 31, conqueror: null, totals);

        Assert.Equal(first, again);
        Assert.Contains(first, stats => stats != ParticipantStats.Zero); // the comparison is between real counters
    }

    [Property(MaxTest = 10)]
    public bool AnyRandomGame_HasCountersThatAreTheFoldOfItsEvents(long dealSeed, long choiceSeed, byte participantsPick, bool conquering)
    {
        var participants = 2 + participantsPick % 3;
        var totals = new Totals();

        PlayAndCheck(
            Deal(participants, dealSeed),
            choiceSeed,
            conqueror: conquering ? (int)(((dealSeed % participants) + participants) % participants) : null,
            totals);

        return totals.Steps > 0; // the equality is asserted inside
    }
}
