using Teg.Domain.Collections;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Domain.Tests.Support.GameFixtures;
using static Teg.Domain.Tests.Support.ScoringFixtures;

namespace Teg.Domain.Tests.VictoryRules;

/// <summary>
/// SC1-SC5, VC4, R§8: the final score and who wins a game that closes. The score is countries at the end x5 + countries conquered x2
/// + participants eliminated x20 + armies placed x0.5 + cards earned x3, with no bonus for the mission, and the weights are written
/// in one place. The candidates to win are the LIVING participants who fulfilled their mission plus the one who closed the game;
/// one candidate wins, several are compared by score, and a tie goes to more countries at the end, then to the closer, then to the
/// table order. An eliminated participant never competes. Everything is pure: the same state gives the same standings.
/// </summary>
public sealed class ScoringTests
{
    // ---- the weights and the formula (SC-a) ---------------------------------------------------------------------------------------------

    [Fact]
    public void ScoreWeights_AreTheOnesOfTheRules()
    {
        Assert.Equal(5m, ScoreWeights.CountriesAtEnd);
        Assert.Equal(2m, ScoreWeights.CountriesConquered);
        Assert.Equal(20m, ScoreWeights.Eliminations);
        Assert.Equal(0.5m, ScoreWeights.ArmiesPlaced);
        Assert.Equal(3m, ScoreWeights.CardsEarned);
    }

    [Fact]
    public void SCa_TenCountries_FourConquered_OneEliminated_TwentyArmies_ThreeCards_ArePointsNinetySeven()
    {
        var state = WithStats(Game([10, 40]), 0, new ParticipantStats(CountriesConquered: 4, Eliminations: 1, ArmiesPlaced: 20, CardsEarned: 3));

        var score = Scoring.Score(state, 0);

        Assert.Equal(new ScoreBreakdown(CountriesAtEnd: 50m, CountriesConquered: 8m, Eliminations: 20m, ArmiesPlaced: 10m, CardsEarned: 9m), score);
        Assert.Equal(97m, score.Total);
    }

    [Fact]
    public void SC3_TheCountriesAtTheEndAreReadFromTheBoard_NotKeptInAnyCounter()
    {
        var few = Scoring.Score(Game([3, 47]), 0);
        var many = Scoring.Score(Game([20, 30]), 0);

        Assert.Equal(15m, few.CountriesAtEnd);
        Assert.Equal(100m, many.CountriesAtEnd);
        Assert.Equal(0m, Scoring.Score(Game([0, 50]), 0).Total); // an eliminated participant with nothing done scores nothing
    }

    [Fact]
    public void ThereIsNoBonusForTheMission()
    {
        var plain = Game([10, 40]);
        var latched = Latch(plain, 0, round: 3);

        Assert.Equal(Scoring.Score(plain, 0), Scoring.Score(latched, 0));
    }

    // ---- the standings (SC5) --------------------------------------------------------------------------------------------------------------

    [Fact]
    public void SC5_TheStandingsHaveOneRowPerParticipant_BestScoreFirst_WithRanksOneToN()
    {
        var state = WithStats(Game([10, 30, 10]), 2, new ParticipantStats(0, 0, 40, 0)); // seat 2: 50 + 20 = 70, seat 1: 150, seat 0: 50

        var rows = Scoring.Standings(state).Rows;

        Assert.Equal([1, 2, 0], rows.Select(r => r.Seat).ToArray());
        Assert.Equal([1, 2, 3], rows.Select(r => r.Rank).ToArray());
        Assert.Equal([150m, 70m, 50m], rows.Select(r => r.Score.Total).ToArray());
    }

