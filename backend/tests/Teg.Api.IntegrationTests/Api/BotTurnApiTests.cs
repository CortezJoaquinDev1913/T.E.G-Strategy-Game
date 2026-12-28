using System.Text.Json.Nodes;
using Teg.Api.IntegrationTests.Support;
using Teg.Application.Bots;
using Teg.Domain.Commands;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// <c>POST /api/games/{id}/bot-turn</c> (B1-B4) through the real host: ONE bot step per call, by the same path as a human action;
/// a human's turn and a finished game are refused (422) and leave the database exactly as it was.
/// </summary>
[Collection(PostgresApiActionsCollection.Name)]
public class BotTurnApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    /// <summary>The first seed that deals a table of one human (seat 0) and one bot (seat 1) where the given seat opens.</summary>
    private static long SeedWhereOpens(int seat)
    {
        for (var seed = 1L; ; seed++)
        {
            if (Deal(seed, H, B).ActiveSeat == seat)
            {
                return seed;
            }
        }
    }

    [Fact]
    public async Task B1_ABotTurn_PlaysOneLegalStep_AndTheAnswerCarriesTheCommand()
    {
        var seed = SeedWhereOpens(1);
        var local = Deal(seed, H, B);
        var view = await CreateAsync(seed, H, B);
        Assert.Equal(1, view["activeSeat"]!.GetValue<int>()); // the bot opens

        var reply = await PostAsync(GameUrl(view, "/bot-turn"), new { expectedVersion = 0 });

        Assert.True(reply.Code == 200, reply.Describe());
        var answer = reply.Json;
        Assert.Equal(["command", "events", "game"], answer.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal));
        // The step is the one the policy chooses for that state, and it went through the engine like any action.
        var expected = new HeuristicBotPolicy(Map).Next(local, LegalMoves.For(local, Map));
        local = Advance(local, expected);
        AssertMatches(answer["game"]!, local);
        Assert.Equal(1, VersionOf(answer["game"]!));
        Assert.Equal("PlaceInitialArmies", answer["command"]!["type"]!.GetValue<string>());
        Assert.Equal(1, answer["command"]!["seat"]!.GetValue<int>());
        Assert.Equal(
            ((PlaceInitialArmies)expected).Placements.Select(p => (p.TerritoryId, p.Armies)),
            answer["command"]!["placements"]!.AsArray().Select(p => (p!["territoryId"]!.GetValue<string>(), p["armies"]!.GetValue<int>())));
        Assert.Equal("InitialArmiesPlaced", answer["events"]![0]!["type"]!.GetValue<string>());
        Assert.Equal(answer["game"]!.ToJsonString(), (await ViewAsync(view)).ToJsonString());
    }

    [Fact]
    public async Task B4_WhenTheHumanIsActive_ABotTurn_Is422_NotBotTurn_AndNothingChanges()
    {
        var view = await CreateAsync(SeedWhereOpens(0), H, B);
        Assert.Equal(0, view["activeSeat"]!.GetValue<int>());
        var before = await SnapshotAsync(IdOf(view));

        var reply = await PostAsync(GameUrl(view, "/bot-turn"), null);

        Assert.Equal(422, reply.Code);
        Assert.Equal("application/problem+json", reply.ContentType);
        Assert.Equal("NOT_BOT_TURN", reply.ProblemCode);
        Assert.Equal("NOT_BOT_TURN", reply.Json["kind"]!.GetValue<string>());
        Assert.Equal(422, reply.Json["status"]!.GetValue<int>());
        Assert.Equal(before, await SnapshotAsync(IdOf(view)));
    }

    [Fact]
    public async Task B4_AfterTheBotActs_TheTurnIsTheHumans_AndAnotherBotTurnIsRefused()
    {
        var seed = SeedWhereOpens(1);
        var view = await CreateAsync(seed, H, B);
        var step = await PostAsync(GameUrl(view, "/bot-turn"), null); // no body at all: the version is optional
        Assert.Equal(200, step.Code);
        Assert.Equal(0, step.Json["game"]!["activeSeat"]!.GetValue<int>());

        var again = await PostAsync(GameUrl(view, "/bot-turn"), new { });

        Assert.Equal(422, again.Code);
        Assert.Equal("NOT_BOT_TURN", again.ProblemCode);
        Assert.Equal(1, VersionOf(await ViewAsync(view)));
    }

    [Fact]
    public async Task B3_EveryCallIsOneStep_EachCommitsOnItsOwn_UntilTheTurnPassesToTheHuman()
    {
        // Bot, human, bot, human: then the bot opens the hostilities round and plays step after step.
        var seed = SeedWhereOpens(1);
        var local = Deal(seed, H, B);
        var view = await CreateAsync(seed, H, B);
        while (local.Phase == GamePhase.InitialPlacement)
        {
            if (local.ActiveSeat == 1)
            {
                var step = await PostAsync(GameUrl(view, "/bot-turn"), new { expectedVersion = VersionOf(view) });
                Assert.Equal(200, step.Code);
                local = Advance(local, new HeuristicBotPolicy(Map).Next(local, LegalMoves.For(local, Map)));
                view = step.Json["game"]!;
            }
            else
            {
                var command = await PlaceFirstPoolAsync(view);
                view = (await SubmitOkAsync(view, command))["game"]!;
                local = Advance(local, command);
            }

            AssertMatches(view, local);
        }

        var commands = new List<string>();
        var versionBefore = VersionOf(view);
        for (var steps = 1; steps <= 4 && view["activeSeat"]!.GetValue<int>() == 1; steps++)
        {
            var reply = await PostAsync(GameUrl(view, "/bot-turn"), new { expectedVersion = VersionOf(view) });

            Assert.True(reply.Code == 200, reply.Describe());
            var expected = new HeuristicBotPolicy(Map).Next(local, LegalMoves.For(local, Map));
            local = Advance(local, expected);
            view = reply.Json["game"]!;
            AssertMatches(view, local);
            Assert.Equal(versionBefore + steps, VersionOf(view)); // one commit per call
            commands.Add(reply.Json["command"]!["type"]!.GetValue<string>());
        }

        Assert.NotEmpty(commands);
        Assert.All(commands, type => Assert.Contains(type, new[] { "Attack", "MoveAfterConquest", "StartRegroup", "Regroup", "EndTurn", "TradeCards", "PlaceReinforcements" }));

        // The count of the cap lives in the saved game: one per step of this turn, and a fresh turn starts from zero.
        var stillTheBots = view["activeSeat"]!.GetValue<int>() == 1;
        Assert.Equal(stillTheBots ? commands.Count : 0, view["turn"]!["botActions"]!.GetValue<int>());
    }

    [Fact]
    public async Task B3_ABotTurn_MadeAgainstAStaleVersion_Is409_AndNothingChanges()
    {
        var view = await CreateAsync(SeedWhereOpens(1), H, B);
        var before = await SnapshotAsync(IdOf(view));

        var stale = await PostAsync(GameUrl(view, "/bot-turn"), new { expectedVersion = 5 });

        Assert.Equal(409, stale.Code);
        Assert.Equal("VERSION_CONFLICT", stale.ProblemCode);
        Assert.Equal(before, await SnapshotAsync(IdOf(view)));
        Assert.Equal(200, (await PostAsync(GameUrl(view, "/bot-turn"), new { expectedVersion = 0 })).Code);
    }

    [Fact]
    public async Task B3_TheSameStepMadeTwiceAtTheSameTime_IsAppliedOnce()
    {
        var view = await CreateAsync(SeedWhereOpens(1), H, B);

        var replies = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ => PostAsync(GameUrl(view, "/bot-turn"), new { expectedVersion = 0 })));

        Assert.Equal(1, replies.Count(r => r.Code == 200));
        var loser = replies.Single(r => r.Code != 200);
        Assert.Equal(409, loser.Code);
        Assert.Contains(loser.ProblemCode, new[] { "ALREADY_APPLIED", "VERSION_CONFLICT" });
        Assert.Equal(1, VersionOf(await ViewAsync(view)));
    }

    [Fact]
    public async Task B4_ABotTurnOnAnUnknownGame_Is404()
    {
        var reply = await PostAsync($"/api/games/{Guid.NewGuid()}/bot-turn", null);

        Assert.Equal(404, reply.Code);
        Assert.Equal("NOT_FOUND", reply.ProblemCode);
    }

    [Fact]
    public async Task B4_ABotTurnOnAFinishedGame_Is422_GameFinished()
    {
        var finished = Deal(SeedWhereOpens(1), H, B) with { Phase = GamePhase.Finished, Winner = 1, WinReason = WinReason.Elimination, ClosedBy = 1 };
        var view = await ViewAsync(await SeedAsync(finished));
        var before = await SnapshotAsync(IdOf(view));

        var reply = await PostAsync(GameUrl(view, "/bot-turn"), null);

        Assert.Equal(422, reply.Code);
        Assert.Equal("GAME_FINISHED", reply.ProblemCode);
        Assert.Equal(before, await SnapshotAsync(IdOf(view)));
    }

    [Theory]
    [InlineData("{\"expectedVersion\":\"x\"}")]
    [InlineData("{\"expectedVersion\":")]
    [InlineData("[1]")]
    public async Task B4_AMalformedBody_Is400(string body)
    {
        var view = await CreateAsync(SeedWhereOpens(1), H, B);

        var reply = await PostRawAsync(GameUrl(view, "/bot-turn"), body);

        Assert.Equal(400, reply.Code);
        Assert.Equal("VALIDATION", reply.ProblemCode);
        Assert.Equal(0, VersionOf(await ViewAsync(view)));
    }
}
