using System.Text.Json.Nodes;
using Teg.Application.Bots;
using Teg.Application.Views;
using Teg.Domain;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>
/// A game played ONLY through HTTP, with the engine run in lockstep on the same commands as an ORACLE: the commands of a human are
/// chosen from the legal moves the API answers (parsed back into a <see cref="LegalMoveSet"/>, and required to equal what the engine
/// itself lists for the mirror state), a bot only moves through <c>bot-turn</c>, and after every accepted step the answer must equal the
/// mirror (version +1, phase, turn, every country, participants, pending conquest, piles, the bot counter).
/// Everything a test needs afterwards is kept: the commands sent with their ids, so the history and the final state can be replayed.
/// </summary>
internal sealed class HttpGame
{
    /// <summary>
    /// One accepted command with the id it travelled under and the (public) events the engine made of it, the <c>seq</c> the history gives
    /// them and the <c>version</c> it gives the command: the version of the game after it, minus the earlier commands that showed nothing.
    /// </summary>
    internal sealed record Applied(GameCommand Command, Guid CommandId, int VersionBefore, IReadOnlyList<string> EventTypes, IReadOnlyList<int> Seqs, int PublicVersion);

    private static readonly HeuristicBotPolicy BotPolicy = new(Map);

    private readonly ApiTest _api;
    private readonly HashSet<(int Round, GamePhase Phase, bool Pending, bool Deciding)> _probed = [];
    private int _shown;
    private int _showedNothing;

    private HttpGame(ApiTest api, Guid id, GameState start, JsonNode view)
    {
        _api = api;
        Id = id;
        Start = start;
        Local = start;
        View = view;
    }

    public Guid Id { get; }

    /// <summary>The state the game had when this object took it over (the deal, or the hand-made state put in the database).</summary>
    public GameState Start { get; }

    /// <summary>The engine's own copy of the game: what the API must answer.</summary>
    public GameState Local { get; private set; }

    /// <summary>The last view the API gave.</summary>
    public JsonNode View { get; private set; }

    public List<Applied> Log { get; } = [];

    public int ActiveSeat => Local.ActiveSeat;

    public bool BotIsActive => Local.Participants[Local.ActiveSeat].Kind == ParticipantKind.Bot;

    public bool Finished => Local.Phase == GamePhase.Finished;

    /// <summary>Creates a game over HTTP (seeded, so it can be dealt locally too).</summary>
    public static async Task<HttpGame> CreateAsync(ApiTest api, long seed, params ParticipantKind[] kinds)
    {
        var view = await api.CreateAsync(seed, kinds);
        var game = new HttpGame(api, ApiTest.IdOf(view), Deal(seed, kinds), view);
        AssertView(view, game.Local);

        return game;
    }

    /// <summary>Takes over a hand-made state: it is put in the database through the repository and read back over HTTP.</summary>
    public static async Task<HttpGame> SeededAsync(ApiTest api, GameState state)
    {
        var id = await api.SeedAsync(state);
        var view = await api.ViewAsync(id);
        AssertView(view, state);

        return new HttpGame(api, id, state, view);
    }

    public string Url(string tail = "") => $"/api/games/{Id}{tail}";

    // ---- reading ------------------------------------------------------------------------------------------------------------------

    public async Task<JsonNode> RefreshAsync()
    {
        View = await _api.ViewAsync(Id);

        return View;
    }

    /// <summary>The legal moves as the API lists them, parsed back; they must be exactly what the engine lists for the mirror.</summary>
    public async Task<LegalMoveSet> LegalMovesAsync()
    {
        var reply = await _api.GetAsync(Url("/legal-moves"));
        Assert.True(reply.Code == 200, reply.Describe());
        var moves = Parse(reply.Json);
        Assert.Equal(LegalMoves.For(Local, Map), moves);

        return moves;
    }

