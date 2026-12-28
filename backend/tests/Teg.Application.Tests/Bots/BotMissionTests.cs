using Teg.Application.Bots;
using Teg.Application.Tests.Support;
using Teg.Application.UseCases;
using Teg.Application.Views;
using Teg.Domain;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Application.Tests.Support.Games;

namespace Teg.Application.Tests.Bots;

/// <summary>
/// The bots and the secret missions (MD7, PV5): a bot never gets the question that a human is asked, because it does not need it, it
/// closes the game inside the very attack that fulfils its mission. That attack is one more action of the turn like any other, so the
/// cap of 60 bot actions per turn has nothing to say about it, and the policy is the one of v1.
/// </summary>
public class BotMissionTests
{
    private readonly InMemoryGameRepository _repository = new();

    private BotTurn NewBotTurn(IBotPolicy? policy = null) =>
        new(_repository, new SubmitAction(_repository, Map), policy ?? new HeuristicBotPolicy(Map), Map);

    private async Task<Guid> GameAt(GameState state) => await _repository.AddAsync(state);

    /// <summary>The bot, ONE conquest short of its mission and with dice that give it the country: its next attack fulfils the mission.</summary>
    private static GameState BotOneConquestShort(ParticipantKind other = ParticipantKind.Human) =>
        MissionScenarios.WithConqueringDice(MissionScenarios.OneConquestShort(ParticipantKind.Bot, other));

    // ---- a bot closes the game inside its attack -------------------------------------------------------------------------------------

    [Fact]
    public async Task MD7_ABotThatFulfilsItsMission_ClosesTheGameInTheSameAttack()
    {
        var position = BotOneConquestShort();
        var bot = position.ActiveSeat;
        var id = await GameAt(position);

        var step = await NewBotTurn().ExecuteAsync(new BotTurnRequest(id));

        Assert.True(step.IsSuccess, step.IsSuccess ? null : step.Error.Message);
        Assert.Equal(new Attack(bot, MissionScenarios.Origin, MissionScenarios.Prey), step.Value.Command); // the heuristic's own pick: it completes Asia
        var saved = _repository.State(id);
        Assert.Equal(GamePhase.Finished, saved.Phase);
        Assert.Equal(bot, saved.Winner);
        Assert.Equal(bot, saved.ClosedBy);
        Assert.Equal(WinReason.SecretObjective, saved.WinReason);
        Assert.Null(saved.Turn.PendingConquest); // nothing left to occupy: the game is over
        Assert.False(saved.Turn.MissionDecisionPending); // and nobody was asked
        Assert.Equal(GameStatus.Finished, step.Value.Game.Status);
        Assert.Equal(bot, step.Value.Game.Winner);
        Assert.Equal(bot, step.Value.Game.ClosedBy);
    }

    [Fact]
    public async Task MD7_TheStepThatClosesTheGame_ShowsTheTableTheConquestAndTheEnd_ButNotTheLatch()
    {
        var position = BotOneConquestShort();
        var bot = position.ActiveSeat;
        var id = await GameAt(position);

        var step = await NewBotTurn().ExecuteAsync(new BotTurnRequest(id));

        Assert.Contains(step.Value.Events, e => e is TerritoryConquered);
        Assert.IsType<GameWon>(step.Value.Events[^1]);
        Assert.Equal(new GameWon(bot, WinReason.SecretObjective, ClosedBy: bot, ByScore: false), step.Value.Events[^1]);
        Assert.DoesNotContain(step.Value.Events, e => e is MissionFulfilled or MissionDecisionMade);
        Assert.Contains(_repository.Stored(id), stored => stored.Event is MissionFulfilled { Seat: var seat } && seat == bot); // the history keeps it, private
        Assert.DoesNotContain(_repository.Stored(id), stored => stored.Event is MissionDecisionMade); // and nobody answered anything
    }

    [Fact]
    public async Task MD7_TheAttackThatFulfilsTheMission_IsNotCutShortByTheCap_ItIsTheLastActionAllowed()
    {
        // 59 actions done: the 60th is still an action of the turn, and it ends the game; no occupation and no EndTurn are left to close.
        var position = BotOneConquestShort();
        var lastAllowed = position with { Turn = position.Turn with { BotActions = HeuristicBotPolicy.DefaultMaxActionsPerTurn - 1 } };
        var id = await GameAt(lastAllowed);

        var step = await NewBotTurn().ExecuteAsync(new BotTurnRequest(id));

        Assert.IsType<Attack>(step.Value.Command);
        Assert.Equal(GamePhase.Finished, _repository.State(id).Phase);
        Assert.Single(_repository.SaveCalls);
    }

