using FsCheck.Xunit;
using Teg.Domain.Collections;
using Teg.Domain.Rng;
using Teg.Domain.Rules;
using Teg.Domain.State;
using Teg.Domain.Tests.Support;
using static Teg.Domain.Tests.Support.GameFixtures;
using static Teg.Domain.Tests.Support.ScoringFixtures;

namespace Teg.Domain.Tests.Properties;

/// <summary>
/// SC3, SC4, VC4: properties of the score and of the winner, over invented tables and over the states of whole random games.
/// Whatever the Scene: the winner is always a candidate (a LIVING participant who fulfilled their mission, or the closer), who has the
/// best score among the candidates; the answer is deterministic and does not depend on how the participants are listed; more points
/// never hurt (the winner who earns more still wins) and points of a participant who is no candidate change nothing; the standings are
/// ranked by score, with every country of the board in exactly one row. Over real games the counters only ever grow.
/// </summary>
public sealed class ScoringPropertyTests
{
    private sealed record Scene(GameState State, int Closer);

    /// <summary>An invented Scene: 2 to 4 participants sharing the 50 countries (some may own none: eliminated), random stats and missions.</summary>
    private static Scene RandomTable(long seed)
    {
        var choices = new SeededRng(seed);
        var participants = 2 + choices.NextInt(3);

        // Cut the board into `participants` pieces, any of which may be empty, but not all of them.
        var cuts = Enumerable.Range(0, participants - 1).Select(_ => choices.NextInt(RealMap.Territories.Count + 1)).Order().ToArray();
        int[] counts = [.. cuts.Prepend(0).Zip(cuts.Append(RealMap.Territories.Count), (from, to) => to - from)];
        var living = Enumerable.Range(0, participants).Where(seat => counts[seat] > 0).ToArray();
        var closer = living[choices.NextInt(living.Length)];

        var state = Game(counts, active: closer, firstSeat: choices.NextInt(participants));
        state = state with
        {
            Participants = state.Participants
                .Select(p => p with
                {
                    MissionFulfilledRound = choices.NextInt(3) == 0 ? 1 + choices.NextInt(20) : null,
                    Stats = new ParticipantStats(choices.NextInt(40), choices.NextInt(4), choices.NextInt(300), choices.NextInt(15)),
                })
                .ToValueArray(),
        };

        return new Scene(state, closer);
    }

    private static int[] CandidatesOf(Scene Scene) =>
        [.. Scene.State.Participants.Where(p => !p.Eliminated && (p.MissionFulfilled || p.Seat == Scene.Closer)).Select(p => p.Seat)];

    private static GameState WithMoreArmiesPlaced(GameState state, int seat, int more) =>
        state with
        {
            Participants = state.Participants
                .Select(p => p.Seat == seat ? p with { Stats = p.Stats with { ArmiesPlaced = p.Stats.ArmiesPlaced + more } } : p)
                .ToValueArray(),
        };

    [Property(MaxTest = 300)]
    public bool TheWinnerIsACandidateWithTheBestScore_AndByScoreMeansMoreThanOneCandidate(long seed)
    {
        var Scene = RandomTable(seed);
        var candidates = CandidatesOf(Scene);

        var resolution = Scoring.ResolveWinner(Scene.State, Scene.Closer);
        var best = candidates.Max(seat => Scoring.Score(Scene.State, seat).Total);

        return candidates.Contains(resolution.Winner)
            && Scoring.Score(Scene.State, resolution.Winner).Total == best
            && resolution.ByScore == candidates.Length > 1
            && !Scene.State.Participants[resolution.Winner].Eliminated;
    }

    [Property(MaxTest = 300)]
    public bool TheResolutionIsDeterministic_AndTheStandingsAgreeWithIt(long seed)
    {
        var Scene = RandomTable(seed);
        var closed = Scene.State with { ClosedBy = Scene.Closer };

        var winner = Scoring.ResolveWinner(closed, Scene.Closer);
        var rows = Scoring.Standings(closed).Rows;
        var candidates = CandidatesOf(Scene);

        return winner == Scoring.ResolveWinner(closed, Scene.Closer)
            && Scoring.Standings(closed) == Scoring.Standings(closed)
            && rows.Where(r => r.Candidate).Select(r => r.Seat).Order().SequenceEqual(candidates.Order())
            && rows.Where(r => r.Candidate).MinBy(r => r.Rank)!.Seat == winner.Winner; // the best-ranked candidate is the winner
    }

