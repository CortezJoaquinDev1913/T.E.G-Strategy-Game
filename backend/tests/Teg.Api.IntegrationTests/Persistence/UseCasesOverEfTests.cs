using System.Text.Json;
using Teg.Api.IntegrationTests.Support;
using Teg.Application;
using Teg.Application.Bots;
using Teg.Application.Ports;
using Teg.Application.UseCases;
using Teg.Application.Views;
using Teg.Domain;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.Rules;
using Teg.Domain.State;
using Teg.Infrastructure.Persistence;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// The Application's own use cases (<c>CreateGame</c>, <c>SubmitAction</c>, <c>BotTurn</c>, the queries) running over the REAL repository:
/// the same behavioural contract the Application tests check against the in-memory fake (stale, duplicate, rule violation, success), plus
/// what only a database can show: every step is taken over a brand new context (a restart in the middle of a game), a bot turn resumes
/// where it stopped, and two requests at once resolve to one winner.
/// </summary>
[Collection(PostgresUseCasesCollection.Name)]
public class UseCasesOverEfTests(PostgresFixture postgres) : DatabaseTest(postgres)
{
    private sealed class FixedSeeds(long seed) : ISeedSource
    {
        public long NextSeed() => seed;
    }

    /// <summary>The use cases over a repository of their own: a fresh one per step is what a new request (or a restarted process) gets.</summary>
    private sealed record Kit(
        EfGameRepository Games, CreateGame Create, SubmitAction Submit, BotTurn Bot, GetGame Get, GetHistory History, ListGames List);

    private static readonly HeuristicBotPolicy Policy = new(Map);

    private Kit NewKit(long seed = 7)
    {
        var games = NewRepository();
        var submit = new SubmitAction(games, Map);

        return new Kit(games, new CreateGame(games, new FixedSeeds(seed), Map), submit, new BotTurn(games, submit, Policy, Map), new GetGame(games), new GetHistory(games), new ListGames(games));
    }

    private static T Value<T>(Result<T, UseCaseError> result)
    {
        Assert.True(result.IsSuccess, result.IsSuccess ? null : $"{result.Error.Code}: {result.Error.Message}");

        return result.Value;
    }

    private async Task<Guid> Create(long seed, params ParticipantKind[] kinds) =>
        Value(await NewKit().Create.ExecuteAsync(new CreateGameRequest(Table(kinds), seed))).Id;

    private static string Json<T>(T value) => JsonSerializer.Serialize(value);

    // ---- A1: create ---------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A1_ACreatedGame_IsStoredWithItsSeed_AndComesBackTheSameFromAFreshContext()
    {
        var created = Value(await NewKit().Create.ExecuteAsync(new CreateGameRequest(Table(H, B, H), Seed: 12345)));

        var loaded = Value(await NewKit().Get.ExecuteAsync(created.Id));

        Assert.Equal(Json(created), Json(loaded));
        Assert.Equal(12345L, await ScalarAsync<long>("SELECT rng_seed FROM games WHERE id = @id", ("id", created.Id)));
        Assert.Equal(3L, await ScalarAsync<long>("SELECT count(*) FROM participants WHERE game_id = @id", ("id", created.Id)));
        Assert.Equal(50L, await ScalarAsync<long>("SELECT count(*) FROM game_territories WHERE game_id = @id", ("id", created.Id)));
    }

    [Fact]
    public async Task A1_TheSeedSourceProvidesTheSeedWhenTheRequestHasNone()
    {
        var id = Value(await NewKit(seed: 999).Create.ExecuteAsync(new CreateGameRequest(Table(H, H)))).Id;

        Assert.Equal(999L, await ScalarAsync<long>("SELECT rng_seed FROM games WHERE id = @id", ("id", id)));
    }

