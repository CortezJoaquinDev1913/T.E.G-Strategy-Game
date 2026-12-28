using System.Text.Json.Nodes;
using Teg.Api.IntegrationTests.Support;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;
using static Teg.Api.IntegrationTests.Support.Scenarios;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// The decision a fulfilled mission asks for, through the real host over a store in memory (no database needed): it is an action like
/// any other (a command against an expected version), it is only answerable once the occupation of the conquest that fulfilled the
/// mission is decided, the legal moves say so, and the latch and the answer are never shown to the table (they are private events:
/// they are in the store, not in the answers and not in the history). What PostgreSQL adds (the reload, the constraints) is tested
/// in the persistence tests.
/// </summary>
public sealed class MissionDecisionApiTests : IDisposable
{
    private readonly OfflineApi _api = new();

    public void Dispose() => _api.Dispose();

    private static readonly string[] PrivateEvents = ["MissionFulfilled", "MissionDecisionMade"];

    /// <summary>A game with the occupation decided and the mission decision pending, and the seat that has to answer.</summary>
    private async Task<(Guid Id, int Hero, GameState State)> DecidingAsync()
    {
        var state = Deciding(MissionOneConquestShort());

        return (await _api.Games.SeedAsync(state), state.ActiveSeat, state);
    }

    // ---- the legal moves ---------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task PV3_WhileTheDecisionIsPending_TheLegalMovesAreOnlyTheAnswer()
    {
        var (id, hero, _) = await DecidingAsync();

        var moves = (await _api.GetAsync(OfflineApi.GameUrl(id, "/legal-moves"))).Json;

        Assert.Equal(hero, moves["seat"]!.GetValue<int>());
        Assert.True(moves["missionDecision"]!.GetValue<bool>());
        Assert.True(moves["hasMoves"]!.GetValue<bool>());
        Assert.False(moves["canEndTurn"]!.GetValue<bool>());
        Assert.False(moves["canStartRegroup"]!.GetValue<bool>());
        Assert.Empty(moves["attacks"]!.AsArray());
        Assert.Null(moves["occupation"]);
    }

    [Fact]
    public async Task PV3_BeforeTheDecisionIsPending_TheLegalMovesDoNotOfferIt()
    {
        var oneShort = MissionOneConquestShort();
        var id = await _api.Games.SeedAsync(oneShort);
        var justFulfilled = await _api.Games.SeedAsync(JustFulfilled(oneShort));

        var before = (await _api.GetAsync(OfflineApi.GameUrl(id, "/legal-moves"))).Json;
        var occupying = (await _api.GetAsync(OfflineApi.GameUrl(justFulfilled, "/legal-moves"))).Json;

        // Nothing fulfilled yet: the usual moves and no decision. The conquest that fulfils it: the occupation comes first.
        Assert.False(before["missionDecision"]!.GetValue<bool>());
        Assert.NotEmpty(before["attacks"]!.AsArray());
        Assert.False(occupying["missionDecision"]!.GetValue<bool>());
        Assert.NotNull(occupying["occupation"]);
    }

    // ---- the answer ---------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task PV3_SiQuiero_IsAnAction_ItBumpsTheVersion_ShowsNoEvent_AndTheGameGoesOn()
    {
        var (id, hero, state) = await DecidingAsync();
        Assert.Contains(ApplyOk(state, new DecideAfterMission(hero, true)).Events, e => e is MissionDecisionMade); // the engine does make an event...

        var reply = await _api.SubmitAsync(id, new DecideAfterMission(hero, KeepPlaying: true));

        Assert.Equal(200, reply.Code);
        Assert.Equal(state.Version + 1, reply.Json["game"]!["version"]!.GetValue<int>());
        Assert.Equal("Attack", reply.Json["game"]!["phase"]!.GetValue<string>());
        Assert.Equal("Active", reply.Json["game"]!["status"]!.GetValue<string>());
        Assert.Null(reply.Json["game"]!["winner"]);
        Assert.Empty(reply.Json["events"]!.AsArray()); // ... and the table is told nothing
        Assert.Contains(_api.Games.Stored(id), stored => stored.Event is MissionDecisionMade { KeepPlaying: true }); // the store keeps it whole

        var after = (await _api.GetAsync(OfflineApi.GameUrl(id, "/legal-moves"))).Json;
        Assert.False(after["missionDecision"]!.GetValue<bool>());
        Assert.True(after["canEndTurn"]!.GetValue<bool>());
    }