    public static LegalMoveSet Parse(JsonNode json)
    {
        static string Text(JsonNode? node) => node!.GetValue<string>();

        var moves = new LegalMoveSet(json["seat"]!.GetValue<int>(), Enum.Parse<GamePhase>(Text(json["phase"])))
        {
            CanEndTurn = json["canEndTurn"]!.GetValue<bool>(),
            CanStartRegroup = json["canStartRegroup"]!.GetValue<bool>(),
            CanPlace = json["canPlace"]!.GetValue<bool>(),
            MustPlaceAll = json["mustPlaceAll"]!.GetValue<bool>(),
            TradeMandatory = json["tradeMandatory"]!.GetValue<bool>(),
            Pools = json["pools"]!.AsArray()
                .Select(p => new PlacementPool(p!["continentId"]?.GetValue<string>(), p["armies"]!.GetValue<int>(), p["territoryIds"]!.AsArray().Select(Text).ToValueArray()))
                .ToValueArray(),
            Trades = json["trades"]!.AsArray()
                .Select(t => new TradeOption(t!["cards"]!.AsArray().Select(Text).ToValueArray(), t["armies"]!.GetValue<int>()))
                .ToValueArray(),
            Attacks = json["attacks"]!.AsArray().Select(a => new AttackOption(Text(a!["from"]), Text(a["to"]))).ToValueArray(),
            Occupation = json["occupation"] is JsonObject o ? new OccupationRange(o["min"]!.GetValue<int>(), o["max"]!.GetValue<int>()) : null,
            MissionDecision = json["missionDecision"]!.GetValue<bool>(),
            Regroups = json["regroups"]!.AsArray()
                .Select(r => new RegroupOption(Text(r!["from"]), Text(r["to"]), r["maxArmies"]!.GetValue<int>()))
                .ToValueArray(),
        };
        Assert.Equal(json["hasMoves"]!.GetValue<bool>(), moves.HasMoves);

        return moves;
    }

    // ---- playing ------------------------------------------------------------------------------------------------------------------

    /// <summary>One step of whoever is active: a bot through <c>bot-turn</c>, a human with a command <paramref name="human"/> chooses from the legal moves.</summary>
    public async Task StepAsync(RandomPlayer human)
    {
        if (BotIsActive)
        {
            await BotStepAsync();
        }
        else
        {
            var moves = await LegalMovesAsync();
            await SubmitAsync(human.Next(Local, moves));
        }
    }

    /// <summary>Plays steps until <paramref name="stop"/> holds (checked before each step) or the game finishes; fails when <paramref name="cap"/> steps do not do it.</summary>
    public async Task<bool> PlayUntilAsync(RandomPlayer human, Func<HttpGame, bool> stop, int cap)
    {
        for (var steps = 0; steps < cap; steps++)
        {
            if (stop(this))
            {
                return true;
            }

            if (Finished)
            {
                return false;
            }

            await StepAsync(human);
        }

        return stop(this);
    }

    /// <summary>Submits a command (a new id) that the engine accepts and checks the answer against the engine's own result.</summary>
    public async Task<Reply> SubmitAsync(GameCommand command, Guid? commandId = null)
    {
        var id = commandId ?? Guid.NewGuid();
        var (next, transition) = ApplyMirrored(Local, command);
        var versionBefore = Local.Version;

        var reply = await _api.SubmitAsync(View, command, id);

        Assert.True(reply.Code == 200, $"{command} -> {reply.Describe()}");
        var game = reply.Json["game"]!;
        Assert.Equal(versionBefore + 1, ApiTest.VersionOf(game));
        Assert.Equal(PublicTypes(transition), reply.Json["events"]!.AsArray().Select(e => e!["type"]!.GetValue<string>()));
        AssertView(game, next);

        Local = next;
        View = game;
        Log.Add(Record(command, id, versionBefore, transition));

        return reply;
    }