    [Fact]
    public void SC5_EachRowCarriesTheMissionTheStatsTheCountriesAndTheCommonObjective()
    {
        var stats = new ParticipantStats(CountriesConquered: 7, Eliminations: 2, ArmiesPlaced: 31, CardsEarned: 4);
        var state = Game([30, 10, 10, 0]); // four participants: thirty countries are the common objective
        state = state with
        {
            Participants = state.Participants
                .Select(p => p.Seat == 0 ? p with { Objective = new Objective.Occupation(3), MissionFulfilledRound = 5, Stats = stats } : p)
                .ToValueArray(),
        };

        var rows = Scoring.Standings(state).Rows.ToDictionary(r => r.Seat);

        var first = rows[0];
        Assert.Equal(new Objective.Occupation(3), first.Objective);
        Assert.Equal((int?)5, first.MissionFulfilledRound);
        Assert.Equal(stats, first.Stats);
        Assert.Equal(30, first.CountriesAtEnd);
        Assert.True(first.CommonObjectiveMet);
        Assert.False(rows[1].CommonObjectiveMet);
        Assert.Null(rows[1].MissionFulfilledRound);
        Assert.Equal(Objective.None, rows[1].Objective);
        Assert.Equal(Scoring.Score(state, 0), first.Score);
    }

    [Fact]
    public void SC5_TheCommonObjectiveOfTwoOrThreeParticipantsIsAllTheCountries()
    {
        var rows = Scoring.Standings(Game([49, 1])).Rows.ToDictionary(r => r.Seat);

        Assert.False(rows[0].CommonObjectiveMet);
        Assert.True(Scoring.Standings(Game([50, 0])).Rows.Single(r => r.Seat == 0).CommonObjectiveMet);
    }

    [Fact]
    public void SC5_TheCandidates_AreTheLivingParticipantsWithTheMissionPlusTheCloser()
    {
        // Seat 0 closes. Seat 1 is latched and alive, seat 2 is not latched, seat 3 is latched but eliminated.
        var state = Game([20, 15, 15, 0], active: 0);
        state = Latch(Latch(state, 1, round: 4), 3, round: 2);

        var rows = Scoring.Standings(state).Rows.ToDictionary(r => r.Seat);

        Assert.True(rows[0].Candidate); // the closer, without a mission
        Assert.True(rows[1].Candidate);
        Assert.False(rows[2].Candidate);
        Assert.False(rows[3].Candidate); // eliminated: never competes, though its mission stays fulfilled
        Assert.Equal((int?)2, rows[3].MissionFulfilledRound);
    }

    [Fact]
    public void SC5_OnAFinishedGame_TheCloserIsTheOneWhoClosedItAndNotNecessarilyTheWinner()
    {
        var state = Latch(Game([20, 15, 15], active: 0), 1, round: 4) with
        {
            Phase = GamePhase.Finished,
            Winner = 1,
            WinReason = WinReason.CommonObjective,
            ClosedBy = 2,
        };

        var rows = Scoring.Standings(state).Rows.ToDictionary(r => r.Seat);

        Assert.True(rows[2].Candidate); // the closer
        Assert.True(rows[1].Candidate); // latched
        Assert.False(rows[0].Candidate); // the active seat of the state, but not the closer
    }

    [Fact]
    public void SC5_TheRankBreaksATieByCountriesThenTheCloserThenTheTableOrder()
    {
        // Seats 0, 1 and 2 all score 50 with 10 countries each (the rest sits with seat 3): the closer is seat 2, the table starts at seat 1.
        var even = Game([10, 10, 10, 20], active: 2, firstSeat: 1);

        Assert.Equal([3, 2, 1, 0], Scoring.Standings(even).Rows.Select(r => r.Seat).ToArray());

        // Equal score but more countries ranks first: seat 0 has 10 countries (50), seat 1 has 9 and 5 points of armies placed (50).
        var morePlaced = WithStats(Game([10, 9, 31]), 1, new ParticipantStats(0, 0, 10, 0));
        Assert.Equal(Scoring.Score(morePlaced, 0).Total, Scoring.Score(morePlaced, 1).Total);
        Assert.Equal([2, 0, 1], Scoring.Standings(morePlaced).Rows.Select(r => r.Seat).ToArray());
    }

    [Fact]
    public void SC3_TheStandingsArePure_TheSameStateGivesTheSameStandings()
    {
        var state = Latch(WithStats(Game([12, 18, 20]), 1, new ParticipantStats(3, 1, 12, 2)), 1, round: 6);

        Assert.Equal(Scoring.Standings(state), Scoring.Standings(state));
    }

    // ---- who wins when the game closes (VC4, SC-d) --------------------------------------------------------------------------------------

