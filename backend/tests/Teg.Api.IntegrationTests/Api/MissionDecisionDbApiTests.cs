using Teg.Api.IntegrationTests.Support;
using Teg.Domain.Commands;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Scenarios;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// The decision a fulfilled mission asks for, over the real host and a real PostgreSQL (PV-c, PV-d, PS-b, PV3): the answer is an action
/// like any other (against an expected version, idempotent by command id), what it leaves in the database, and that a question that is
/// pending, or an answer that was given, are in the database and not in the process. The same contract over a store in memory is in
/// <see cref="MissionDecisionApiTests"/>.
/// </summary>
[Collection(PostgresApiMissionsCollection.Name)]
public class MissionDecisionDbApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    private static GameState Deciding() => Scenarios.Deciding(MissionOneConquestShort());

    // ---- PV-c: the answer ---------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task PVc_NoPaso_IsOneAction_TheGameIsFinished_WithItsWinner_AndTheDatabaseHoldsTheEnd()
    {
        var state = Deciding();
        var hero = state.ActiveSeat;
        var id = await SeedAsync(state);

        var reply = await PostAsync($"/api/games/{id}/actions", ActionBody(state.Version, Wire(new DecideAfterMission(hero, KeepPlaying: false))));

        Assert.Equal(200, reply.Code);
        var game = reply.Json["game"]!;
        Assert.Equal(state.Version + 1, VersionOf(game));
        Assert.Equal("Finished", game["status"]!.GetValue<string>());
        Assert.Equal(hero, game["winner"]!.GetValue<int>());
        Assert.Equal("SecretObjective", game["winReason"]!.GetValue<string>());
        Assert.Equal(hero, game["closedBy"]!.GetValue<int>());
        Assert.NotNull(game["standings"]);
        var won = Assert.Single(reply.Json["events"]!.AsArray())!; // the answer itself is private; the end of the game is not
        Assert.Equal("GameWon", won["type"]!.GetValue<string>());
        Assert.Equal((hero, hero, false), (won["seat"]!.GetValue<int>(), won["closedBy"]!.GetValue<int>(), won["byScore"]!.GetValue<bool>()));

        // What is in the database: the winner, the reason and the closer in the game; the answer and the end in the events.
        Assert.Equal(hero, await ScalarAsync<int>("SELECT winner_seat FROM games WHERE id = @id", ("id", id)));
        Assert.Equal(hero, await ScalarAsync<int>("SELECT closed_by FROM games WHERE id = @id", ("id", id)));
        Assert.Equal("SecretObjective", await ScalarAsync<string>("SELECT win_reason FROM games WHERE id = @id", ("id", id)));
        Assert.Equal(["MissionDecisionMade", "GameWon"], await EventTypesAtAsync(id, state.Version + 1));

        // What anybody reads afterwards is the same as the answer, and the game accepts nothing else.
        Assert.Equal(game.ToJsonString(), (await ViewAsync(id)).ToJsonString());
        var after = await PostAsync($"/api/games/{id}/actions", ActionBody(state.Version + 1, Wire(new EndTurn(hero))));
        Assert.Equal(422, after.Code);
        Assert.Equal("GAME_FINISHED", after.ProblemCode);
    }

    [Fact]
    public async Task PV3_SiQuiero_IsOneAction_TheGameGoesOn_AndTheDatabaseKeepsTheLatchAndNoPendingQuestion()
    {
        var state = Deciding();
        var hero = state.ActiveSeat;
        var id = await SeedAsync(state);

        var reply = await PostAsync($"/api/games/{id}/actions", ActionBody(state.Version, Wire(new DecideAfterMission(hero, KeepPlaying: true))));

        Assert.Equal(200, reply.Code);
        Assert.Equal(state.Version + 1, VersionOf(reply.Json["game"]!));
        Assert.Equal("Active", reply.Json["game"]!["status"]!.GetValue<string>());
        Assert.Empty(reply.Json["events"]!.AsArray()); // the table is told nothing
        Assert.Null(reply.Json["game"]!["standings"]);

        // The latch is saved for good (the round it was fulfilled in), the question is not pending any more, and the answer is in the events.
        Assert.Equal(state.Round, await ScalarAsync<int>("SELECT mission_fulfilled_round FROM participants WHERE game_id = @id AND seat = @seat", ("id", id), ("seat", hero)));
        Assert.Equal(["MissionDecisionMade"], await EventTypesAtAsync(id, state.Version + 1));
        var moves = (await GetAsync($"/api/games/{id}/legal-moves")).Json;
        Assert.False(moves["missionDecision"]!.GetValue<bool>());
        Assert.True(moves["canEndTurn"]!.GetValue<bool>());

        // It is the same for a new process: the question is not asked again.
        RestartHost();
        Assert.False((await GetAsync($"/api/games/{id}/legal-moves")).Json["missionDecision"]!.GetValue<bool>());
        Assert.False((await ViewAsync(id))["activePrivate"]!["missionDecisionPending"]!.GetValue<bool>());
        Assert.True((await ViewAsync(id))["activePrivate"]!["missionFulfilled"]!.GetValue<bool>()); // (the one who has the turn is the one who fulfilled it)
    }

    // ---- PV-d: what is refused ------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task PVd_WithNoQuestionPending_TheAnswerIsAnErrorWithItsReason_AndNothingChanges()
    {
        var state = MissionOneConquestShort();
        var id = await SeedAsync(state);
        var before = await SnapshotAsync(id);

        var reply = await PostAsync($"/api/games/{id}/actions", ActionBody(state.Version, Wire(new DecideAfterMission(state.ActiveSeat, KeepPlaying: true))));

        Assert.Equal(422, reply.Code);
        Assert.Equal("application/problem+json", reply.ContentType);
        Assert.Equal("NO_MISSION_DECISION_PENDING", reply.ProblemCode);
        Assert.Equal("RULE_VIOLATION", reply.Json["kind"]!.GetValue<string>());
        Assert.Equal(before, await SnapshotAsync(id));
    }

    [Fact]
    public async Task PVd_AnAnswerThatCannotBeGiven_ByAnotherSeat_OrBeforeTheOccupation_IsRefused_AndNothingChanges()
    {
        var oneShort = MissionOneConquestShort();
        var hero = oneShort.ActiveSeat;
        var deciding = await SeedAsync(Deciding());
        var occupying = await SeedAsync(JustFulfilled(oneShort));
        var decidingBefore = await SnapshotAsync(deciding);
        var occupyingBefore = await SnapshotAsync(occupying);

        var another = await PostAsync($"/api/games/{deciding}/actions", ActionBody(Deciding().Version, Wire(new DecideAfterMission(1 - hero, KeepPlaying: false))));
        var tooSoon = await PostAsync($"/api/games/{occupying}/actions", ActionBody(JustFulfilled(oneShort).Version, Wire(new DecideAfterMission(hero, KeepPlaying: false))));

        Assert.Equal((422, "NOT_ACTIVE_PARTICIPANT"), (another.Code, another.ProblemCode));
        Assert.Equal((422, "CONQUEST_PENDING"), (tooSoon.Code, tooSoon.ProblemCode)); // the occupation comes first
        Assert.Equal(decidingBefore, await SnapshotAsync(deciding));
        Assert.Equal(occupyingBefore, await SnapshotAsync(occupying));
    }

    [Fact]
    public async Task PVd_WhileTheQuestionIsPending_NothingElseIsAccepted_AndTheAnswerIsStillThere()
    {
        var state = Deciding();
        var hero = state.ActiveSeat;
        var id = await SeedAsync(state);
        var before = await SnapshotAsync(id);

        foreach (GameCommand command in new GameCommand[] { new EndTurn(hero), new StartRegroup(hero), new Attack(hero, MissionOrigin, MissionPrey) })
        {
            var refused = await PostAsync($"/api/games/{id}/actions", ActionBody(state.Version, Wire(command)));

            Assert.Equal(422, refused.Code);
            Assert.Equal("MISSION_DECISION_PENDING", refused.ProblemCode);
        }

        Assert.Equal(before, await SnapshotAsync(id));
        Assert.Equal(200, (await PostAsync($"/api/games/{id}/actions", ActionBody(state.Version, Wire(new DecideAfterMission(hero, KeepPlaying: true))))).Code);
    }

    [Fact]
    public async Task PVd_AStaleVersion_Is409_AndTheQuestionIsStillPending()
    {
        var state = Deciding();
        var hero = state.ActiveSeat;
        var id = await SeedAsync(state);
        var before = await SnapshotAsync(id);

        var reply = await PostAsync($"/api/games/{id}/actions", ActionBody(state.Version - 1, Wire(new DecideAfterMission(hero, KeepPlaying: false))));

        Assert.Equal(409, reply.Code);
        Assert.Equal("VERSION_CONFLICT", reply.ProblemCode);
        Assert.Equal(before, await SnapshotAsync(id));
        Assert.True((await GetAsync($"/api/games/{id}/legal-moves")).Json["missionDecision"]!.GetValue<bool>());
    }

    [Fact]
    public async Task PV3_TheSameAnswerTwice_IsAppliedOnce_TheRepeatIsRecognisedByItsId()
    {
        var state = Deciding();
        var hero = state.ActiveSeat;
        var id = await SeedAsync(state);
        var commandId = Guid.NewGuid();
        var body = ActionBody(state.Version, Wire(new DecideAfterMission(hero, KeepPlaying: true)), commandId);

        var first = await PostAsync($"/api/games/{id}/actions", body);
        var repeat = await PostAsync($"/api/games/{id}/actions", body);

        Assert.Equal(200, first.Code);
        Assert.Equal(409, repeat.Code);
        Assert.Equal("ALREADY_APPLIED", repeat.ProblemCode);
        Assert.Equal(first.Json["game"]!.ToJsonString(), repeat.Json["game"]!.ToJsonString()); // the game as it is now: the client carries on from it
        Assert.Equal(1L, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id AND command_id = @c", ("id", id), ("c", commandId)));
        Assert.Equal(["MissionDecisionMade"], await EventTypesAtAsync(id, state.Version + 1)); // not twice
    }

    // ---- PS-b: the process dies with the question pending ---------------------------------------------------------------------------

    [Fact]
    public async Task PSb_APendingQuestion_SurvivesANewProcess_AtTheSameVersion_AndCanBeAnswered()
    {
        var state = Deciding();
        var hero = state.ActiveSeat;
        var id = await SeedAsync(state);
        var viewBefore = (await GetAsync($"/api/games/{id}")).Body;
        var movesBefore = (await GetAsync($"/api/games/{id}/legal-moves")).Body;
        var eventsBefore = (await GetAsync($"/api/games/{id}/events")).Body;
        var snapshot = await SnapshotAsync(id);
        var firstHost = Factory;

        RestartHost();
        Assert.NotSame(firstHost, Factory); // nothing but the database survives

        Assert.Equal(viewBefore, (await GetAsync($"/api/games/{id}")).Body);
        Assert.Equal(movesBefore, (await GetAsync($"/api/games/{id}/legal-moves")).Body);
        Assert.Equal(eventsBefore, (await GetAsync($"/api/games/{id}/events")).Body);
        Assert.Equal(snapshot, await SnapshotAsync(id));
        var view = (await ViewAsync(id));
        Assert.Equal(state.Version, VersionOf(view));
        Assert.True(view["activePrivate"]!["missionDecisionPending"]!.GetValue<bool>());
        Assert.True(view["activePrivate"]!["missionFulfilled"]!.GetValue<bool>());
        Assert.True((await GetAsync($"/api/games/{id}/legal-moves")).Json["missionDecision"]!.GetValue<bool>());

        var answered = await PostAsync($"/api/games/{id}/actions", ActionBody(state.Version, Wire(new DecideAfterMission(hero, KeepPlaying: false))));

        Assert.Equal(200, answered.Code);
        Assert.Equal("Finished", answered.Json["game"]!["status"]!.GetValue<string>());
    }

    [Fact]
    public async Task PSb_ALatchWithTheOccupationStillPending_SurvivesANewProcess_AndTheQuestionComesAfterTheOccupation()
    {
        var oneShort = MissionOneConquestShort();
        var hero = oneShort.ActiveSeat;
        var fulfilled = JustFulfilled(oneShort);
        var id = await SeedAsync(fulfilled);

        RestartHost();

        var view = await ViewAsync(id);
        Assert.NotNull(view["turn"]!["pendingConquest"]);
        Assert.False(view["activePrivate"]!["missionDecisionPending"]!.GetValue<bool>()); // not yet: the occupation is decided first
        Assert.True(view["activePrivate"]!["missionFulfilled"]!.GetValue<bool>());

        var occupied = await PostAsync($"/api/games/{id}/actions", ActionBody(fulfilled.Version, Wire(new MoveAfterConquest(hero, 3))));
        Assert.Equal(200, occupied.Code);
        RestartHost();

        Assert.True((await ViewAsync(id))["activePrivate"]!["missionDecisionPending"]!.GetValue<bool>());
    }

    // ---- helpers ---------------------------------------------------------------------------------------------------------------------

    /// <summary>The types of the events the store holds for the action that took the game to <paramref name="version"/>, in order.</summary>
    private async Task<string[]> EventTypesAtAsync(Guid id, int version)
    {
        await using var connection = OpenConnection();
        await using var command = Command(connection, "SELECT type FROM game_events WHERE game_id = @id AND version = @version ORDER BY seq", ("id", id), ("version", version));
        await using var reader = await command.ExecuteReaderAsync();
        var types = new List<string>();
        while (await reader.ReadAsync())
        {
            types.Add(reader.GetString(0));
        }

        return [.. types];
    }
}