    [Theory]
    [InlineData(1, "INVALID_PARTICIPANT_COUNT")]
    [InlineData(5, "INVALID_PARTICIPANT_COUNT")]
    public async Task A1_AnInvalidTable_IsAValidationError_AndSavesNothing(int participants, string code)
    {
        var result = await NewKit().Create.ExecuteAsync(new CreateGameRequest(Table(Enumerable.Repeat(H, participants).ToArray())));

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorKind.Validation, result.Error.Kind);
        Assert.Equal(code, result.Error.Code);
        Assert.Equal(0L, await ScalarAsync<long>("SELECT count(*) FROM games"));
    }

    [Fact]
    public async Task A1_AGameOfOnlyBots_IsAValidationError_AndSavesNothing()
    {
        var result = await NewKit().Create.ExecuteAsync(new CreateGameRequest(Table(B, B)));

        Assert.Equal(ErrorKind.Validation, result.Error.Kind);
        Assert.Equal(0L, await ScalarAsync<long>("SELECT count(*) FROM games"));
    }

    // ---- A2/A4: submit ------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A2_AnAcceptedAction_IsSavedWithItsEventsAndItsId_AndTheNextContextSeesIt()
    {
        var id = await Create(7, H, H, H);
        var kit = NewKit();
        var start = (await kit.Games.FindAsync(id))!;
        var command = WholePool(start);
        var commandId = Guid.NewGuid();

        var result = Value(await kit.Submit.ExecuteAsync(new SubmitActionRequest(id, 0, commandId, command)));

        Assert.Equal(1, result.Game.Version);
        var reloaded = Value(await NewKit().Get.ExecuteAsync(id));
        Assert.Equal(Json(result.Game), Json(reloaded));
        Assert.True(await NewRepository().CommandAppliedAsync(id, commandId));
        Assert.Equal(1L, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", id)));
        Assert.Equal((long)result.Events.Count, await ScalarAsync<long>("SELECT count(*) FROM game_events WHERE game_id = @id", ("id", id)));
    }

    [Theory]
    [InlineData(5)]
    [InlineData(1)]
    [InlineData(-1)]
    public async Task A2_AStaleExpectedVersion_IsA409Conflict_AndNothingChanges(int expectedVersion)
    {
        var id = await Create(7, H, H, H);
        var start = (await NewRepository().FindAsync(id))!;
        var before = await SnapshotAsync(id);

        var result = await NewKit().Submit.ExecuteAsync(new SubmitActionRequest(id, expectedVersion, Guid.NewGuid(), WholePool(start)));

        Assert.Equal(ErrorKind.VersionConflict, result.Error.Kind);
        Assert.Equal(ErrorCodes.VersionConflict, result.Error.Type);
        Assert.Equal(before, await SnapshotAsync(id));
    }

    [Theory]
    [InlineData(1)] // the version the game has now
    [InlineData(0)] // the version it was made against: still a repeat
    public async Task A2_ARepeatedCommandId_IsAlreadyApplied_AndNothingChangesAgain(int expectedVersion)
    {
        var id = await Create(7, H, H, H);
        var start = (await NewRepository().FindAsync(id))!;
        var commandId = Guid.NewGuid();
        Value(await NewKit().Submit.ExecuteAsync(new SubmitActionRequest(id, 0, commandId, WholePool(start))));
        var before = await SnapshotAsync(id);

        var again = await NewKit().Submit.ExecuteAsync(new SubmitActionRequest(id, expectedVersion, commandId, WholePool(start)));

        Assert.Equal(ErrorKind.AlreadyApplied, again.Error.Kind);
        Assert.Equal(ErrorCodes.AlreadyApplied, again.Error.Type);
        Assert.Equal(before, await SnapshotAsync(id));
    }

    [Fact]
    public async Task A4_ARuleViolation_CarriesTheEngineCode_NothingIsSaved_AndTheIdIsNotBurned()
    {
        var id = await Create(7, H, H, H);
        var start = (await NewRepository().FindAsync(id))!;
        var commandId = Guid.NewGuid();
        var wrongSeat = ((PlaceInitialArmies)WholePool(start)) with { Seat = (start.ActiveSeat + 1) % 3 };
        var before = await SnapshotAsync(id);

        var result = await NewKit().Submit.ExecuteAsync(new SubmitActionRequest(id, 0, commandId, wrongSeat));

        Assert.Equal(ErrorKind.RuleViolation, result.Error.Kind);
        Assert.Equal(RuleViolations.NotActiveParticipant, result.Error.Code);
        Assert.Equal(before, await SnapshotAsync(id));

        Value(await NewKit().Submit.ExecuteAsync(new SubmitActionRequest(id, 0, commandId, WholePool(start)))); // the same id, corrected
    }

    [Fact]
    public async Task A4_AnUnknownGame_IsNotFound()
    {
        var result = await NewKit().Submit.ExecuteAsync(new SubmitActionRequest(Guid.NewGuid(), 0, Guid.NewGuid(), new EndTurn(0)));

        Assert.Equal(ErrorKind.NotFound, result.Error.Kind);
        Assert.Equal(0L, await ScalarAsync<long>("SELECT count(*) FROM game_commands"));
    }

    [Fact]
    public async Task A3_AFinishedGame_RejectsEveryAction_WithGameFinished_AndNothingChanges()
    {
        var finished = DealHumans(1, 3) with { Phase = GamePhase.Finished, Winner = 1, WinReason = WinReason.Elimination, ClosedBy = 1 };
        var id = await NewRepository().AddAsync(finished);
        var before = await SnapshotAsync(id);

        var result = await NewKit().Submit.ExecuteAsync(new SubmitActionRequest(id, 0, Guid.NewGuid(), new EndTurn(finished.ActiveSeat)));

        Assert.Equal(RuleViolations.GameFinished, result.Error.Code);
        Assert.Equal(before, await SnapshotAsync(id));
    }

    [Fact]
    public async Task A4_TheHistoryTheTableSees_HidesTheCard_WhileTheStoreKeepsWhichOneItWas()
    {
        var state = FinishInitialPlacement(DealHumans(11, 2));
        var drawn = state.Deck.Draw[0];
        var conquered = state with { Turn = state.Turn with { ConquestsThisTurn = 1 } };
        var id = await NewRepository().AddAsync(conquered);

        var submitted = Value(await NewKit().Submit.ExecuteAsync(
            new SubmitActionRequest(id, conquered.Version, Guid.NewGuid(), new EndTurn(conquered.ActiveSeat))));
        var history = Value(await NewKit().History.ExecuteAsync(id));

        Assert.Contains(new CardAwarded(conquered.ActiveSeat, PublicEvents.HiddenCard), submitted.Events);
        Assert.Contains(history, stored => stored.Event is CardAwarded { Card: "" });
        Assert.DoesNotContain(history, stored => stored.Event is CardAwarded { Card: not "" });
        Assert.Equal(drawn, await ScalarAsync<string>("SELECT payload->>'card' FROM game_events WHERE game_id = @id AND type = 'CardAwarded'", ("id", id)));
    }

    // ---- a game in which humans and bots play on, a fresh context at every step ------------------------------------------------

    private sealed record StepResult(GameView View, GameCommand Command, bool WasBot);

    /// <summary>One step of the table, as the UI would take it: a bot's turn is a <c>BotTurn</c>, a human's action goes through <c>SubmitAction</c> (here chosen by the same policy).</summary>
    private async Task<StepResult> StepAsync(Guid id)
    {
        var kit = NewKit();
        var state = (await kit.Games.FindAsync(id))!;

        if (state.Participants[state.ActiveSeat].Kind == ParticipantKind.Bot)
        {
            var bot = Value(await kit.Bot.ExecuteAsync(new BotTurnRequest(id)));

            return new StepResult(bot.Game, bot.Command, true);
        }

        // A human answers "Sí, quiero" when a fulfilled mission asks (a question the bots' policy never gets).
        var moves = LegalMoves.For(state, Map);
        GameCommand command = moves.MissionDecision ? new DecideAfterMission(moves.Seat, KeepPlaying: true) : Policy.Next(state, moves);
        var submitted = Value(await kit.Submit.ExecuteAsync(new SubmitActionRequest(id, state.Version, Guid.NewGuid(), command)));

        return new StepResult(submitted.Game, command, false);
    }

    [Fact]
    public async Task A5_AGameOfAHumanAndABot_PlaysOn_WithAFreshContextAtEveryStep_AndTheDatabaseFollowsTheViews()
    {
        var id = await Create(3, H, B);
        var version = 0;
        var humanSteps = 0;
        var botSteps = 0;
        var endedTurns = 0;
        var passedInitialPlacement = false;

        for (var step = 0; step < 140; step++)
        {
            var result = await StepAsync(id);

            Assert.Equal(++version, result.View.Version);
            humanSteps += result.WasBot ? 0 : 1;
            botSteps += result.WasBot ? 1 : 0;
            endedTurns += result.Command is EndTurn ? 1 : 0;
            passedInitialPlacement |= result.View.Phase != GamePhase.InitialPlacement;

            // What the view says is what the database holds (the bot counter included).
            var stored = (await NewRepository().FindAsync(id))!;
            Assert.Equal(result.View.Turn.BotActions, stored.Turn.BotActions);
            Assert.Equal(Json(result.View), Json(GameView.From(id, stored)));

            if (result.View.Status == GameStatus.Finished)
            {
                break;
            }
        }

        Assert.True(humanSteps > 4 && botSteps > 4, $"{humanSteps} human steps and {botSteps} bot steps");
        Assert.True(passedInitialPlacement && endedTurns > 2, $"initial placement passed: {passedInitialPlacement}; turns ended: {endedTurns}");

        // The table's history is the stored one without what stays secret (a destruction objective falling back to common, the latch of
        // a mission and the answer to its decision).
        var history = Value(await NewKit().History.ExecuteAsync(id));
        var storedEvents = await ScalarAsync<long>("SELECT count(*) FROM game_events WHERE game_id = @id", ("id", id));
        var secret = await ScalarAsync<long>("SELECT count(*) FROM game_events WHERE game_id = @id AND type IN ('ObjectiveFellBackToCommon', 'MissionFulfilled', 'MissionDecisionMade')", ("id", id));
        Assert.True(storedEvents > 100, $"only {storedEvents} events");
        Assert.Equal(storedEvents - secret, (long)history.Count);
        Assert.Equal(version, await ScalarAsync<int>("SELECT version FROM games WHERE id = @id", ("id", id)));
        Assert.Equal((long)version, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", id)));
    }

    [Fact]
    public async Task B3_ABotTurnInterruptedAfterItsThirdAction_ResumesInAFreshContext_AtTheFourth_WithoutDuplicates()
    {
        var id = await Create(3, H, B);
        GameState state;
        GameCommand next;

        // Play until a bot has taken three actions in its turn and its next one does not end the turn.
        var steps = 0;
        while (true)
        {
            Assert.True(steps++ < 400, "no bot turn reached its third action");
            state = (await NewRepository().FindAsync(id))!;
            next = Policy.Next(state, LegalMoves.For(state, Map));
            if (state.Participants[state.ActiveSeat].Kind == ParticipantKind.Bot && state.Turn.BotActions == 3 && next is not EndTurn)
            {
                break;
            }

            await StepAsync(id);
        }

        var eventsBefore = (await NewRepository().EventsAsync(id, 0)).Count;
        var commandsBefore = await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", id));

        // "The process restarted": nothing of the old repository, context or use case is used any more.
        var resumed = Value(await NewKit().Bot.ExecuteAsync(new BotTurnRequest(id)));

        Assert.Equal(next, resumed.Command);
        Assert.Equal(state.Version + 1, resumed.Game.Version);
        Assert.Equal(4, resumed.Game.Turn.BotActions); // the count was intact: it continues at the fourth action
        Assert.Equal(4, (await NewRepository().FindAsync(id))!.Turn.BotActions);

        var botCommandId = BotCommandIds.For(id, state.Version);
        Assert.Equal(1L, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id AND command_id = @c", ("id", id), ("c", botCommandId)));
        Assert.Equal(commandsBefore + 1, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", id)));

        // Sending the same step again (a retry after the crash that nobody saw) changes nothing: it is a repeat.
        var snapshot = await SnapshotAsync(id);
        var repeat = await NewKit().Submit.ExecuteAsync(new SubmitActionRequest(id, state.Version, botCommandId, next));
        Assert.Equal(ErrorKind.AlreadyApplied, repeat.Error.Kind);
        Assert.Equal(snapshot, await SnapshotAsync(id));

        var events = await NewRepository().EventsAsync(id, 0);
        Assert.Equal(Enumerable.Range(1, events.Count), events.Select(e => e.Seq));
        Assert.Equal(eventsBefore + resumed.Events.Count, events.Count);
    }

    // ---- two requests at once -----------------------------------------------------------------------------------------------

    [Fact]
    public async Task A2_TwoActionsAtOnceOnTheSameVersion_OneIsSaved_TheOtherIsAVersionConflict()
    {
        var id = await Create(7, H, H, H);
        var start = (await NewRepository().FindAsync(id))!;
        var kits = new[] { NewKit(), NewKit() };

        var results = await Task.WhenAll(
            Task.Run(() => kits[0].Submit.ExecuteAsync(new SubmitActionRequest(id, 0, Guid.NewGuid(), WholePool(start, 0)))),
            Task.Run(() => kits[1].Submit.ExecuteAsync(new SubmitActionRequest(id, 0, Guid.NewGuid(), WholePool(start, 1)))));

        Assert.Equal(1, results.Count(r => r.IsSuccess));
        Assert.Equal(ErrorKind.VersionConflict, results.Single(r => !r.IsSuccess).Error.Kind);
        Assert.Equal(1, await ScalarAsync<int>("SELECT version FROM games WHERE id = @id", ("id", id)));
        Assert.Equal(1L, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", id)));
    }

    [Fact]
    public async Task A2_TheSameActionTwiceAtOnce_IsSavedOnce_TheOtherIsAlreadyApplied()
    {
        var id = await Create(7, H, H, H);
        var start = (await NewRepository().FindAsync(id))!;
        var commandId = Guid.NewGuid();
        var command = WholePool(start);
        var kits = new[] { NewKit(), NewKit() };

        var results = await Task.WhenAll(
            Task.Run(() => kits[0].Submit.ExecuteAsync(new SubmitActionRequest(id, 0, commandId, command))),
            Task.Run(() => kits[1].Submit.ExecuteAsync(new SubmitActionRequest(id, 0, commandId, command))));

        Assert.Equal(1, results.Count(r => r.IsSuccess));
        Assert.Equal(ErrorKind.AlreadyApplied, results.Single(r => !r.IsSuccess).Error.Kind);
        Assert.Equal(1, await ScalarAsync<int>("SELECT version FROM games WHERE id = @id", ("id", id)));
    }

    [Fact]
    public async Task A5_TheResumeList_ShowsTheMostRecentlyChangedGameFirst_AndFiltersByStatus()
    {
        var first = await Create(1, H, H);
        Clock.Advance(TimeSpan.FromMinutes(1));
        var second = await Create(2, H, B, H);
        Clock.Advance(TimeSpan.FromMinutes(1));
        var start = (await NewRepository().FindAsync(first))!;
        Value(await NewKit().Submit.ExecuteAsync(new SubmitActionRequest(first, 0, Guid.NewGuid(), WholePool(start))));

        var all = await NewKit().List.ExecuteAsync();

        Assert.Equal(new[] { first, second }, all.Select(g => g.Id));
        Assert.Equal(new[] { 1, 0 }, all.Select(g => g.Version));
        Assert.Empty(await NewKit().List.ExecuteAsync(GameStatus.Finished));
        Assert.Equal(2, (await NewKit().List.ExecuteAsync(GameStatus.Active)).Count);
    }
}
