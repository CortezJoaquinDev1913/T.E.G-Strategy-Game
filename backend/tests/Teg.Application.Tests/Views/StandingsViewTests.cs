using Teg.Application.Tests.Support;
using Teg.Application.Views;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Application.Tests.Support.Games;

namespace Teg.Application.Tests.Views;

/// <summary>
/// The final standings of a game (PV4, SC5): none while the game is on, and when it is over everything the table is owed, the missions
/// revealed, the stats with what each is worth, the total, the rank, and the weights the points were computed with.
/// </summary>
public class StandingsViewTests
{
    private const int HeroCountries = 10;

    /// <summary>
    /// A finished two-participant game of hand-set numbers: the hero owns 10 countries, has conquered 4 of them along the game, eliminated
    /// somebody, placed 20 armies and earned 3 cards (10x5 + 4x2 + 1x20 + 20x0.5 + 3x3 = 97), fulfilled their mission in round 3 and closed
    /// the game with it. The other seat owns the rest of the board (more points, but no mission: not a candidate).
    /// </summary>
    private static GameState Finished(Func<Participant, Participant>? hero = null, Func<Participant, Participant>? other = null)
    {
        var position = Position(GamePhase.Attack, restArmies: 1, [.. Map.Territories.Take(HeroCountries).Select(t => (t.Id, 1))]);
        var heroSeat = position.ActiveSeat;
        hero ??= p => p;
        other ??= p => p;

        return position with
        {
            Phase = GamePhase.Finished,
            Winner = heroSeat,
            WinReason = WinReason.SecretObjective,
            ClosedBy = heroSeat,
            Turn = TurnContext.None,
            Participants = position.Participants
                .Select(p => p.Seat == heroSeat
                    ? hero(p with { Stats = new ParticipantStats(4, 1, 20, 3), MissionFulfilledRound = 3 })
                    : other(p with { Stats = new ParticipantStats(0, 0, 10, 0) }))
                .ToValueArray(),
        };
    }

    private static GameView ViewOf(GameState state) => GameView.From(Guid.Empty, state);

    // ---- PV4: only when the game is over ---------------------------------------------------------------------------------------------

    [Fact]
    public void PV4_WhileTheGameIsOn_ThereAreNoStandings_AndNobodyClosedIt()
    {
        var dealt = Deal(5, H, H);
        var attacking = FinishInitialPlacement(dealt);
        var latched = attacking with
        {
            Participants = attacking.Participants.Select(p => p with { MissionFulfilledRound = 1 }).ToValueArray(),
            Turn = attacking.Turn with { MissionDecisionPending = true },
        };

        foreach (var state in new[] { dealt, attacking, latched })
        {
            var view = ViewOf(state);

            Assert.Equal(GameStatus.Active, view.Status);
            Assert.Null(view.Standings);
            Assert.Null(view.ClosedBy);
        }
    }

    [Fact]
    public void PV4_AFinishedGame_ShowsWhoClosedIt_AndHowTheGameEnded()
    {
        var view = ViewOf(Finished());

        Assert.Equal(GameStatus.Finished, view.Status);
        Assert.Equal(view.Winner, view.ClosedBy);
        Assert.Equal(WinReason.SecretObjective, view.WinReason);
        Assert.NotNull(view.Standings);
        Assert.Null(view.ActivePrivate);
    }

    [Fact]
    public void PV4_TheCloserAndTheWinner_CanBeDifferentSeats()
    {
        var state = Finished();
        var other = 1 - state.ActiveSeat;
        var winsByScore = state with { Winner = other, ClosedBy = state.ActiveSeat };

        var view = ViewOf(winsByScore);

        Assert.Equal(other, view.Winner);
        Assert.Equal(state.ActiveSeat, view.ClosedBy);
        Assert.Equal(StandingStatus.Winner, view.Standings!.Rows.Single(row => row.Seat == other).Status);
        Assert.Equal(StandingStatus.Alive, view.Standings.Rows.Single(row => row.Seat == state.ActiveSeat).Status);
    }