    /// <summary>One step of the active bot (it must be a bot's turn): 200, never a refusal, and the very command the policy chooses.</summary>
    public async Task<JsonNode> BotStepAsync()
    {
        var versionBefore = Local.Version;
        var expected = BotPolicy.Next(Local, LegalMoves.For(Local, Map));
        var (next, transition) = ApplyMirrored(Local, expected);

        var reply = await _api.PostAsync(Url("/bot-turn"), new { expectedVersion = versionBefore });

        Assert.True(reply.Code == 200, $"bot step at version {versionBefore} ({expected}) -> {reply.Describe()}");
        var answer = reply.Json;
        Assert.True(JsonNode.DeepEquals(ApiTest.Wire(expected), answer["command"]), $"{ApiTest.Wire(expected)} != {answer["command"]}");
        Assert.Equal(versionBefore + 1, ApiTest.VersionOf(answer["game"]!));
        Assert.Equal(PublicTypes(transition), answer["events"]!.AsArray().Select(e => e!["type"]!.GetValue<string>()));
        AssertView(answer["game"]!, next);

        Local = next;
        View = answer["game"]!;
        Log.Add(Record(expected, BotCommandIds.For(Id, versionBefore), versionBefore, transition));

        return answer;
    }

    /// <summary>
    /// The engine's result for a command, and the state the Application saves: the same, plus one more bot action when a bot acted and
    /// the turn is still its own (the rule of <c>SubmitAction</c>, written again here as the oracle).
    /// </summary>
    internal static (GameState Next, Transition Transition) ApplyMirrored(GameState before, GameCommand command)
    {
        var transition = ApplyOk(before, command);
        var next = transition.State;
        if (before.Participants[command.Seat].Kind == ParticipantKind.Bot && next.ActiveSeat == command.Seat)
        {
            next = next with { Turn = next.Turn with { BotActions = next.Turn.BotActions + 1 } };
        }

        return (next, transition);
    }

    private static string[] PublicTypes(Transition transition) =>
        PublicEvents.OfAll(transition.Events).Select(e => e.GetType().Name).ToArray();

    /// <summary>
    /// What the history gives an accepted command: the events that are SHOWN are numbered one after the other (the ones that are not
    /// shown, a destruction objective that fell back to common, the latch of a mission and the answer to its decision, leave no hole),
    /// and a command that shows nothing leaves no hole in the versions either.
    /// </summary>
    private Applied Record(GameCommand command, Guid commandId, int versionBefore, Transition transition)
    {
        var types = PublicTypes(transition);
        var seqs = Enumerable.Range(_shown + 1, types.Length).ToArray();
        var publicVersion = versionBefore + 1 - _showedNothing;
        _shown += types.Length;
        _showedNothing += types.Length == 0 ? 1 : 0;

        return new Applied(command, commandId, versionBefore, types, seqs, publicVersion);
    }

    // ---- the answer against the engine ---------------------------------------------------------------------------------------------

    /// <summary>The view equals what the engine computed: everything public except the secrets (the active participant's private part).</summary>
    public static void AssertView(JsonNode view, GameState expected)
    {
        ApiTest.AssertMatches(view, expected);
        Assert.Equal(expected.Phase == GamePhase.Finished ? "Finished" : "Active", view["status"]!.GetValue<string>());
        Assert.Equal(expected.FirstSeat, view["firstSeat"]!.GetValue<int>());
        Assert.Equal(expected.Ranking.ToArray(), view["ranking"]!.AsArray().Select(r => r!.GetValue<int>()));
        Assert.Equal(expected.Winner, view["winner"]?.GetValue<int>());
        Assert.Equal(expected.WinReason?.ToString(), view["winReason"]?.GetValue<string>());
        Assert.Equal(expected.Deck.Draw.Count, view["drawPileCount"]!.GetValue<int>());
        Assert.Equal(expected.Deck.Discard.Count, view["discardPileCount"]!.GetValue<int>());

        var participants = view["participants"]!.AsArray();
        Assert.Equal(expected.Participants.Count, participants.Count);
        foreach (var p in expected.Participants)
        {
            var shown = participants[p.Seat]!;
            Assert.Equal(p.Seat, shown["seat"]!.GetValue<int>());
            Assert.Equal(p.Eliminated, shown["eliminated"]!.GetValue<bool>());
            Assert.Equal(p.Cards.Count, shown["cardCount"]!.GetValue<int>());
            Assert.Equal(p.TradesDone, shown["tradesDone"]!.GetValue<int>());
            Assert.Equal(expected.Territories.Count(t => t.Owner == p.Seat), shown["territoryCount"]!.GetValue<int>());
        }

        var turn = view["turn"]!;
        Assert.Equal(expected.Turn.ConquestsThisTurn, turn["conquestsThisTurn"]!.GetValue<int>());
        Assert.Equal(expected.Turn.BotActions, turn["botActions"]!.GetValue<int>());
        Assert.Equal(expected.Turn.PendingConquest?.From, turn["pendingConquest"]?["from"]?.GetValue<string>());
        Assert.Equal(expected.Turn.PendingConquest?.To, turn["pendingConquest"]?["to"]?.GetValue<string>());
        Assert.Equal(
            expected.Turn.ContinentPools.Select(pool => (pool.ContinentId, pool.Armies)),
            turn["continentPools"]!.AsArray().Select(pool => (pool!["continentId"]!.GetValue<string>(), pool["armies"]!.GetValue<int>())));
        Assert.Equal(50, view["territories"]!.AsArray().Count);
    }