    [Fact]
    public void VC4_ACloserAloneWinsWithoutComparingScores()
    {
        // Seat 1 has far more points but did not fulfil its mission: it is not a candidate.
        var state = Game([10, 40], active: 0);

        var resolution = Scoring.ResolveWinner(state, closedBy: 0);

        Assert.Equal(new WinnerResolution(0, ByScore: false), resolution);
    }

    [Fact]
    public void VC4_ALatchedParticipantWithAHigherScoreBeatsTheCloser_ByScore()
    {
        var state = Latch(Game([10, 40]), 1, round: 4);

        Assert.Equal(new WinnerResolution(1, ByScore: true), Scoring.ResolveWinner(state, closedBy: 0));
    }

    [Fact]
    public void VC4_ALatchedParticipantWithALowerScore_LosesToTheCloser_StillByScore()
    {
        var state = Latch(Game([40, 10]), 1, round: 4);

        Assert.Equal(new WinnerResolution(0, ByScore: true), Scoring.ResolveWinner(state, closedBy: 0));
    }

    [Fact]
    public void VC4_TheCloserWhoFulfilledTheirMissionIsOneCandidateNotTwo()
    {
        var state = Latch(Game([10, 40]), 0, round: 4);

        Assert.Equal(new WinnerResolution(0, ByScore: false), Scoring.ResolveWinner(state, closedBy: 0));
    }

    [Fact]
    public void MDk_AnEliminatedLatchedParticipantNeverCompetes_EvenWithTheHighestScore()
    {
        var state = Game([10, 0, 40]);
        state = WithStats(Latch(state, 1, round: 2), 1, new ParticipantStats(50, 9, 500, 20)); // a huge score, but eliminated

        var resolution = Scoring.ResolveWinner(state with { ActiveSeat = 0 }, closedBy: 0);

        Assert.True(state.Participants[1].Eliminated);
        Assert.Equal(new WinnerResolution(0, ByScore: false), resolution);
    }

    [Fact]
    public void SCd_WithEqualScoresTheOneWithMoreCountriesAtTheEndWins()
    {
        // Seat 0: 10 countries = 50. Seat 1: 9 countries = 45, plus 10 armies placed = 5: 50 as well. Both fulfilled their mission.
        var state = Latch(Latch(WithStats(Game([10, 9, 31]), 1, new ParticipantStats(0, 0, 10, 0)), 0, round: 2), 1, round: 3);

        Assert.Equal(Scoring.Score(state, 0).Total, Scoring.Score(state, 1).Total);
        Assert.Equal(new WinnerResolution(0, ByScore: true), Scoring.ResolveWinner(state, closedBy: 1)); // the closer has FEWER countries
    }

    [Fact]
    public void SCd_WithEqualScoresAndCountries_TheCloserWins_EvenIfAnotherSeatComesFirstAtTheTable()
    {
        var state = Latch(Latch(Game([10, 10, 30]), 0, round: 3), 1, round: 3); // seats 0 and 1 are exactly equal

        Assert.Equal(new WinnerResolution(1, ByScore: true), Scoring.ResolveWinner(state, closedBy: 1));
        Assert.Equal(new WinnerResolution(0, ByScore: true), Scoring.ResolveWinner(state, closedBy: 0));
    }

    [Fact]
    public void SCd_WithEverythingEqualAndTheCloserOutOfTheTie_TheTableOrderDecides()
    {
        // Seat 2 closes with fewer points; seats 0 and 1 are latched and equal. The table starts at seat 1, so seat 1 comes before seat 0.
        var state = Latch(Latch(Game([20, 20, 10], active: 2, firstSeat: 1), 0, round: 3), 1, round: 3);

        Assert.Equal(new WinnerResolution(1, ByScore: true), Scoring.ResolveWinner(state, closedBy: 2));
        Assert.Equal(new WinnerResolution(0, ByScore: true), Scoring.ResolveWinner(state with { FirstSeat = 0 }, closedBy: 2));
    }

    [Fact]
    public void VC4_TheResolutionIsDeterministic()
    {
        var state = Latch(Latch(WithStats(Game([12, 18, 20]), 1, new ParticipantStats(3, 1, 12, 2)), 1, round: 6), 2, round: 7);

        Assert.Equal(Scoring.ResolveWinner(state, 0), Scoring.ResolveWinner(state, 0));
    }
}
