using System.Text.Json.Nodes;
using Teg.Api.IntegrationTests.Support;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// <c>POST /api/games/{id}/actions</c> (A2, A4) through the real host. Every accepted action is played in step with the engine
/// itself (the same command applied to the same state locally): the answer must carry the same state the engine made. Refused actions
/// are 4xx ProblemDetails with the engine's code and leave the database exactly as it was.
/// </summary>
[Collection(PostgresApiActionsCollection.Name)]
public class ActionsApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    // ---- the happy path ----------------------------------------------------------------------------------------------------------

    [Theory]
    [InlineData(2, 21L)]
    [InlineData(3, 22L)]
    public async Task A2_TheWholeInitialPlacement_IsPlayedOverHttp_EachActionBumpsTheVersion(int participants, long seed)
    {
        var kinds = Enumerable.Repeat(H, participants).ToArray();
        var local = DealLocally(seed, kinds);
        var view = await CreateAsync(seed, kinds);
        var seatsInOrder = new List<int>();

        for (var step = 1; local.Phase == GamePhase.InitialPlacement; step++)
        {
            var command = await PlaceFirstPoolAsync(view);
            seatsInOrder.Add(command.Seat);
            Assert.Equal(local.ActiveSeat, command.Seat);

            var answer = await SubmitOkAsync(view, command);

            local = Advance(local, command);
            Assert.Equal(step, VersionOf(answer["game"]!));
            AssertMatches(answer["game"]!, local);
            var events = answer["events"]!.AsArray();
            Assert.NotEmpty(events);
            Assert.Equal("InitialArmiesPlaced", events[0]!["type"]!.GetValue<string>());
            Assert.Equal(command.Seat, events[0]!["seat"]!.GetValue<int>());
            Assert.Equal(((PlaceInitialArmies)command).Placements.Count, events[0]!["placements"]!.AsArray().Count);
            Assert.NotEqual(view["territories"]!.ToJsonString(), answer["game"]!["territories"]!.ToJsonString());

            // What the answer shows is what was saved.
            Assert.Equal(answer["game"]!.ToJsonString(), (await ViewAsync(view)).ToJsonString());
            view = answer["game"]!;
        }

        // Two rounds around the table, from rank 1, in table order.
        Assert.Equal(participants * 2, seatsInOrder.Count);
        Assert.Equal(seatsInOrder.Take(participants), seatsInOrder.Skip(participants));
        Assert.Equal(local.TableOrder, seatsInOrder.Take(participants));
        Assert.Equal("Attack", view["phase"]!.GetValue<string>());
        Assert.Equal(1, view["round"]!.GetValue<int>());
        Assert.Equal(local.FirstSeat, view["activeSeat"]!.GetValue<int>());
        Assert.Equal(
            local.Territories.Sum(t => t.Armies),
            view["territories"]!.AsArray().Sum(t => t!["armies"]!.GetValue<int>()));
    }

    [Fact]
    public async Task A2_TheFirstTurn_StartRegroup_ThenEndTurn_PassesTheTurnOn()
    {
        var local = FinishInitialPlacement(DealHumans(9, 2));
        var id = await SeedAsync(local);
        var view = await ViewAsync(id);
        var first = local.ActiveSeat;

        var started = await SubmitOkAsync(view, new StartRegroup(first));
        local = Advance(local, new StartRegroup(first));
        AssertMatches(started["game"]!, local);
        Assert.Equal("Regroup", started["game"]!["phase"]!.GetValue<string>());
        var phaseChange = started["events"]!.AsArray().Single(e => e!["type"]!.GetValue<string>() == "PhaseChanged")!;
        Assert.Equal(("Attack", "Regroup"), (phaseChange["from"]!.GetValue<string>(), phaseChange["to"]!.GetValue<string>()));

        var ended = await SubmitOkAsync(started["game"]!, new EndTurn(first));
        local = Advance(local, new EndTurn(first));
        AssertMatches(ended["game"]!, local);
        Assert.NotEqual(first, ended["game"]!["activeSeat"]!.GetValue<int>());
        var kinds = ended["events"]!.AsArray().Select(e => e!["type"]!.GetValue<string>()).ToArray();
        Assert.Contains("TurnEnded", kinds);
        Assert.Contains("TurnStarted", kinds);
        Assert.Equal(local.Version, VersionOf(ended["game"]!));
        Assert.Equal(started["game"]!["version"]!.GetValue<int>() + 1, VersionOf(ended["game"]!));
    }

    [Fact]
    public async Task A2_AnAttack_ThenTheOccupation_AreResolvedByTheEngine_WithTheDiceInTheEvents()
    {
        var start = FinishInitialPlacement(DealHumans(9, 2));
        var attacker = start.ActiveSeat;
        var firstAttack = Teg.Domain.Rules.LegalMoves.For(start, Map).Attacks[0];
        var local = start with
        {
            Territories = start.Territories.Select(t =>
                t.Id == firstAttack.From ? t with { Armies = 30 } : t.Id == firstAttack.To ? t with { Armies = 1 } : t).ToValueArray(),
        };
        var view = await ViewAsync(await SeedAsync(local));
        var attack = new Attack(attacker, firstAttack.From, firstAttack.To);

        var attacks = 0;
        while (local.Turn.PendingConquest is null)
        {
            var expected = ApplyOk(local, attack);
            var answer = await SubmitOkAsync(view, attack);

            local = expected.State;
            attacks++;
            AssertMatches(answer["game"]!, local);
            var resolved = (AttackResolved)expected.Events[0];
            var shown = answer["events"]![0]!;
            Assert.Equal("AttackResolved", shown["type"]!.GetValue<string>());
            Assert.Equal(resolved.AttackerDice, shown["attackerDice"]!.AsArray().Select(d => d!.GetValue<int>()));
            Assert.Equal(resolved.DefenderDice, shown["defenderDice"]!.AsArray().Select(d => d!.GetValue<int>()));
            Assert.Equal((resolved.AttackerLosses, resolved.DefenderLosses), (shown["attackerLosses"]!.GetValue<int>(), shown["defenderLosses"]!.GetValue<int>()));
            Assert.Equal((firstAttack.From, firstAttack.To), (shown["from"]!.GetValue<string>(), shown["to"]!.GetValue<string>()));
            Assert.All(shown["attackerDice"]!.AsArray(), die => Assert.InRange(die!.GetValue<int>(), 1, 6));
            view = answer["game"]!;
            Assert.InRange(attacks, 1, 60);
        }

        // The conquest is pending: the view says so, the legal moves offer only the occupation.
        Assert.Equal(firstAttack.To, view["turn"]!["pendingConquest"]!["to"]!.GetValue<string>());
        var moves = await LegalMovesAsync(view);
        Assert.Equal((1, 3), (moves["occupation"]!["min"]!.GetValue<int>(), moves["occupation"]!["max"]!.GetValue<int>()));

        var occupy = new MoveAfterConquest(attacker, 2);
        var occupied = await SubmitOkAsync(view, occupy);
        local = Advance(local, occupy);
        AssertMatches(occupied["game"]!, local);
        Assert.Null(occupied["game"]!["turn"]!["pendingConquest"]);
        var moved = occupied["events"]!.AsArray().Single(e => e!["type"]!.GetValue<string>() == "ArmiesMovedAfterConquest")!;
        Assert.Equal((firstAttack.From, firstAttack.To, 2), (moved["from"]!.GetValue<string>(), moved["to"]!.GetValue<string>(), moved["armies"]!.GetValue<int>()));
        Assert.Equal(attacker, occupied["game"]!["territories"]!.AsArray().Single(t => t!["id"]!.GetValue<string>() == firstAttack.To)!["owner"]!.GetValue<int>());
    }

    [Fact]
    public async Task A2_ARegroup_MovesTheArmies_AndAnExcessIsRefusedWithTheEnginesCode()
    {
        var local = InReagrupe();
        var view = await ViewAsync(await SeedAsync(local));
        var option = (await LegalMovesAsync(view))["regroups"]![0]!;
        var (from, to, max) = (option["from"]!.GetValue<string>(), option["to"]!.GetValue<string>(), option["maxArmies"]!.GetValue<int>());
        Assert.True(max >= 2);

        var tooMany = new Regroup(local.ActiveSeat, from, to, max + 1);
        var refused = await SubmitAsync(view, tooMany);
        Assert.Equal(422, refused.Code);
        Assert.Equal(GameEngineCode(local, tooMany), refused.ProblemCode);

        var regroup = new Regroup(local.ActiveSeat, from, to, 2);
        var answer = await SubmitOkAsync(view, regroup);
        local = Advance(local, regroup);
        AssertMatches(answer["game"]!, local);
        var moved = Assert.Single(answer["events"]!.AsArray())!;
        Assert.Equal("ArmiesRegrouped", moved["type"]!.GetValue<string>());
        Assert.Equal((from, to, 2), (moved["from"]!.GetValue<string>(), moved["to"]!.GetValue<string>(), moved["armies"]!.GetValue<int>()));
        Assert.Equal(
            2,
            answer["game"]!["territories"]!.AsArray().Single(t => t!["id"]!.GetValue<string>() == to)!["armies"]!.GetValue<int>()
            - view["territories"]!.AsArray().Single(t => t!["id"]!.GetValue<string>() == to)!["armies"]!.GetValue<int>());
    }

    [Fact]
    public async Task A2_ATrade_ThenTheReinforcements_AreSpentByTheEngine()
    {
        var local = WithHand(ReachRefuerzo(), ATradeableHand());
        var view = await ViewAsync(await SeedAsync(local));
        var seat = local.ActiveSeat;
        Assert.Equal(3, view["activePrivate"]!["cards"]!.AsArray().Count); // the active participant sees their hand

        var trade = new TradeCards(seat, ATradeableHand().ToValueArray());
        var traded = await SubmitOkAsync(view, trade);
        local = Advance(local, trade);
        AssertMatches(traded["game"]!, local);
        var shown = Assert.Single(traded["events"]!.AsArray())!;
        Assert.Equal("CardsTraded", shown["type"]!.GetValue<string>());
        Assert.Equal(4, shown["armies"]!.GetValue<int>());
        Assert.Equal(ATradeableHand(), shown["cards"]!.AsArray().Select(c => c!.GetValue<string>()));
        Assert.Empty(traded["game"]!["activePrivate"]!["cards"]!.AsArray());
        Assert.Equal(1, traded["game"]!["participants"]![seat]!["tradesDone"]!.GetValue<int>());

        var place = await PlaceFirstPoolAsync(traded["game"]!);
        Assert.IsType<PlaceReinforcements>(place);
        var placed = await SubmitOkAsync(traded["game"]!, place);
        local = Advance(local, place);
        AssertMatches(placed["game"]!, local);
        Assert.Equal("ReinforcementsPlaced", placed["events"]![0]!["type"]!.GetValue<string>());
    }

    // ---- every command binds -----------------------------------------------------------------------------------------------------

    [Theory]
    [InlineData("PlaceReinforcements", ",\"placements\":[{\"territoryId\":\"x\",\"armies\":1}]")]
    [InlineData("TradeCards", ",\"cards\":[\"a\",\"b\",\"c\"]")]
    [InlineData("StartRegroup", "")]
    [InlineData("Attack", ",\"from\":\"a\",\"to\":\"b\"")]
    [InlineData("Regroup", ",\"from\":\"a\",\"to\":\"b\",\"armies\":1")]
    [InlineData("MoveAfterConquest", ",\"armies\":1")]
    [InlineData("EndTurn", "")]
    public async Task A2_EveryKindOfCommand_IsUnderstood_AndJudgedByTheEngine(string type, string fields)
    {
        var view = await CreateAsync(3, H, B);
        var seat = view["activeSeat"]!.GetValue<int>();
        var body = $"{{\"expectedVersion\":0,\"commandId\":\"{Guid.NewGuid()}\",\"command\":{{\"type\":\"{type}\",\"seat\":{seat}{fields}}}}}";

        var reply = await PostRawAsync(GameUrl(view, "/actions"), body);

        // 422, not 400: the body was a well-formed command, and it is the rules (wrong phase) that refuse it.
        Assert.True(reply.Code == 422, reply.Describe());
        Assert.Equal("RULE_VIOLATION", reply.Json["kind"]!.GetValue<string>());
        Assert.Equal("WRONG_PHASE", reply.ProblemCode);
    }

    [Fact]
    public async Task A2_TheTypeMayComeAnywhereInTheCommand()
    {
        var view = await CreateAsync(3, H, B);
        var seat = view["activeSeat"]!.GetValue<int>();

        var reply = await PostRawAsync(
            GameUrl(view, "/actions"),
            $"{{\"command\":{{\"seat\":{seat},\"type\":\"EndTurn\"}},\"commandId\":\"{Guid.NewGuid()}\",\"expectedVersion\":0}}");

        Assert.Equal(422, reply.Code);
        Assert.Equal("WRONG_PHASE", reply.ProblemCode);
    }

    // ---- 422: the rules refuse -----------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A4_ARefusedAction_Is422_WithTheEnginesCode_SavesNothing_AndKeepsItsId()
    {
        var local = DealLocally(3, H, B);
        var view = await CreateAsync(3, H, B);
        var seat = local.ActiveSeat;
        var other = 1 - seat;
        var owned = local.Territories.Where(t => t.Owner == seat).Select(t => t.Id).ToArray();
        var notOwned = local.Territories.First(t => t.Owner != seat).Id;
        var pool = LegalMovesOf(local).Pools[0].Armies;
        var before = await SnapshotAsync(IdOf(view));

        (string Why, GameCommand Command)[] refused =
        [
            ("EndTurn while placing", new EndTurn(seat)),
            ("an attack while placing", new Attack(seat, owned[0], notOwned)),
            ("a regroup while placing", new Regroup(seat, owned[0], owned[1], 1)),
            ("reinforcements while placing", new PlaceReinforcements(seat, Put(owned[0], pool))),
            ("somebody else's turn", new PlaceInitialArmies(other, Put(owned[0], pool))),
            ("armies on an enemy country", new PlaceInitialArmies(seat, Put(notOwned, pool))),
            ("too few armies", new PlaceInitialArmies(seat, Put(owned[0], pool - 1))),
            ("too many armies", new PlaceInitialArmies(seat, Put(owned[0], pool + 1))),
            ("a country that does not exist", new PlaceInitialArmies(seat, Put("atlantida", pool))),
        ];

        var codes = new List<string>();
        foreach (var (why, command) in refused)
        {
            var commandId = Guid.NewGuid();
            var reply = await SubmitAsync(view, command, commandId);

            Assert.True(reply.Code == 422, $"{why}: {reply.Describe()}");
            Assert.Equal("application/problem+json", reply.ContentType);
            Assert.Equal(422, reply.Json["status"]!.GetValue<int>());
            Assert.Equal("RULE_VIOLATION", reply.Json["kind"]!.GetValue<string>());
            Assert.Equal(GameEngineCode(local, command), reply.ProblemCode); // the engine's code, as it is
            Assert.False(string.IsNullOrWhiteSpace(reply.Json["detail"]?.GetValue<string>()));
            codes.Add(reply.ProblemCode!);
        }

        Assert.Equal("WRONG_PHASE", codes[0]);
        Assert.True(codes.Distinct().Count() >= 4, $"The codes differ from case to case: {string.Join(", ", codes)}");
        Assert.Equal(before, await SnapshotAsync(IdOf(view))); // nothing saved: not the game, not the history, not one command id
        Assert.Equal(0, VersionOf(await ViewAsync(view)));

        // A refused action does not use up its id: the same id can carry the valid action.
        var reused = Guid.NewGuid();
        Assert.Equal(422, (await SubmitAsync(view, new EndTurn(seat), reused)).Code);
        var accepted = await SubmitAsync(view, await PlaceFirstPoolAsync(view), reused);
        Assert.Equal(200, accepted.Code);
    }

    [Fact]
    public async Task A4_AnActionOnAFinishedGame_Is422_GameFinished()
    {
        var finished = DealLocally(2, H, B) with { Phase = GamePhase.Finished, Winner = 0, WinReason = WinReason.Elimination, ClosedBy = 0 };
        var view = await ViewAsync(await SeedAsync(finished));

        var reply = await SubmitAsync(view, new EndTurn(finished.ActiveSeat));

        Assert.Equal(422, reply.Code);
        Assert.Equal("GAME_FINISHED", reply.ProblemCode);
        Assert.Equal("RULE_VIOLATION", reply.Json["kind"]!.GetValue<string>());
    }

    [Fact]
    public async Task A4_AnActionOnAnUnknownGame_Is404()
    {
        var reply = await PostAsync(
            $"/api/games/{Guid.NewGuid()}/actions",
            ActionBody(0, Wire(new EndTurn(0))));

        Assert.Equal(404, reply.Code);
        Assert.Equal("NOT_FOUND", reply.ProblemCode);
        Assert.Equal("application/problem+json", reply.ContentType);
    }

    // ---- 400: the request is not a command --------------------------------------------------------------------------------------------

    private const string Id = "6f1c1f0e-2b5e-4c53-9a53-0d3f8c5a7e11";

    public static TheoryData<string, string> NotACommand => new()
    {
        { "an unknown type", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"type\":\"Teleport\",\"seat\":0}}}}" },
        { "a type in the wrong case", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"type\":\"endturn\",\"seat\":0}}}}" },
        { "no type", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"seat\":0}}}}" },
        { "a null type", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"type\":null,\"seat\":0}}}}" },
        { "a type that is a number", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"type\":3,\"seat\":0}}}}" },
        { "a command that is null", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":null}}" },
        { "no command", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\"}}" },
        { "a command id that is not a uuid", "{\"expectedVersion\":0,\"commandId\":\"abc\",\"command\":{\"type\":\"EndTurn\",\"seat\":0}}" },
        { "no command id", "{\"expectedVersion\":0,\"command\":{\"type\":\"EndTurn\",\"seat\":0}}" },
        { "no expected version", $"{{\"commandId\":\"{Id}\",\"command\":{{\"type\":\"EndTurn\",\"seat\":0}}}}" },
        { "an expected version that is text", $"{{\"expectedVersion\":\"x\",\"commandId\":\"{Id}\",\"command\":{{\"type\":\"EndTurn\",\"seat\":0}}}}" },
        { "no seat", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"type\":\"EndTurn\"}}}}" },
        { "an attack without a target", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"type\":\"Attack\",\"seat\":0,\"from\":\"a\"}}}}" },
        { "a placement without placements", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"type\":\"PlaceInitialArmies\",\"seat\":0}}}}" },
        { "placements that are not a list", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"type\":\"PlaceInitialArmies\",\"seat\":0,\"placements\":5}}}}" },
        { "a trade with null cards", $"{{\"expectedVersion\":0,\"commandId\":\"{Id}\",\"command\":{{\"type\":\"TradeCards\",\"seat\":0,\"cards\":null}}}}" },
        { "a body that is a list", "[]" },
        { "broken JSON", "{\"expectedVersion\":0," },
        { "an empty body", "" },
    };

    [Theory]
    [MemberData(nameof(NotACommand))]
    public async Task A4_ARequestThatIsNotACommand_Is400_AsAProblem_AndNothingIsSaved(string why, string body)
    {
        var view = await CreateAsync(3, H, B);
        var before = await SnapshotAsync(IdOf(view));

        var reply = await PostRawAsync(GameUrl(view, "/actions"), body);

        Assert.True(reply.Code == 400, $"{why}: {reply.Describe()}");
        Assert.Equal("application/problem+json", reply.ContentType);
        Assert.Equal(400, reply.Json["status"]!.GetValue<int>());
        Assert.Equal("VALIDATION", reply.ProblemCode);
        Assert.Equal("VALIDATION", reply.Json["kind"]!.GetValue<string>());
        Assert.DoesNotContain("System.", reply.Body);
        Assert.DoesNotContain("Teg.", reply.Body);
        Assert.Equal(before, await SnapshotAsync(IdOf(view)));
    }

    // ---- helpers ------------------------------------------------------------------------------------------------------------------

    private static ValueArray<ArmyPlacement> Put(string territory, int armies) => new[] { new ArmyPlacement(territory, armies) }.ToValueArray();

    private static Teg.Domain.Rules.LegalMoveSet LegalMovesOf(GameState state) => Teg.Domain.Rules.LegalMoves.For(state, Map);

    /// <summary>The code the engine gives this command on this state: what the API must pass on as it is.</summary>
    private static string GameEngineCode(GameState state, GameCommand command)
    {
        var applied = Teg.Domain.GameEngine.Apply(state, command, Map);
        Assert.False(applied.IsSuccess, "The engine was expected to refuse this command.");

        return applied.Error.Code;
    }
}