    // ---- SC5: what the standings say -----------------------------------------------------------------------------------------------

    [Fact]
    public void SC5_EveryParticipantHasARow_BestScoreFirst_WithTheirRank()
    {
        var state = Finished();
        var hero = state.ActiveSeat;
        var other = 1 - hero;

        var standings = ViewOf(state).Standings!;

        Assert.Equal([other, hero], standings.Rows.Select(row => row.Seat)); // 205 points beat 97, the mission bonus does not exist
        Assert.Equal([1, 2], standings.Rows.Select(row => row.Rank));
    }

    [Fact]
    public void SC5_TheHeroRow_ShowsTheStatsTheirPoints_TheTotal_AndTheMission()
    {
        var state = Finished();
        var hero = state.ActiveSeat;

        var row = ViewOf(state).Standings!.Rows.Single(r => r.Seat == hero);

        Assert.Equal(StandingStatus.Winner, row.Status);
        Assert.True(row.Candidate);
        Assert.Equal(HeroCountries, row.CountriesAtEnd);
        Assert.Equal(new StatsView(CountriesConquered: 4, Eliminations: 1, ArmiesPlaced: 20, CardsEarned: 3), row.Stats);
        Assert.Equal(
            new ScorePointsView(CountriesAtEnd: 50m, CountriesConquered: 8m, Eliminations: 20m, ArmiesPlaced: 10m, CardsEarned: 9m, Total: 97m),
            row.Points);
        Assert.Equal(MissionScenarios.ObjectiveShown(state.Participants[hero].Objective), row.Mission);
        Assert.Equal(3, row.MissionFulfilledRound);
        Assert.False(row.CommonObjectiveMet);
    }

    [Fact]
    public void SC5_TheRowOfWhoDidNotFulfilTheirMission_RevealsItAnyway_WithNoRound()
    {
        var state = Finished();
        var other = 1 - state.ActiveSeat;

        var row = ViewOf(state).Standings!.Rows.Single(r => r.Seat == other);

        Assert.Equal(StandingStatus.Alive, row.Status);
        Assert.False(row.Candidate);
        Assert.Equal(Map.Territories.Count - HeroCountries, row.CountriesAtEnd);
        Assert.Equal(new StatsView(0, 0, 10, 0), row.Stats);
        Assert.Equal(5m * (Map.Territories.Count - HeroCountries) + 5m, row.Points.Total); // 40 countries x5 + 10 armies x0.5
        Assert.Equal(MissionScenarios.ObjectiveShown(state.Participants[other].Objective), row.Mission);
        Assert.NotEqual(ObjectiveKind.None, row.Mission.Kind); // dealt missions are shown, not hidden behind a "none"
        Assert.Null(row.MissionFulfilledRound);
    }

    [Fact]
    public void SC5_TheWeightsOfThePoints_ComeFromScoreWeights_SoTheScreenNeverRepeatsThem()
    {
        var weights = ViewOf(Finished()).Standings!.Weights;

        Assert.Equal(
            new ScoreWeightsView(ScoreWeights.CountriesAtEnd, ScoreWeights.CountriesConquered, ScoreWeights.Eliminations, ScoreWeights.ArmiesPlaced, ScoreWeights.CardsEarned),
            weights);
        Assert.Equal(new ScoreWeightsView(5m, 2m, 20m, 0.5m, 3m), weights);
    }

    [Fact]
    public void SC5_AnEliminatedParticipant_IsShownAsEliminated_AndIsNotACandidateWhateverTheirMission()
    {
        var state = Finished(other: p => p with { Eliminated = true, MissionFulfilledRound = 2 });
        var other = 1 - state.ActiveSeat;

        var row = ViewOf(state).Standings!.Rows.Single(r => r.Seat == other);

        Assert.Equal(StandingStatus.Eliminated, row.Status);
        Assert.False(row.Candidate);
        Assert.Equal(2, row.MissionFulfilledRound); // the latch is still told: it is the status that says they did not compete
    }