    // ---- refusals -----------------------------------------------------------------------------------------------------------------

    /// <summary>
    /// A few ILLEGAL commands for the state the game is in (once per round, phase and pending-conquest flag): each must be a 422 with
    /// the code the rules give, as a problem document, and the game must be exactly as it was (same version, same view).
    /// </summary>
    public async Task<int> ProbeAsync()
    {
        if (Finished || !_probed.Add((Local.Round, Local.Phase, Local.Turn.PendingConquest is not null, Local.Turn.MissionDecisionPending)))
        {
            return 0;
        }

        var before = (await _api.GetAsync(Url())).Body;
        var probes = Probes().ToArray();
        foreach (var (command, expectedCode) in probes)
        {
            var reply = await _api.SubmitAsync(View, command, Guid.NewGuid());

            Assert.True(reply.Code == 422, $"{command} -> {reply.Describe()}");
            Assert.Equal("application/problem+json", reply.ContentType);
            Assert.Equal("RULE_VIOLATION", reply.Json["kind"]!.GetValue<string>());
            Assert.Equal(expectedCode, reply.ProblemCode);
            Assert.Equal(GameEngine.Apply(Local, command, Map).Error.Code, reply.ProblemCode); // the engine's own verdict on the same state
        }

        // A bot cannot act for a human: the turn of a human refuses bot-turn.
        var bots = Local.Participants.Any(p => p.Kind == ParticipantKind.Bot);
        if (bots && !BotIsActive)
        {
            var refused = await _api.PostAsync(Url("/bot-turn"), new { expectedVersion = Local.Version });
            Assert.Equal(422, refused.Code);
            Assert.Equal("NOT_BOT_TURN", refused.ProblemCode);
        }

        Assert.Equal(before, (await _api.GetAsync(Url())).Body); // nothing changed, not even the version

        return probes.Length + (bots && !BotIsActive ? 1 : 0);
    }

    /// <summary>
    /// Plays a <see cref="Scenarios.OneConquestAway"/> game to its end: the bot through <c>bot-turn</c>, a human with the attack and the
    /// occupation of the last country (the game finishes with the conquest).
    /// </summary>
    public async Task WinByTheLastConquestAsync(int winner, string origin, string target)
    {
        for (var steps = 0; !Finished; steps++)
        {
            Assert.True(steps < 40, "The game did not finish.");
            if (BotIsActive)
            {
                await BotStepAsync();
            }
            else
            {
                await SubmitAsync(Local.Turn.PendingConquest is null ? new Attack(winner, origin, target) : new MoveAfterConquest(winner, 3));
            }
        }
    }

    /// <summary>Submits a command without asking the engine first (a refusal is expected): the raw answer.</summary>
    public Task<Reply> SubmitRawAsync(GameCommand command) => _api.SubmitAsync(View, command, Guid.NewGuid());

