using System.Text.Json.Nodes;
using Teg.Api.IntegrationTests.Support;
using Teg.Application.Bots;
using Teg.Domain;
using Teg.Domain.Commands;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;
using static Teg.Api.IntegrationTests.Support.Scenarios;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// RESUME (A5, B3): the host is thrown away and another one is built over the same database (<see cref="ApiTest.RestartHost"/>: a new
/// process as far as the game can tell, nothing but the database survives) at every kind of moment of a game, and the game must be
/// exactly where it was: the view, the legal moves (which carry the pools, the trades and the regroup quotas) and the history are
/// byte for byte the same, and it can go on and finish its turn.
/// </summary>
[Collection(PostgresApiResumeCollection.Name)]
public class ResumeApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    private sealed record Capture(string View, string LegalMoves, string Events);

    private async Task<Capture> CaptureAsync(HttpGame game) => new(
        (await GetAsync(game.Url())).Body,
        (await GetAsync(game.Url("/legal-moves"))).Body,
        (await GetAsync(game.Url("/events"))).Body);

    /// <summary>Throws the host away, builds another one over the same database and checks that nothing a client can see has changed.</summary>
    private async Task RestartAsync(HttpGame game, string moment)
    {
        var before = await CaptureAsync(game);
        var firstHost = Factory;

        RestartHost();
        Assert.NotSame(firstHost, Factory); // a genuinely new host

        var after = await CaptureAsync(game);
        Assert.True(before.View == after.View, $"[{moment}] the view changed:\n{before.View}\n{after.View}");
        Assert.True(before.LegalMoves == after.LegalMoves, $"[{moment}] the legal moves changed:\n{before.LegalMoves}\n{after.LegalMoves}");
        Assert.True(before.Events == after.Events, $"[{moment}] the history changed");

        await game.RefreshAsync();
        HttpGame.AssertView(game.View, game.Local); // and it is what the engine says it must be
        await game.LegalMovesAsync();
    }

    // ---- humans, mid-turn ----------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A5_ResumeMidTurn_InEveryPhase_TheGameIsExactlyWhereItWas_AndGoesOn()
    {
        var game = await HttpGame.CreateAsync(this, 55, H, H);
        var player = new RandomPlayer(3);

        (string Moment, Func<HttpGame, bool> Reached)[] moments =
        [
            ("second round of the initial placement", g => g.Local.Phase == GamePhase.InitialPlacement && g.Local.PlacementRound == 2),
            ("Refuerzo with part of the pool placed", g => g.Local.Phase == GamePhase.Reinforcement && g.Log[^1].Command is PlaceReinforcements && g.Local.Turn.PendingArmies > 0),
            ("Ataque", g => g.Local.Phase == GamePhase.Attack && g.Local.Round >= 2),
            ("a conquest waiting for its occupation", g => g.Local.Turn.PendingConquest is not null),
            ("Reagrupe with part of the quota spent", g => g.Local.Phase == GamePhase.Regroup && g.Log[^1].Command is Regroup && g.Local.Turn.RegroupQuotas.Any(q => q.Movable > 0)),
        ];

        foreach (var (moment, reached) in moments)
        {
            Assert.True(await game.PlayUntilAsync(player, reached, cap: 400), $"Never reached: {moment}");
            await RestartAsync(game, moment);

            // The new process takes the very next step (what the player does next), whoever it is.
            await game.StepAsync(player);
        }

        // ... and finishes the turn it resumed in.
        var seat = game.ActiveSeat;
        Assert.True(await game.PlayUntilAsync(player, g => g.ActiveSeat != seat, cap: 100));
        await game.VerifyRecordAsync();
    }

    [Fact]
    public async Task A5_ResumeWithAHandOfFive_TheNextReinforcementStillRequiresATrade()
    {
        var hand = ATradeableHand().Concat(Map.Territories.Select(t => t.Id).Except(ATradeableHand()).Take(2)).ToArray();
        var game = await HttpGame.SeededAsync(this, WithHand(FinishInitialPlacement(DealHumans(9, 2)), hand));
        var (holder, other) = (game.ActiveSeat, 1 - game.ActiveSeat);
        Assert.Equal(5, game.View["participants"]![holder]!["cardCount"]!.GetValue<int>());

        await RestartAsync(game, "Ataque with five cards in hand");
        await game.SubmitAsync(new EndTurn(holder));
        await game.SubmitAsync(new EndTurn(other)); // round 2: the holder's Refuerzo

        var moves = await game.LegalMovesAsync();
        Assert.Equal(GamePhase.Reinforcement, moves.Phase);
        Assert.True(moves.TradeMandatory);
        Assert.False(moves.CanPlace);
        Assert.NotEmpty(moves.Trades);
        var placement = moves.Place([new ArmyPlacement(moves.Pools[0].TerritoryIds[0], moves.Pools[0].Armies)]);
        var refused = await game.SubmitRawAsync(placement);
        Assert.Equal(422, refused.Code);
        Assert.Equal(RuleViolations.TradeRequired, refused.ProblemCode);

        await RestartAsync(game, "Refuerzo with a mandatory trade");

        var afterRestart = await game.LegalMovesAsync();
        Assert.True(afterRestart.TradeMandatory); // the obligation lives in the saved hand, not in the process
        Assert.Equal(RuleViolations.TradeRequired, (await game.SubmitRawAsync(placement)).ProblemCode);
        await game.SubmitAsync(new TradeCards(holder, afterRestart.Trades[0].Cards));
        Assert.True(await game.PlayUntilAsync(new RandomPlayer(1), g => g.ActiveSeat != holder, cap: 60)); // places the pool, plays on, ends the turn
        await game.VerifyRecordAsync();
    }

    // ---- bots, mid-turn --------------------------------------------------------------------------------------------------------------

    private static GameState BotTurnOfAtLeast(int steps)
    {
        var seed = SeedWhere(deal => deal.FirstSeat == 1 && BotTurnLength(FinishInitialPlacement(deal)) >= steps, H, B);

        return FinishInitialPlacement(Deal(seed, H, B));
    }

    [Fact]
    public async Task B3_ResumeMidBotTurn_AfterThreeBotActions_TheCounterContinuesAtFour_AndTheSavedStateIsNotReset()
    {
        var game = await HttpGame.SeededAsync(this, BotTurnOfAtLeast(8));
        Assert.True(game.BotIsActive);

        for (var step = 1; step <= 3; step++)
        {
            var answer = await game.BotStepAsync();
            Assert.Equal(step, answer["game"]!["turn"]!["botActions"]!.GetValue<int>());
        }

        var territoriesBefore = game.View["territories"]!.ToJsonString();
        await RestartAsync(game, "after three bot actions");
        Assert.Equal(3, game.View["turn"]!["botActions"]!.GetValue<int>()); // the count is in the saved game
        Assert.Equal(territoriesBefore, game.View["territories"]!.ToJsonString());

        var fourth = await game.BotStepAsync(); // the new process plays the step the old one would have played

        Assert.Equal(4, fourth["game"]!["turn"]!["botActions"]!.GetValue<int>());
        Assert.Equal(4, game.Log.Count); // three before the restart, one after

        // The turn ends one step at a time and the next turn starts from zero.
        Assert.True(await game.PlayUntilAsync(new RandomPlayer(1), g => !g.BotIsActive, cap: 200));
        Assert.Equal(0, game.View["turn"]!["botActions"]!.GetValue<int>());
        await game.VerifyRecordAsync();
    }

    [Fact]
    public async Task A2_ResumeRightAfterACommandWasApplied_ResendingItAgainstTheNewProcess_Is409_AlreadyApplied()
    {
        var game = await HttpGame.CreateAsync(this, 55, H, H);
        var command = await PlaceFirstPoolAsync(game.View);
        var commandId = Guid.NewGuid();
        await game.SubmitAsync(command, commandId); // version 1
        RestartHost();

        // The same command, with the same id: against the version it was made for (stale now), and against the current one.
        foreach (var version in new[] { 0, 1 })
        {
            var again = await PostAsync(game.Url("/actions"), ActionBody(version, Wire(command), commandId));

            Assert.Equal(409, again.Code);
            Assert.Equal("ALREADY_APPLIED", again.ProblemCode);
            Assert.True(JsonNode.DeepEquals(again.Json["game"], await ViewAsync(game.Id)), "The repeat answers with the game as it is now.");
        }

        Assert.Equal(1, VersionOf(await ViewAsync(game.Id))); // applied once
        Assert.Single((await GetAsync(game.Url("/events"))).Json.AsArray().Select(e => e!["commandId"]!.GetValue<Guid>()).Distinct());
    }

    [Fact]
    public async Task A2_ResumeRightAfterABotStep_ItsDeterministicIdIsStillRemembered()
    {
        var game = await HttpGame.SeededAsync(this, BotTurnOfAtLeast(3));
        await game.BotStepAsync();
        await game.BotStepAsync();
        var step = game.Log[^1];
        RestartHost();

        var again = await PostAsync(game.Url("/actions"), ActionBody(step.VersionBefore, Wire(step.Command), step.CommandId));

        Assert.Equal(409, again.Code);
        Assert.Equal("ALREADY_APPLIED", again.ProblemCode);
        Assert.Equal(2, VersionOf(await ViewAsync(game.Id)) - game.Start.Version);

        // A bot-turn that races a lost answer is harmless as well: it plays the NEXT step with a new id, once.
        var next = await game.BotStepAsync();
        Assert.Equal(3, next["game"]!["turn"]!["botActions"]!.GetValue<int>());
    }

    // ---- finished games, the list ---------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A5_ResumeOfAFinishedGame_IsStillReadable_WithItsWinner_AndEveryActionIs422_GameFinished()
    {
        var state = OneConquestAway(winner: 1);
        var game = await HttpGame.SeededAsync(this, state);
        var (y, x) = FrontOf(state, 1);
        await game.WinByTheLastConquestAsync(1, y, x);

        await RestartAsync(game, "finished");

        Assert.Equal("Finished", game.View["status"]!.GetValue<string>());
        Assert.Equal(1, game.View["winner"]!.GetValue<int>());
        Assert.Equal("Elimination", game.View["winReason"]!.GetValue<string>());
        Assert.False((await GetAsync(game.Url("/legal-moves"))).Json["hasMoves"]!.GetValue<bool>());
        GameCommand[] attempts = [new EndTurn(0), new EndTurn(1), new Attack(1, y, x), new StartRegroup(1), new MoveAfterConquest(1, 1)];
        foreach (var attempt in attempts)
        {
            var refused = await game.SubmitRawAsync(attempt);
            Assert.Equal(422, refused.Code);
            Assert.Equal("GAME_FINISHED", refused.ProblemCode);
        }

        var bot = await PostAsync(game.Url("/bot-turn"), null);
        Assert.Equal(422, bot.Code);
        Assert.Equal("GAME_FINISHED", bot.ProblemCode);
        await game.VerifyRecordAsync(); // the whole history is still there
    }

    [Fact]
    public async Task A5_TheListAfterARestart_HoldsTheGamesInThePlaceTheyWere()
    {
        var active = await HttpGame.CreateAsync(this, 55, H, H, B);
        var player = new RandomPlayer(3);
        Assert.True(await active.PlayUntilAsync(player, g => g.Local.Version >= 4, cap: 10));
        var oneAway = OneConquestAway(winner: 0);
        var finished = await HttpGame.SeededAsync(this, oneAway);
        var (y, x) = FrontOf(oneAway, 0);
        await finished.WinByTheLastConquestAsync(0, y, x);

        RestartHost();

        var byDefault = (await GetAsync("/api/games")).Json.AsArray();
        var all = (await GetAsync("/api/games?status=all")).Json.AsArray();
        var onlyFinished = (await GetAsync("/api/games?status=Finished")).Json.AsArray();
        Assert.Equal([active.Id], byDefault.Select(g => g!["id"]!.GetValue<Guid>()));
        Assert.Equal([finished.Id], onlyFinished.Select(g => g!["id"]!.GetValue<Guid>()));
        Assert.Equal(2, all.Count);

        var summary = byDefault.Single()!;
        var view = await ViewAsync(active.Id);
        Assert.Equal("Active", summary["status"]!.GetValue<string>());
        Assert.Equal(VersionOf(view), summary["version"]!.GetValue<int>());
        Assert.Equal(view["phase"]!.GetValue<string>(), summary["phase"]!.GetValue<string>());
        Assert.Equal(view["round"]!.GetValue<int>(), summary["round"]!.GetValue<int>());
        Assert.Equal(view["activeSeat"]!.GetValue<int>(), summary["activeSeat"]!.GetValue<int>());
        Assert.True(JsonNode.DeepEquals(view["participants"], summary["participants"]));
        Assert.Equal(0, onlyFinished.Single()!["winner"]!.GetValue<int>());
    }
}