    [Fact]
    public async Task PV3_NoPaso_ClosesTheGame_WithItsWinnerItsReasonAndWhoClosedIt()
    {
        var (id, hero, state) = await DecidingAsync();

        var reply = await _api.SubmitAsync(id, new DecideAfterMission(hero, KeepPlaying: false));

        Assert.Equal(200, reply.Code);
        var game = reply.Json["game"]!;
        Assert.Equal(state.Version + 1, game["version"]!.GetValue<int>());
        Assert.Equal("Finished", game["status"]!.GetValue<string>());
        Assert.Equal("Finished", game["phase"]!.GetValue<string>());
        Assert.Equal(hero, game["winner"]!.GetValue<int>());
        Assert.Equal("SecretObjective", game["winReason"]!.GetValue<string>());

        var events = reply.Json["events"]!.AsArray();
        var won = Assert.Single(events)!; // the answer is private, the end of the game is not
        Assert.Equal("GameWon", won["type"]!.GetValue<string>());
        Assert.Equal(hero, won["seat"]!.GetValue<int>());
        Assert.Equal("SecretObjective", won["reason"]!.GetValue<string>());
        Assert.Equal(hero, won["closedBy"]!.GetValue<int>());
        Assert.False(won["byScore"]!.GetValue<bool>());

        // The store has both; the history shows the second only, as the first of the history: no hole tells that another one was dropped.
        Assert.Equal(["MissionDecisionMade", "GameWon"], _api.Games.Stored(id).Select(e => e.Event.GetType().Name));
        var history = (await _api.GetAsync(OfflineApi.GameUrl(id, "/events"))).Json.AsArray();
        Assert.Equal(["GameWon"], OfflineApi.EventTypes(history));
        Assert.Equal(1, history[0]!["seq"]!.GetValue<int>());
        Assert.False((await _api.GetAsync(OfflineApi.GameUrl(id, "/legal-moves"))).Json["hasMoves"]!.GetValue<bool>());
    }

    [Fact]
    public async Task PV3_AStaleVersion_Is409_AndTheGameIsAsItWas()
    {
        var (id, hero, state) = await DecidingAsync();

        var reply = await _api.SubmitAsync(id, new DecideAfterMission(hero, KeepPlaying: false), expectedVersion: state.Version - 1);

        Assert.Equal(409, reply.Code);
        Assert.Equal("VERSION_CONFLICT", reply.ProblemCode);
        Assert.Equal(state, _api.Games.State(id));
    }

    [Fact]
    public async Task PV3_WithNoDecisionPending_TheAnswerIsRefused_WithItsCode_AndNothingChanges()
    {
        var state = MissionOneConquestShort();
        var id = await _api.Games.SeedAsync(state);

        var reply = await _api.SubmitAsync(id, new DecideAfterMission(state.ActiveSeat, KeepPlaying: true));

        Assert.Equal(422, reply.Code);
        Assert.Equal("NO_MISSION_DECISION_PENDING", reply.ProblemCode);
        Assert.Equal("RULE_VIOLATION", reply.Json["kind"]!.GetValue<string>());
        Assert.Equal(state, _api.Games.State(id));
    }

    [Fact]
    public async Task PV3_AnotherParticipantCannotAnswer_ForTheOneWhoMustDecide()
    {
        var (id, hero, state) = await DecidingAsync();

        var reply = await _api.SubmitAsync(id, new DecideAfterMission(1 - hero, KeepPlaying: false));

        Assert.Equal(422, reply.Code);
        Assert.Equal("NOT_ACTIVE_PARTICIPANT", reply.ProblemCode);
        Assert.Equal(state, _api.Games.State(id));
    }

    [Fact]
    public async Task PV3_TheOccupationComesBeforeTheAnswer_AndOnceItIsDecidedTheAnswerIsOpen()
    {
        var oneShort = MissionOneConquestShort();
        var hero = oneShort.ActiveSeat;
        var id = await _api.Games.SeedAsync(JustFulfilled(oneShort));

        var tooSoon = await _api.SubmitAsync(id, new DecideAfterMission(hero, KeepPlaying: false));
        var occupied = await _api.SubmitAsync(id, new MoveAfterConquest(hero, 3));
        var legalMoves = (await _api.GetAsync(OfflineApi.GameUrl(id, "/legal-moves"))).Json;
        var answered = await _api.SubmitAsync(id, new DecideAfterMission(hero, KeepPlaying: true));

        Assert.Equal(422, tooSoon.Code);
        Assert.Equal("CONQUEST_PENDING", tooSoon.ProblemCode);
        Assert.Equal(200, occupied.Code);
        Assert.Equal(["ArmiesMovedAfterConquest"], OfflineApi.EventTypes(occupied.Json["events"]!)); // MoveAfterConquest is accepted while the decision is pending
        Assert.True(legalMoves["missionDecision"]!.GetValue<bool>());
        Assert.Equal(200, answered.Code);
    }