    [Property(MaxTest = 300)]
    public bool TheStandingsAreRankedByScore_AndEveryCountryIsInOneRow(long seed)
    {
        var Scene = RandomTable(seed);

        var rows = Scoring.Standings(Scene.State).Rows;

        return rows.Select(r => r.Rank).SequenceEqual(Enumerable.Range(1, rows.Count))
            && rows.Select(r => r.Score.Total).SequenceEqual(rows.Select(r => r.Score.Total).OrderByDescending(total => total))
            && rows.Sum(r => r.CountriesAtEnd) == RealMap.Territories.Count
            && rows.Select(r => r.Seat).Order().SequenceEqual(Enumerable.Range(0, Scene.State.Participants.Count))
            && rows.All(r => r.Score.Total == r.Score.CountriesAtEnd + r.Score.CountriesConquered + r.Score.Eliminations + r.Score.ArmiesPlaced + r.Score.CardsEarned);
    }

    [Property(MaxTest = 300)]
    public bool MorePointsNeverHurt_TheWinnerWhoEarnsMoreStillWins_AndANonCandidateChangesNothing(long seed, byte more)
    {
        var Scene = RandomTable(seed);
        var winner = Scoring.ResolveWinner(Scene.State, Scene.Closer).Winner;

        var winnerImproved = WithMoreArmiesPlaced(Scene.State, winner, more);
        var nonCandidates = Scene.State.Participants.Select(p => p.Seat).Except(CandidatesOf(Scene)).ToArray();
        var outsiderImproved = nonCandidates.Aggregate(Scene.State, (state, seat) => WithMoreArmiesPlaced(state, seat, more));

        return Scoring.ResolveWinner(winnerImproved, Scene.Closer).Winner == winner
            && Scoring.Score(winnerImproved, winner).Total >= Scoring.Score(Scene.State, winner).Total
            && Scoring.ResolveWinner(outsiderImproved, Scene.Closer) == Scoring.ResolveWinner(Scene.State, Scene.Closer);
    }

    [Property(MaxTest = 300)]
    public bool TheWinnerDoesNotDependOnTheOrderOfTheParticipantsInTheCandidateList_ButOnlyOnTheRules(long seed)
    {
        var Scene = RandomTable(seed);
        var candidates = CandidatesOf(Scene);

        // Whoever the rules rank first among the candidates (score, countries, closer, Scene order) is the winner: written out again here.
        var expected = candidates
            .OrderByDescending(seat => Scoring.Score(Scene.State, seat).Total)
            .ThenByDescending(seat => Scene.State.Territories.Count(t => t.Owner == seat))
            .ThenByDescending(seat => seat == Scene.Closer)
            .ThenBy(Scene.State.TablePosition)
            .First();

        return Scoring.ResolveWinner(Scene.State, Scene.Closer).Winner == expected;
    }

    // ---- over whole games -------------------------------------------------------------------------------------------------------

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    public void OverWholeRandomGames_TheCountersOnlyGrow_AndTheStandingsAreCoherentAfterEveryCommand(int participants)
    {
        var steps = 0;

        for (var seed = 1L; seed <= 6; seed++)
        {
            var start = Deal(participants, seed);

            foreach (var step in Playout.Run(start, seed * 7919, maxCommands: 500, conqueror: (int)(seed % participants)))
            {
                steps++;
                AssertTheCountersOnlyGrow(step.Before, step.After.State);
                AssertTheStandings(step.After.State);
            }
        }

        Assert.True(steps > 1500, $"Only {steps} commands were played.");
    }

    private static void AssertTheCountersOnlyGrow(GameState before, GameState after)
    {
        foreach (var participant in before.Participants)
        {
            var (was, now) = (participant.Stats, after.Participants[participant.Seat].Stats);

            Assert.True(now.CountriesConquered >= was.CountriesConquered);
            Assert.True(now.Eliminations >= was.Eliminations);
            Assert.True(now.ArmiesPlaced >= was.ArmiesPlaced);
            Assert.True(now.CardsEarned >= was.CardsEarned);

            var beforeScore = Scoring.Score(before, participant.Seat);
            var afterScore = Scoring.Score(after, participant.Seat);
            Assert.True(afterScore.CountriesConquered + afterScore.Eliminations + afterScore.ArmiesPlaced + afterScore.CardsEarned
                >= beforeScore.CountriesConquered + beforeScore.Eliminations + beforeScore.ArmiesPlaced + beforeScore.CardsEarned);
        }
    }

    private static void AssertTheStandings(GameState state)
    {
        var rows = Scoring.Standings(state).Rows;

        Assert.Equal(state.Participants.Count, rows.Count);
        Assert.Equal(RealMap.Territories.Count, rows.Sum(r => r.CountriesAtEnd));
        Assert.Equal(rows.Select(r => r.Score.Total).OrderByDescending(total => total), rows.Select(r => r.Score.Total));
        Assert.All(rows.Where(r => r.Candidate), r => Assert.False(state.Participants[r.Seat].Eliminated));

        if (state.Phase == GamePhase.Finished)
        {
            var winner = rows.Single(r => r.Seat == state.Winner);
            Assert.True(winner.Candidate); // the winner is always a candidate
            Assert.Equal(rows.Where(r => r.Candidate).Max(r => r.Score.Total), winner.Score.Total);
        }
    }
}