    private IEnumerable<(GameCommand Command, string Code)> Probes()
    {
        var active = Local.ActiveSeat;
        var other = (active + 1) % Local.Participants.Count;
        var own = Local.Territories.First(t => t.Owner == active);

        yield return (new EndTurn(other), RuleViolations.NotActiveParticipant); // the wrong seat

        switch (Local.Phase)
        {
            case GamePhase.InitialPlacement:
                yield return (new EndTurn(active), RuleViolations.WrongPhase);
                yield return (new Attack(active, own.Id, own.Id), RuleViolations.WrongPhase);
                break;

            case GamePhase.Reinforcement:
                yield return (new Attack(active, own.Id, own.Id), RuleViolations.WrongPhase);
                yield return (new StartRegroup(active), RuleViolations.WrongPhase);
                break;

            case GamePhase.Attack when Local.Turn.PendingConquest is not null:
                yield return (new EndTurn(active), RuleViolations.ConquestPending);
                yield return (new StartRegroup(active), RuleViolations.ConquestPending);
                break;

            case GamePhase.Attack when Local.Turn.MissionDecisionPending:
                // The occupation is decided and a fulfilled mission waits for its answer: nothing else is accepted.
                yield return (new EndTurn(active), RuleViolations.MissionDecisionPending);
                yield return (new StartRegroup(active), RuleViolations.MissionDecisionPending);
                break;

            case GamePhase.Attack:
                yield return (new PlaceReinforcements(active, new[] { new ArmyPlacement(own.Id, 1) }.ToValueArray()), RuleViolations.WrongPhase);
                var origin = Local.Territories.FirstOrDefault(t => t.Owner == active && t.Armies >= 2);
                var far = origin is null ? null : Local.Territories.FirstOrDefault(t => t.Owner != active && !Map.AreAdjacent(origin.Id, t.Id));
                if (origin is not null && far is not null)
                {
                    yield return (new Attack(active, origin.Id, far.Id), RuleViolations.NotAdjacent);
                }

                break;

            case GamePhase.Regroup:
                yield return (new Attack(active, own.Id, own.Id), RuleViolations.WrongPhase);
                break;
        }
    }

    // ---- the record ---------------------------------------------------------------------------------------------------------------

    /// <summary>
    /// The history and the final state against a REPLAY of the commands that were sent: <c>seq</c> numbers the events that are SHOWN from 1
    /// WITHOUT gaps (what is not shown, such as a destruction objective that fell back to common, the latch of a mission and the answer
    /// to its decision, must leave no trace in the numbers); every entry carries the id and the seat of its command, versions never go
    /// back and have no gaps either (a command that makes nothing to show, such as "Sí, quiero", has no entry and the later versions
    /// close its hole), the events are the ones the engine makes of those commands, and the final GET equals the replay.
    /// </summary>
    public async Task VerifyRecordAsync()
    {
        var history = (await _api.GetAsync(Url("/events"))).Json.AsArray();

        var expected = Log
            .SelectMany(a => a.EventTypes.Select(type => (Version: a.PublicVersion, a.CommandId, Actor: a.Command.Seat, Type: type)))
            .ToArray();
        Assert.Equal(expected.Length, history.Count);
        Assert.Equal(
            expected,
            history.Select(e => (e!["version"]!.GetValue<int>(), e["commandId"]!.GetValue<Guid>(), e["actorSeat"]!.GetValue<int>(), e["event"]!["type"]!.GetValue<string>())));

        var seqs = history.Select(e => e!["seq"]!.GetValue<int>()).ToArray();
        Assert.Equal(seqs.Order(), seqs); // strictly increasing
        Assert.Equal(seqs.Length, seqs.Distinct().Count());
        Assert.Equal(Enumerable.Range(1, seqs.Length), seqs); // no hole, whatever the store hides
        Assert.Equal(Log.SelectMany(a => a.Seqs), seqs);

        var versions = history.Select(e => e!["version"]!.GetValue<int>()).ToArray();
        Assert.Equal(versions.Order(), versions);
        Assert.Equal(Log.Where(a => a.EventTypes.Count > 0).Select(a => a.PublicVersion), versions.Distinct()); // one version per command that shows something
        Assert.Equal(Enumerable.Range(versions.Length == 0 ? 1 : versions[0], versions.Distinct().Count()), versions.Distinct()); // none missing

        var replay = Start;
        foreach (var applied in Log)
        {
            replay = ApplyMirrored(replay, applied.Command).Next;
        }

        AssertView(await _api.ViewAsync(Id), replay);
        Assert.Equal(Local, replay);
    }
}
