using System.Text.Json.Nodes;
using Teg.Api.IntegrationTests.Support;
using Teg.Application.Ports;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// The queries over HTTP (A4, A5): a game, the resume list, the legal moves of the active participant, the public history and the map.
/// Games that need a particular state are put in the database through the repository, as the API itself would store them.
/// </summary>
[Collection(PostgresApiReadCollection.Name)]
public class ReadApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    private static GameState Finished(long seed) =>
        Deal(seed, H, B) with { Phase = GamePhase.Finished, Winner = 0, WinReason = WinReason.Elimination, ClosedBy = 0 };

    // ---- GET /api/games/{id} ---------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A4_AGame_ComesBackAsItWasSaved()
    {
        var state = FinishInitialPlacement(DealHumans(9, 3)); // version 6, the hostilities round, in Ataque
        var id = await SeedAsync(state);

        var view = await ViewAsync(id);

        Assert.Equal(id, IdOf(view));
        Assert.Equal(6, VersionOf(view));
        Assert.Equal("Attack", view["phase"]!.GetValue<string>());
        Assert.Equal(1, view["round"]!.GetValue<int>());
        Assert.Equal(state.ActiveSeat, view["activeSeat"]!.GetValue<int>());
        Assert.Equal(state.Territories.Select(t => (t.Id, t.Owner, t.Armies)), view["territories"]!.AsArray().Select(
            t => (t!["id"]!.GetValue<string>(), t["owner"]!.GetValue<int>(), t["armies"]!.GetValue<int>())));
        Assert.Equal(state.Ranking, view["ranking"]!.AsArray().Select(n => n!.GetValue<int>()));
    }

    [Fact]
    public async Task A4_AFinishedGame_ShowsItsWinner_AndNothingPrivate()
    {
        var id = await SeedAsync(Finished(2));

        var view = await ViewAsync(id);

        Assert.Equal("Finished", view["status"]!.GetValue<string>());
        Assert.Equal("Finished", view["phase"]!.GetValue<string>());
        Assert.Equal(0, view["winner"]!.GetValue<int>());
        Assert.Equal("Elimination", view["winReason"]!.GetValue<string>());
        Assert.Null(view["activePrivate"]);
    }

    [Fact]
    public async Task A4_AnUnknownGame_Is404_AsAProblem()
    {
        var unknown = Guid.NewGuid();

        var reply = await GetAsync($"/api/games/{unknown}");

        Assert.Equal(404, reply.Code);
        Assert.Equal("application/problem+json", reply.ContentType);
        Assert.Equal(404, reply.Json["status"]!.GetValue<int>());
        Assert.Equal("NOT_FOUND", reply.ProblemCode);
        Assert.Equal("NOT_FOUND", reply.Json["kind"]!.GetValue<string>());
        Assert.Contains(unknown.ToString(), reply.Json["detail"]!.GetValue<string>());
    }

    [Theory]
    [InlineData("/api/games/not-a-guid")]
    [InlineData("/api/games/123")]
    [InlineData("/api/games/not-a-guid/legal-moves")]
    [InlineData("/api/games/not-a-guid/events")]
    public async Task A4_AMalformedGameId_Is404_AsAProblem_Too(string url)
    {
        var reply = await GetAsync(url);

        Assert.Equal(404, reply.Code);
        Assert.Equal("application/problem+json", reply.ContentType);
        Assert.Equal("NOT_FOUND", reply.ProblemCode);
    }

    [Fact]
    public async Task A4_ARouteThatDoesNotExist_Is404_AsAProblem_Too()
    {
        var reply = await GetAsync("/api/nothing-here");

        Assert.Equal(404, reply.Code);
        Assert.Equal("application/problem+json", reply.ContentType);
        Assert.Equal("NOT_FOUND", reply.ProblemCode);
    }

    // ---- GET /api/games?status= ------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A5_TheList_HoldsTheActiveGames_TheMostRecentlyChangedFirst()
    {
        var first = await CreateAsync(1, H, B);
        var second = await CreateAsync(2, H, B);
        var third = await CreateAsync(3, H, H, B);

        var listed = (await GetAsync("/api/games")).Json.AsArray();

        Assert.Equal([IdOf(third), IdOf(second), IdOf(first)], listed.Select(g => IdOf(g!)));

        // A change to the oldest game puts it first: "most recently changed", not "most recently created".
        var moved = await SubmitOkAsync(first, await PlaceFirstPoolAsync(first));
        Assert.Equal(1, VersionOf(moved["game"]!));

        listed = (await GetAsync("/api/games")).Json.AsArray();
        Assert.Equal([IdOf(first), IdOf(third), IdOf(second)], listed.Select(g => IdOf(g!)));
        Assert.Equal(1, listed[0]!["version"]!.GetValue<int>());
    }

    [Fact]
    public async Task A5_ASummary_HasEnoughToRecogniseTheGame_AndKnowWhoseTurnItIs()
    {
        var created = await CreateAsync(4, H, B, B);

        var summary = (await GetAsync("/api/games")).Json.AsArray().Single()!;

        Assert.Equal(
            ["activeSeat", "id", "participants", "phase", "round", "status", "version", "winner"],
            summary.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal));
        Assert.Equal(IdOf(created), IdOf(summary));
        Assert.Equal("Active", summary["status"]!.GetValue<string>());
        Assert.Equal("InitialPlacement", summary["phase"]!.GetValue<string>());
        Assert.Equal(created["activeSeat"]!.GetValue<int>(), summary["activeSeat"]!.GetValue<int>());
        Assert.Equal(["Jugador 1", "Jugador 2", "Jugador 3"], summary["participants"]!.AsArray().Select(p => p!["name"]!.GetValue<string>()));
        Assert.Null(summary["winner"]);
    }

    [Fact]
    public async Task A5_TheStatusFilter_ChoosesActiveFinishedOrAll_AndDefaultsToActive()
    {
        var active = await CreateAsync(1, H, B);
        var finished = await SeedAsync(Finished(8));

        var ids = async (string query) => (await GetAsync($"/api/games{query}")).Json.AsArray().Select(g => IdOf(g!)).ToArray();

        Assert.Equal([IdOf(active)], await ids(""));
        Assert.Equal([IdOf(active)], await ids("?status=active"));
        Assert.Equal([finished], await ids("?status=finished"));
        Assert.Equal(new[] { finished, IdOf(active) }.Order(), (await ids("?status=all")).Order());
        Assert.Equal("Finished", (await GetAsync("/api/games?status=finished")).Json[0]!["status"]!.GetValue<string>());
        Assert.Equal(0, (await GetAsync("/api/games?status=finished")).Json[0]!["winner"]!.GetValue<int>());
    }

    [Fact]
    public async Task A5_TheStatusFilter_IsCaseInsensitive()
    {
        var finished = await SeedAsync(Finished(8));

        foreach (var spelling in new[] { "Finished", "FINISHED", "fInIsHeD" })
        {
            var reply = await GetAsync($"/api/games?status={spelling}");

            Assert.Equal(200, reply.Code);
            Assert.Equal([finished], reply.Json.AsArray().Select(g => IdOf(g!)));
        }

        Assert.Equal(400, (await GetAsync("/api/games?status=1")).Code); // a number is not a name
    }

    [Fact]
    public async Task A5_AnUnknownStatus_Is400_AsAProblem()
    {
        var reply = await GetAsync("/api/games?status=bogus");

        Assert.Equal(400, reply.Code);
        Assert.Equal("application/problem+json", reply.ContentType);
        Assert.Equal("VALIDATION", reply.ProblemCode);
    }

    [Fact]
    public async Task A5_WithNoGames_TheListIsEmpty()
    {
        var reply = await GetAsync("/api/games");

        Assert.Equal(200, reply.Code);
        Assert.Empty(reply.Json.AsArray());
        Assert.Equal("[]", reply.Body);
    }

    // ---- GET /api/map ----------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task M_TheMap_Has50Territories_6Continents_AndTheBorders()
    {
        var reply = await GetAsync("/api/map");

        Assert.Equal(200, reply.Code);
        var map = reply.Json;
        Assert.Equal(["borders", "continents", "territories"], map.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal));
        Assert.Equal(50, map["territories"]!.AsArray().Count);
        Assert.Equal(6, map["continents"]!.AsArray().Count);
        var borders = map["borders"]!.AsArray();
        Assert.Equal(86, borders.Count);
        Assert.Equal(63, borders.Count(b => b!["type"]!.GetValue<string>() == "land"));
        Assert.Equal(23, borders.Count(b => b!["type"]!.GetValue<string>() == "bridge"));
    }

    [Fact]
    public async Task M_TheMap_IsTheOneTheEngineUses()
    {
        var map = (await GetAsync("/api/map")).Json;

        Assert.Equal(
            Map.Territories.Select(t => (t.Id, t.Name, t.ContinentId, t.Symbol.ToString().ToLowerInvariant())),
            map["territories"]!.AsArray().Select(t => (
                t!["id"]!.GetValue<string>(), t["name"]!.GetValue<string>(), t["continent"]!.GetValue<string>(), t["symbol"]!.GetValue<string>())));
        Assert.Equal(
            Map.Continents.Select(c => (c.Id, c.Name, c.Bonus, string.Join(",", c.TerritoryIds))),
            map["continents"]!.AsArray().Select(c => (
                c!["id"]!.GetValue<string>(), c["name"]!.GetValue<string>(), c["bonus"]!.GetValue<int>(),
                string.Join(",", c["territories"]!.AsArray().Select(id => id!.GetValue<string>())))));
        Assert.Equal(
            Map.Borders.Select(b => (b.A, b.B, b.Kind.ToString().ToLowerInvariant())),
            map["borders"]!.AsArray().Select(b => (b!["a"]!.GetValue<string>(), b["b"]!.GetValue<string>(), b["type"]!.GetValue<string>())));
        Assert.Equal([7, 5, 5, 3, 3, 2], map["continents"]!.AsArray().Select(c => c!["bonus"]!.GetValue<int>()).OrderByDescending(n => n));
        Assert.Equal([17, 17, 16], map["territories"]!.AsArray().GroupBy(t => t!["symbol"]!.GetValue<string>()).Select(g => g.Count()).OrderByDescending(n => n));
    }

    // ---- GET /api/games/{id}/legal-moves ---------------------------------------------------------------------------------------

    [Theory]
    [InlineData(2, 6)]
    [InlineData(3, 5)]
    [InlineData(4, 5)]
    public async Task A4_InInitialPlacement_TheLegalMoves_AreTheOnePoolOfTheRound(int participants, int armies)
    {
        var view = await CreateAsync(6, Enumerable.Range(0, participants).Select(seat => seat == 0 ? H : B).ToArray());
        var active = view["activeSeat"]!.GetValue<int>();

        var moves = await LegalMovesAsync(view);

        Assert.Equal(active, moves["seat"]!.GetValue<int>());
        Assert.Equal("InitialPlacement", moves["phase"]!.GetValue<string>());
        Assert.True(moves["canPlace"]!.GetValue<bool>());
        Assert.True(moves["mustPlaceAll"]!.GetValue<bool>());
        Assert.False(moves["canEndTurn"]!.GetValue<bool>());
        Assert.False(moves["canStartRegroup"]!.GetValue<bool>());
        Assert.False(moves["tradeMandatory"]!.GetValue<bool>());
        Assert.True(moves["hasMoves"]!.GetValue<bool>());
        var pool = Assert.Single(moves["pools"]!.AsArray())!;
        Assert.Null(pool["continentId"]);
        Assert.Equal(armies, pool["armies"]!.GetValue<int>());
        var owned = view["territories"]!.AsArray().Where(t => t!["owner"]!.GetValue<int>() == active).Select(t => t!["id"]!.GetValue<string>());
        Assert.Equal(owned.Order(), pool["territoryIds"]!.AsArray().Select(id => id!.GetValue<string>()).Order());
        Assert.Empty(moves["trades"]!.AsArray());
        Assert.Empty(moves["attacks"]!.AsArray());
        Assert.Empty(moves["regroups"]!.AsArray());
        Assert.Null(moves["occupation"]);
    }

    [Fact]
    public async Task A4_TheLegalMoves_FollowThePhase_FromTheSecondRoundOfPlacement()
    {
        var view = await CreateAsync(6, H, B);
        var first = await PlaceFirstPoolAsync(view);
        view = (await SubmitOkAsync(view, first))["game"]!;

        var moves = await LegalMovesAsync(view);

        Assert.Equal(view["activeSeat"]!.GetValue<int>(), moves["seat"]!.GetValue<int>()); // the turn passed to the other participant
        Assert.Equal(6, moves["pools"]![0]!["armies"]!.GetValue<int>());
    }

    [Fact]
    public async Task A4_InAtaque_TheLegalMoves_ListTheAttacksAndTheWaysToLeaveThePhase()
    {
        var state = FinishInitialPlacement(DealHumans(9, 2));
        var id = await SeedAsync(state);
        var expected = LegalMoves.For(state, Map);

        var moves = (await GetAsync($"/api/games/{id}/legal-moves")).Json;

        Assert.Equal("Attack", moves["phase"]!.GetValue<string>());
        Assert.True(moves["canStartRegroup"]!.GetValue<bool>());
        Assert.True(moves["canEndTurn"]!.GetValue<bool>());
        Assert.False(moves["canPlace"]!.GetValue<bool>());
        Assert.Empty(moves["pools"]!.AsArray());
        Assert.NotEmpty(expected.Attacks);
        Assert.Equal(
            expected.Attacks.Select(a => (a.From, a.To)),
            moves["attacks"]!.AsArray().Select(a => (a!["from"]!.GetValue<string>(), a["to"]!.GetValue<string>())));
        Assert.Null(moves["occupation"]);
    }

    [Fact]
    public async Task A4_InReagrupe_TheLegalMoves_ListTheRegroupsWithTheirLimit()
    {
        var state = InReagrupe();
        var id = await SeedAsync(state);
        var expected = LegalMoves.For(state, Map);

        var moves = (await GetAsync($"/api/games/{id}/legal-moves")).Json;

        Assert.Equal("Regroup", moves["phase"]!.GetValue<string>());
        Assert.False(moves["canStartRegroup"]!.GetValue<bool>());
        Assert.True(moves["canEndTurn"]!.GetValue<bool>());
        Assert.Empty(moves["attacks"]!.AsArray());
        Assert.NotEmpty(expected.Regroups);
        Assert.Equal(
            expected.Regroups.Select(r => (r.From, r.To, r.MaxArmies)),
            moves["regroups"]!.AsArray().Select(r => (r!["from"]!.GetValue<string>(), r["to"]!.GetValue<string>(), r["maxArmies"]!.GetValue<int>())));
    }

    [Fact]
    public async Task A4_AConquestPending_ShowsOnlyTheOccupationRange()
    {
        var start = FinishInitialPlacement(DealHumans(9, 2));
        var attacker = start.ActiveSeat;
        var from = start.Territories.Where(t => t.Owner == attacker && t.Armies >= 4).Select(t => t.Id).First();
        var to = Map.Neighbors(from).First(n => start.FindTerritory(n)!.Owner != attacker);
        // A defender of one army and an attacker of 7: the conquest is certain within a few attacks; the state is built with the real engine.
        var state = start with
        {
            Territories = start.Territories.Select(t => t.Id == from ? t with { Armies = 30 } : t.Id == to ? t with { Armies = 1 } : t).ToValueArray(),
        };
        while (state.Turn.PendingConquest is null)
        {
            state = Advance(state, new Attack(attacker, from, to));
        }

        var id = await SeedAsync(state);

        var moves = (await GetAsync($"/api/games/{id}/legal-moves")).Json;

        var range = moves["occupation"]!;
        Assert.Equal(1, range["min"]!.GetValue<int>());
        Assert.Equal(3, range["max"]!.GetValue<int>());
        Assert.Empty(moves["attacks"]!.AsArray());
        Assert.False(moves["canEndTurn"]!.GetValue<bool>());
        Assert.False(moves["canStartRegroup"]!.GetValue<bool>());
        var view = await ViewAsync(id);
        Assert.Equal(from, view["turn"]!["pendingConquest"]!["from"]!.GetValue<string>());
        Assert.Equal(to, view["turn"]!["pendingConquest"]!["to"]!.GetValue<string>());
    }

    [Fact]
    public async Task A4_InRefuerzo_TheLegalMoves_ShowThePoolsAndTheTradesOfTheHand()
    {
        var state = WithHand(ReachRefuerzo(), ATradeableHand());
        var id = await SeedAsync(state);
        var expected = LegalMoves.For(state, Map);

        var moves = (await GetAsync($"/api/games/{id}/legal-moves")).Json;

        Assert.Equal("Reinforcement", moves["phase"]!.GetValue<string>());
        Assert.False(moves["canEndTurn"]!.GetValue<bool>());
        Assert.False(moves["mustPlaceAll"]!.GetValue<bool>());
        Assert.Equal(expected.Pools.Select(p => (p.ContinentId, p.Armies, string.Join(",", p.TerritoryIds))), moves["pools"]!.AsArray().Select(
            p => (p!["continentId"]?.GetValue<string>(), p["armies"]!.GetValue<int>(), string.Join(",", p["territoryIds"]!.AsArray().Select(t => t!.GetValue<string>())))));
        var trade = Assert.Single(expected.Trades);
        var shown = Assert.Single(moves["trades"]!.AsArray())!;
        Assert.Equal(trade.Cards, shown["cards"]!.AsArray().Select(c => c!.GetValue<string>()));
        Assert.Equal(4, shown["armies"]!.GetValue<int>());
        Assert.Equal(trade.Armies, shown["armies"]!.GetValue<int>());
    }

    [Fact]
    public async Task A4_AFinishedGame_HasNoLegalMoves()
    {
        var id = await SeedAsync(Finished(2));

        var moves = (await GetAsync($"/api/games/{id}/legal-moves")).Json;

        Assert.False(moves["hasMoves"]!.GetValue<bool>());
        Assert.Equal("Finished", moves["phase"]!.GetValue<string>());
        Assert.Empty(moves["pools"]!.AsArray());
    }

    [Fact]
    public async Task A4_TheLegalMoves_OfAnUnknownGame_Are404()
    {
        var reply = await GetAsync($"/api/games/{Guid.NewGuid()}/legal-moves");

        Assert.Equal(404, reply.Code);
        Assert.Equal("NOT_FOUND", reply.ProblemCode);
    }

    // ---- GET /api/games/{id}/events --------------------------------------------------------------------------------------------

    [Fact]
    public async Task A5_ANewGame_HasNoHistory_AnUnknownGame_Is404()
    {
        var view = await CreateAsync(1, H, B);

        var reply = await GetAsync(GameUrl(view, "/events"));

        Assert.Equal(200, reply.Code);
        Assert.Equal("[]", reply.Body);
        Assert.Equal(404, (await GetAsync($"/api/games/{Guid.NewGuid()}/events")).Code);
    }

    [Fact]
    public async Task A5_TheHistory_ListsTheEventsOfEveryAction_InOrder_AndAfterSeqFiltersThem()
    {
        var view = await CreateAsync(1, H, B);
        var first = await SubmitOkAsync(view, await PlaceFirstPoolAsync(view));
        var second = await SubmitOkAsync(first["game"]!, await PlaceFirstPoolAsync(first["game"]!));

        var history = (await GetAsync(GameUrl(view, "/events"))).Json.AsArray();

        var seqs = history.Select(e => e!["seq"]!.GetValue<int>()).ToArray();
        Assert.Equal(Enumerable.Range(1, seqs.Length), seqs);
        Assert.Equal(first["events"]!.AsArray().Count + second["events"]!.AsArray().Count, history.Count);
        Assert.Equal("InitialArmiesPlaced", history[0]!["event"]!["type"]!.GetValue<string>());
        Assert.Equal(1, history[0]!["version"]!.GetValue<int>());
        Assert.Equal(2, history[^1]!["version"]!.GetValue<int>());
        Assert.Equal(["actorSeat", "commandId", "event", "seq", "version"], history[0]!.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal));
        Assert.Equal(history[0]!["actorSeat"]!.GetValue<int>(), history[0]!["event"]!["seat"]!.GetValue<int>());

        var after = (await GetAsync(GameUrl(view, $"/events?afterSeq={first["events"]!.AsArray().Count}"))).Json.AsArray();
        Assert.Equal(second["events"]!.AsArray().Count, after.Count);
        Assert.Equal(first["events"]!.AsArray().Count + 1, after[0]!["seq"]!.GetValue<int>());
        Assert.Empty((await GetAsync(GameUrl(view, $"/events?afterSeq={seqs.Length}"))).Json.AsArray());
    }

    [Fact]
    public async Task A5_ABadAfterSeq_Is400()
    {
        var view = await CreateAsync(1, H, B);

        var reply = await GetAsync(GameUrl(view, "/events?afterSeq=abc"));

        Assert.Equal(400, reply.Code);
        Assert.Equal("VALIDATION", reply.ProblemCode);
    }

    [Fact]
    public async Task R2_TheHistory_HidesWhichCardWasDrawnOrInherited_AndDropsTheObjectiveFallback()
    {
        var start = DealHumans(5, 3);
        var id = await SeedAsync(start);
        var command = WholePool(start);
        var placedOn = ((PlaceInitialArmies)command).Placements[0].TerritoryId;
        var others = Map.Territories.Select(t => t.Id).Where(t => t != placedOn).ToArray(); // ids that appear nowhere else in the history
        var (drawn, inheritedA, inheritedB) = (others[7], others[3], others[4]);
        var change = ChangeFor(start, command);
        change = change with
        {
            Events =
            [
                .. change.Events,
                new CardAwarded(0, drawn),
                new ObjectiveFellBackToCommon(1),
                new MissionFulfilled(0, 1),
                new MissionDecisionMade(0, KeepPlaying: true),
                new ParticipantEliminated(2, 0, new ValueArray<string>([inheritedA, inheritedB])),
                new GameWon(0, WinReason.Elimination),
            ],
        };
        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(id, change));

        var reply = await GetAsync($"/api/games/{id}/events");

        var history = reply.Json.AsArray();
        var kinds = history.Select(e => e!["event"]!["type"]!.GetValue<string>()).ToArray();
        Assert.DoesNotContain("ObjectiveFellBackToCommon", kinds);
        Assert.DoesNotContain("MissionFulfilled", kinds);
        Assert.DoesNotContain("MissionDecisionMade", kinds);
        Assert.Contains("GameWon", kinds);
        var awarded = history.Single(e => e!["event"]!["type"]!.GetValue<string>() == "CardAwarded")!["event"]!;
        Assert.Equal(string.Empty, awarded["card"]!.GetValue<string>());
        var eliminated = history.Single(e => e!["event"]!["type"]!.GetValue<string>() == "ParticipantEliminated")!["event"]!;
        Assert.Equal(["", ""], eliminated["inheritedCards"]!.AsArray().Select(c => c!.GetValue<string>()));
        Assert.DoesNotContain($"\"{drawn}\"", reply.Body);
        Assert.DoesNotContain($"\"{inheritedA}\"", reply.Body);
        Assert.DoesNotContain($"\"{inheritedB}\"", reply.Body);

        // The dropped events (the fallback and the two private ones of the missions) leave NO hole in the sequence (a hole would tell the
        // table that something was dropped); the store still has them.
        var seqs = history.Select(e => e!["seq"]!.GetValue<int>()).ToArray();
        Assert.Equal(Enumerable.Range(1, seqs.Length), seqs);
        Assert.Equal(seqs.Length + 3, await ScalarAsync<long>("SELECT count(*) FROM game_events WHERE game_id = @id", ("id", id)));
    }

}