    [Fact]
    public void SC5_WhenSeveralCandidatesCompeted_TheScoreDecidedTheGame()
    {
        var alone = ViewOf(Finished()).Standings!;
        var bothLatched = ViewOf(Finished(other: p => p with { MissionFulfilledRound = 2 })).Standings!;

        Assert.False(alone.ByScore);
        Assert.True(bothLatched.ByScore);
    }

    [Fact]
    public void SC5_TheCommonObjective_IsReachedByWhoOwnsTheWholeBoard()
    {
        var all = Position(GamePhase.Attack, restArmies: 1, [.. Map.Territories.Select(t => (t.Id, 1))]);
        var winner = all.ActiveSeat;
        var state = all with { Phase = GamePhase.Finished, Winner = winner, WinReason = WinReason.CommonObjective, ClosedBy = winner, Turn = TurnContext.None };

        var rows = ViewOf(state).Standings!.Rows;

        Assert.True(rows.Single(r => r.Seat == winner).CommonObjectiveMet);
        Assert.False(rows.Single(r => r.Seat != winner).CommonObjectiveMet);
    }

    // ---- PS-a: a game saved before the missions ------------------------------------------------------------------------------------

    [Fact]
    public void PSa_ALegacyFinishedGame_ShowsZerosAndNoMissions_AndTheCloserIsTheWinner()
    {
        var position = Position(GamePhase.Attack, restArmies: 1, [.. Map.Territories.Take(HeroCountries).Select(t => (t.Id, 1))]);
        var winner = position.ActiveSeat;
        var legacy = position with
        {
            Phase = GamePhase.Finished,
            Winner = winner,
            WinReason = WinReason.CommonObjective,
            ClosedBy = null, // saved before the closer was recorded
            Turn = TurnContext.None,
            Participants = position.Participants.Select(p => p with { Objective = Objective.None, Stats = ParticipantStats.Zero, MissionFulfilledRound = null }).ToValueArray(),
        };

        var view = ViewOf(legacy);

        Assert.Equal(winner, view.ClosedBy);
        var rows = view.Standings!.Rows;
        Assert.All(rows, row =>
        {
            Assert.Equal(new StatsView(0, 0, 0, 0), row.Stats);
            Assert.Equal(new ObjectiveView(ObjectiveKind.None, null, null), row.Mission);
            Assert.Null(row.MissionFulfilledRound);
            Assert.Equal(row.Points.CountriesAtEnd, row.Points.Total); // only the countries on the board are worth anything
        });
        Assert.Equal(StandingStatus.Winner, rows.Single(r => r.Seat == winner).Status);
        Assert.False(view.Standings.ByScore);
    }

    // ---- the standings of a game played with the real engine agree with the domain ---------------------------------------------------

    [Fact]
    public void PV4_AGameThatTheHeroClosesWithNoPaso_ShowsTheStandingsTheDomainComputes()
    {
        var deciding = MissionScenarios.Deciding(MissionScenarios.OneConquestShort(ParticipantKind.Human));
        var hero = deciding.ActiveSeat;
        var closed = Advance(deciding, new DecideAfterMission(hero, KeepPlaying: false));

        var view = ViewOf(closed);

        var expected = Scoring.Standings(closed);
        Assert.Equal(hero, view.Winner);
        Assert.Equal(hero, view.ClosedBy);
        Assert.Equal(WinReason.SecretObjective, view.WinReason);
        Assert.Equal(expected.Rows.Select(row => row.Seat), view.Standings!.Rows.Select(row => row.Seat));
        Assert.Equal(expected.Rows.Select(row => row.Score.Total), view.Standings.Rows.Select(row => row.Points.Total));
        var heroRow = view.Standings.Rows.Single(r => r.Seat == hero);
        Assert.Equal(closed.Participants[hero].MissionFulfilledRound, heroRow.MissionFulfilledRound);
        Assert.NotNull(heroRow.MissionFulfilledRound);
        Assert.Equal(new ObjectiveView(ObjectiveKind.Occupation, 3, null), heroRow.Mission);
        Assert.True(heroRow.Stats.CountriesConquered >= 1); // the conquest of the mission itself
    }
}