    // ---- nothing is shown ----------------------------------------------------------------------------------------------------------

    /// <summary>The view as the whole table reads it: what the active participant alone may see is taken out.</summary>
    private static string PublicPartOf(JsonNode view)
    {
        var copy = view.DeepClone().AsObject();
        copy.Remove("activePrivate");

        return copy.ToJsonString();
    }

    [Fact]
    public async Task PV1_TheConquestThatFulfilsAMission_LeavesNoTraceInTheAnswersTheViewOrTheHistory()
    {
        var oneShort = MissionOneConquestShort();
        var hero = oneShort.ActiveSeat;
        var id = await _api.Games.SeedAsync(oneShort);
        var seen = new List<string>();
        JsonNode game;

        // Attack until the dice give the country: the last answer is the conquest that fulfils the mission.
        var attacks = 0;
        do
        {
            Assert.True(attacks++ < 20, "The dice never gave the country.");
            var reply = await _api.SubmitAsync(id, new Attack(hero, MissionOrigin, MissionPrey));
            Assert.Equal(200, reply.Code);
            game = reply.Json["game"]!;
            seen.Add(reply.Json["events"]!.ToJsonString());
            seen.Add(PublicPartOf(game));
        }
        while (game["turn"]!["pendingConquest"] is null);

        seen.Add((await _api.GetAsync(OfflineApi.GameUrl(id, "/events"))).Body);
        seen.Add(PublicPartOf((await _api.GetAsync(OfflineApi.GameUrl(id))).Json));

        Assert.True(_api.Games.State(id).Turn.MissionDecisionPending); // the engine did latch it and opened the decision...
        Assert.Contains(_api.Games.Stored(id), stored => stored.Event is MissionFulfilled); // ... the store has the private event...
        Assert.All(seen, body => Assert.DoesNotContain("mission", body, StringComparison.OrdinalIgnoreCase)); // ... and nobody is shown it
        Assert.DoesNotContain(
            OfflineApi.EventTypes((await _api.GetAsync(OfflineApi.GameUrl(id, "/events"))).Json),
            type => PrivateEvents.Contains(type));
    }

    // ---- the end of the game, as it is told ------------------------------------------------------------------------------------------

    [Fact]
    public async Task PV1_AGameThatFinishedBeforeTheScoreExisted_ShowsItsWinnerAsTheCloser_AndNoScoreDecision()
    {
        var finished = DealHumans(3, 2) with { Phase = GamePhase.Finished, Winner = 1, WinReason = WinReason.CommonObjective, ClosedBy = 1 };
        var id = await _api.Games.SeedAsync(finished, new GameWon(1, WinReason.CommonObjective)); // the payload of the old rows: no closer

        var history = (await _api.GetAsync(OfflineApi.GameUrl(id, "/events"))).Json.AsArray();

        var won = history[0]!["event"]!;
        Assert.Equal("GameWon", won["type"]!.GetValue<string>());
        Assert.Equal(1, won["seat"]!.GetValue<int>());
        Assert.Equal(1, won["closedBy"]!.GetValue<int>()); // read as the winner
        Assert.False(won["byScore"]!.GetValue<bool>());
    }

    [Fact]
    public async Task PV1_AGameWonByScore_ShowsWhoClosedItAndThatTheScoreDecided()
    {
        var finished = DealHumans(3, 3) with { Phase = GamePhase.Finished, Winner = 2, WinReason = WinReason.CommonObjective, ClosedBy = 0 };
        var id = await _api.Games.SeedAsync(finished, new GameWon(2, WinReason.CommonObjective, ClosedBy: 0, ByScore: true));

        var won = (await _api.GetAsync(OfflineApi.GameUrl(id, "/events"))).Json[0]!["event"]!;

        Assert.Equal((2, 0, true), (won["seat"]!.GetValue<int>(), won["closedBy"]!.GetValue<int>(), won["byScore"]!.GetValue<bool>()));
    }
}