    [Fact]
    public async Task MD7_WithACapOfOne_TheClosingAttackNeedsNeitherAnOccupationNorAnEndOfTurn()
    {
        // Contrast with the cap that falls in the middle of an ordinary conquest: there the occupation and EndTurn follow the attack.
        var id = await GameAt(BotOneConquestShort());
        var bot = NewBotTurn(new HeuristicBotPolicy(Map, maxActionsPerTurn: 1));

        var first = await bot.ExecuteAsync(new BotTurnRequest(id));
        var second = await bot.ExecuteAsync(new BotTurnRequest(id));

        Assert.IsType<Attack>(first.Value.Command);
        Assert.Equal(GamePhase.Finished, _repository.State(id).Phase);
        Assert.False(second.IsSuccess); // there is no second action: the game is over
        Assert.Equal(RuleViolations.GameFinished, second.Error.Code);
        Assert.Single(_repository.SaveCalls);
    }

    [Fact]
    public async Task VC3_WhenAHumanAlreadyFulfilledTheirMission_TheBotsCloseLetsTheScoreDecide()
    {
        // The human latched earlier and carried on; their mission is told to nobody. The bot closes: both are candidates, the score picks.
        var position = BotOneConquestShort(other: ParticipantKind.Human);
        var bot = position.ActiveSeat;
        var human = 1 - bot;
        var humanLatched = position with
        {
            Participants = position.Participants.Select(p => p.Seat == human ? p with { MissionFulfilledRound = 1 } : p).ToValueArray(),
        };
        var id = await GameAt(humanLatched);

        var step = await NewBotTurn().ExecuteAsync(new BotTurnRequest(id));

        var won = Assert.IsType<GameWon>(step.Value.Events[^1]);
        Assert.True(won.ByScore);
        Assert.Equal(bot, won.ClosedBy);
        var standings = step.Value.Game.Standings!;
        Assert.True(standings.ByScore);
        Assert.Equal(2, standings.Rows.Count(row => row.Candidate));
        Assert.Equal(step.Value.Game.Winner, standings.Rows.Single(row => row.Status == StandingStatus.Winner).Seat);
    }

    [Fact]
    public async Task PV4_TheGameThatABotClosed_RevealsTheMissionOfTheBotInTheStandings()
    {
        var position = BotOneConquestShort();
        var bot = position.ActiveSeat;
        var id = await GameAt(position);

        var step = await NewBotTurn().ExecuteAsync(new BotTurnRequest(id));

        var row = step.Value.Game.Standings!.Rows.Single(r => r.Seat == bot);
        Assert.Equal(StandingStatus.Winner, row.Status);
        Assert.Equal(new ObjectiveView(ObjectiveKind.Occupation, 3, null), row.Mission);
        Assert.Equal(position.Round, row.MissionFulfilledRound);
        Assert.True(row.Stats.CountriesConquered >= 1);
    }

    // ---- BotTurn on a game that is over ----------------------------------------------------------------------------------------------

    [Fact]
    public async Task PV5_BotTurn_OnAGameThatABotClosedWithItsMission_IsRefusedAsFinished_AndSavesNothing()
    {
        var id = await GameAt(BotOneConquestShort());
        var bot = NewBotTurn();
        Assert.True((await bot.ExecuteAsync(new BotTurnRequest(id))).IsSuccess);
        var over = _repository.State(id);

        var again = await bot.ExecuteAsync(new BotTurnRequest(id));

        Assert.False(again.IsSuccess);
        Assert.Equal(ErrorKind.RuleViolation, again.Error.Kind);
        Assert.Equal(RuleViolations.GameFinished, again.Error.Code);
        Assert.Single(_repository.SaveCalls);
        Assert.Equal(over, _repository.State(id));
    }

    [Fact]
    public async Task PV5_BotTurn_OnAGameThatAHumanClosedWithNoPaso_IsRefusedAsFinished_EvenWhenOnlyBotsAreLeftAround()
    {
        var deciding = MissionScenarios.Deciding(MissionScenarios.OneConquestShort(ParticipantKind.Human, other: ParticipantKind.Bot));
        var closed = Advance(deciding, new DecideAfterMission(deciding.ActiveSeat, KeepPlaying: false));
        var id = await GameAt(closed);

        var step = await NewBotTurn().ExecuteAsync(new BotTurnRequest(id));

        Assert.False(step.IsSuccess);
        Assert.Equal(RuleViolations.GameFinished, step.Error.Code);
        Assert.Empty(_repository.SaveCalls);
        Assert.Equal(closed, _repository.State(id));
    }

    // ---- a bot is never asked --------------------------------------------------------------------------------------------------------

    [Fact]
    public void PV5_ABotOnTheTurn_NeverHasTheDecisionAmongItsLegalMoves_NorAnAnswerToIt()
    {
        var position = BotOneConquestShort();

        var legal = LegalMoves.For(position, Map);

        Assert.False(legal.MissionDecision);
        Assert.DoesNotContain(legal.ToCommands(), command => command is DecideAfterMission);
    }

    [Fact]
    public async Task PV5_ABotThatIsAnsweredTheQuestionAnyway_IsRefused_AndNothingChanges()
    {
        // Whoever sends the answer for a bot (a client that should not) gets the same refusal a human gets with nothing to answer.
        var position = BotOneConquestShort();
        var id = await GameAt(position);
        var forBot = new SubmitActionRequest(id, position.Version, Guid.NewGuid(), new DecideAfterMission(position.ActiveSeat, KeepPlaying: true));

        var answered = await new SubmitAction(_repository, Map).ExecuteAsync(forBot);

        Assert.False(answered.IsSuccess);
        Assert.Equal(RuleViolations.NoMissionDecisionPending, answered.Error.Code);
        Assert.Empty(_repository.SaveCalls);
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    public async Task PV5_InWholeGamesOfBots_NoDecisionIsEverPending_OfferedOrAnswered(int participants)
    {
        foreach (var seed in new long[] { 1, 2 })
        {
            var run = await BotGames.Play(participants, seed, maxSteps: 15_000);

            Assert.True(run.Decisions.Count > 100, $"{participants} participants, seed {seed}: {run.Decisions.Count} decisions");
            Assert.All(run.Decisions, decision =>
            {
                Assert.False(decision.Legal.MissionDecision);
                Assert.False(decision.State.Turn.MissionDecisionPending);
                Assert.IsNotType<DecideAfterMission>(decision.Command);
            });
            Assert.False(run.Final.Turn.MissionDecisionPending);
        }
    }

    [Fact]
    public async Task MD7_InWholeGamesOfTwoBots_SomeGamesEndWhenABotFulfilsItsMission()
    {
        // Seeds 1-20, two bots, default cap: the sweep shows that missions really close games played by bots (it needs at least one).
        var closedByMission = 0;
        for (long seed = 1; seed <= 20; seed++)
        {
            var run = await BotGames.Play(2, seed, maxSteps: 15_000, recordDecisions: false);
            if (run.Finished && run.Final.WinReason == WinReason.SecretObjective)
            {
                closedByMission++;
                Assert.Equal(run.Final.Winner, run.Final.ClosedBy); // two bots: the only latched one is the closer
                Assert.True(run.Final.Participants[run.Final.ClosedBy!.Value].MissionFulfilled);
                Assert.Null(run.Final.Turn.PendingConquest);
            }
        }

        Assert.True(closedByMission > 0, "no game of 20 ended by a mission");
    }

    // ---- the policy of v1 ------------------------------------------------------------------------------------------------------------

    [Fact]
    public void B1_TheHeuristic_StillDecidesFromTheLegalMovesOnly_ItNeverReadsTheMission()
    {
        // The same board with another mission for the bot (or none): the same command. The policy does not look at objectives.
        var position = BotOneConquestShort();
        var bot = position.ActiveSeat;
        var policy = new HeuristicBotPolicy(Map);
        var legal = LegalMoves.For(position, Map);

        var withMission = policy.Next(position, legal);
        var withOtherMission = policy.Next(
            position with { Participants = position.Participants.Select(p => p.Seat == bot ? p with { Objective = new Objective.Occupation(7) } : p).ToValueArray() },
            legal);
        var withoutMission = policy.Next(
            position with { Participants = position.Participants.Select(p => p.Seat == bot ? p with { Objective = Objective.None } : p).ToValueArray() },
            legal);

        Assert.Equal(withMission, withOtherMission);
        Assert.Equal(withMission, withoutMission);
    }
}
