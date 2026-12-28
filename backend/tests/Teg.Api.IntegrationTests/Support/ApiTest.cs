using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.State;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>What the API answered: the status, the body (as a JSON tree when it is JSON, the raw text always) and the headers worth looking at.</summary>
internal sealed record Reply(HttpStatusCode Status, string Body, string? ContentType, Uri? Location)
{
    /// <summary>The body as a JSON tree (the test fails if it is not JSON).</summary>
    public JsonNode Json => JsonNode.Parse(Body) ?? throw new InvalidOperationException($"The body is JSON null: {Body}");

    public int Code => (int)Status;

    /// <summary>The ProblemDetails <c>code</c> extension.</summary>
    public string? ProblemCode => Json["code"]?.GetValue<string>();

    public string Describe() => $"{Code} {ContentType}: {Body}";
}

/// <summary>
/// The base of the tests that talk HTTP to the real API: the host is the real <c>Program</c> in the Testing environment (so the
/// Development-only migrator and <c>appsettings.Development.json</c> do not take part) over a database of its OWN (a copy of the
/// template of the fixture), through the in-memory test server. The connection string is given by an in-memory configuration source,
/// as the environment variable <c>ConnectionStrings__Teg</c> would.
/// </summary>
public abstract class ApiTest(PostgresFixture postgres) : DatabaseTest(postgres), IDisposable
{
    private static readonly JsonSerializerOptions Compact = new() { WriteIndented = false };

    private WebApplicationFactory<Program>? _factory;
    private HttpClient? _client;
    private Action<IServiceCollection>? _services;

    /// <summary>Adds or replaces registrations of the host (call it before the first request).</summary>
    protected void ConfigureHost(Action<IServiceCollection> services)
    {
        Assert.Null(_factory);
        _services = services;
    }

    internal WebApplicationFactory<Program> Factory => _factory ??= new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
    {
        builder.UseEnvironment("Testing");
        builder.ConfigureAppConfiguration((_, configuration) =>
            configuration.AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:Teg"] = ConnectionString }));
        builder.ConfigureTestServices(services => _services?.Invoke(services));
    });

    protected HttpClient Client => _client ??= Factory.CreateClient();

    /// <summary>
    /// A NEW PROCESS over the same database: the running host is disposed (its container, its contexts, its singletons) and the next
    /// request builds another <see cref="WebApplicationFactory{TEntryPoint}"/> over the same connection string, so nothing but the
    /// database survives. (The same test process, but nothing the host keeps in memory can carry the game across.)
    /// </summary>
    internal void RestartHost()
    {
        _client?.Dispose();
        _client = null;
        _factory?.Dispose();
        _factory = null;
    }

    public void Dispose()
    {
        _client?.Dispose();
        _factory?.Dispose();
        GC.SuppressFinalize(this);
    }

    // ---- requests ----------------------------------------------------------------------------------------------------------

    internal Task<Reply> GetAsync(string url) => SendAsync(new HttpRequestMessage(HttpMethod.Get, url));

    internal Task<Reply> PostAsync(string url, object? body) =>
        PostRawAsync(url, body is null ? string.Empty : JsonSerializer.Serialize(body, Compact));

    /// <summary>A POST with the body exactly as given (malformed JSON included) and a JSON content type.</summary>
    internal Task<Reply> PostRawAsync(string url, string body, string contentType = "application/json") =>
        SendAsync(new HttpRequestMessage(HttpMethod.Post, url) { Content = new StringContent(body, Encoding.UTF8, contentType) });

    private async Task<Reply> SendAsync(HttpRequestMessage request)
    {
        using var response = await Client.SendAsync(request);

        return new Reply(
            response.StatusCode,
            await response.Content.ReadAsStringAsync(),
            response.Content.Headers.ContentType?.MediaType,
            response.Headers.Location);
    }

    // ---- the vocabulary of the game ------------------------------------------------------------------------------------------

    internal static object Participant(string name, string kind, string color) => new { name, kind, color };

    /// <summary>A table of these kinds ("Human" / "Bot"), named and coloured as <see cref="Games.Table"/> does, so that the same game can be dealt locally.</summary>
    internal static object[] Table(params ParticipantKind[] kinds) =>
        Games.Table(kinds).Select(p => Participant(p.Name, p.Kind.ToString(), p.Color.ToString())).ToArray();

    /// <summary>Creates a game over HTTP and returns its view (the test fails unless the answer is 201).</summary>
    internal async Task<JsonNode> CreateAsync(long? seed, params ParticipantKind[] kinds)
    {
        var reply = await PostAsync("/api/games", seed is { } s ? new { participants = Table(kinds), seed = s } : new { participants = Table(kinds) });
        Assert.True(reply.Code == 201, reply.Describe());

        return reply.Json;
    }

    internal static Guid IdOf(JsonNode view) => view["id"]!.GetValue<Guid>();

    internal static int VersionOf(JsonNode view) => view["version"]!.GetValue<int>();

    internal static string GameUrl(JsonNode view, string tail = "") => $"/api/games/{IdOf(view)}{tail}";

    internal async Task<JsonNode> ViewAsync(JsonNode view)
    {
        var reply = await GetAsync(GameUrl(view));
        Assert.True(reply.Code == 200, reply.Describe());

        return reply.Json;
    }

    internal async Task<JsonNode> LegalMovesAsync(JsonNode view)
    {
        var reply = await GetAsync(GameUrl(view, "/legal-moves"));
        Assert.True(reply.Code == 200, reply.Describe());

        return reply.Json;
    }

    /// <summary>The body of an action: the command (a JSON object with its <c>type</c>) made against this version, with a new command id unless one is given.</summary>
    internal static object ActionBody(int expectedVersion, object command, Guid? commandId = null) =>
        new { expectedVersion, commandId = commandId ?? Guid.NewGuid(), command };

    /// <summary>A game dealt by the same seed and table as <see cref="CreateAsync"/> makes, to compare the API against the engine itself.</summary>
    internal static GameState DealLocally(long seed, params ParticipantKind[] kinds) => Games.Deal(seed, kinds);

    internal static JsonObject Cmd(string type, int seat, object? fields = null)
    {
        var node = JsonSerializer.SerializeToNode(fields ?? new { }) ?? new JsonObject();
        var command = new JsonObject { ["type"] = type, ["seat"] = seat };
        foreach (var (name, value) in node.AsObject())
        {
            command[name] = value?.DeepClone();
        }

        return command;
    }

    /// <summary>
    /// The JSON of a domain command as a client writes it (the contract of the API, written independently of the code under test):
    /// <c>type</c> is the name of the command, the rest are its properties in camelCase.
    /// </summary>
    internal static JsonObject Wire(GameCommand command) => command switch
    {
        PlaceInitialArmies c => Cmd("PlaceInitialArmies", c.Seat, new { placements = c.Placements.Select(p => new { territoryId = p.TerritoryId, armies = p.Armies }) }),
        PlaceReinforcements c => Cmd("PlaceReinforcements", c.Seat, new { placements = c.Placements.Select(p => new { territoryId = p.TerritoryId, armies = p.Armies }) }),
        TradeCards c => Cmd("TradeCards", c.Seat, new { cards = c.Cards }),
        StartRegroup c => Cmd("StartRegroup", c.Seat),
        Attack c => Cmd("Attack", c.Seat, new { from = c.From, to = c.To }),
        Regroup c => Cmd("Regroup", c.Seat, new { from = c.From, to = c.To, armies = c.Armies }),
        MoveAfterConquest c => Cmd("MoveAfterConquest", c.Seat, new { armies = c.Armies }),
        DecideAfterMission c => Cmd("DecideAfterMission", c.Seat, new { keepPlaying = c.KeepPlaying }),
        EndTurn c => Cmd("EndTurn", c.Seat),
        _ => throw new ArgumentException($"Unknown command {command.GetType().Name}."),
    };

    /// <summary>
    /// The placement of the active participant read from the legal moves OVER HTTP: the first pool, split in two (all but one army on its
    /// first country, one on its second) so that a command with several placements travels too.
    /// </summary>
    internal async Task<GameCommand> PlaceFirstPoolAsync(JsonNode view)
    {
        var moves = await LegalMovesAsync(view);
        var pool = moves["pools"]![0]!;
        var territories = pool["territoryIds"]!.AsArray().Select(t => t!.GetValue<string>()).ToArray();
        var armies = pool["armies"]!.GetValue<int>();
        var seat = moves["seat"]!.GetValue<int>();
        var placements = armies > 1
            ? new[] { new ArmyPlacement(territories[0], armies - 1), new ArmyPlacement(territories[1], 1) }
            : new[] { new ArmyPlacement(territories[0], armies) };

        return moves["phase"]!.GetValue<string>() == "InitialPlacement"
            ? new PlaceInitialArmies(seat, placements.ToValueArray())
            : new PlaceReinforcements(seat, placements.ToValueArray());
    }

    /// <summary>The view of the answer matches what the engine itself made of the same command: version, phase, turn, and every country.</summary>
    internal static void AssertMatches(JsonNode game, GameState expected)
    {
        Assert.Equal(expected.Version, VersionOf(game));
        Assert.Equal(expected.Phase.ToString(), game["phase"]!.GetValue<string>());
        Assert.Equal(expected.ActiveSeat, game["activeSeat"]!.GetValue<int>());
        Assert.Equal(expected.Round, game["round"]!.GetValue<int>());
        Assert.Equal(expected.PlacementRound, game["placementRound"]!.GetValue<int>());
        Assert.Equal(expected.Turn.FreeArmies, game["turn"]!["freeArmies"]!.GetValue<int>());
        Assert.Equal(
            expected.Territories.Select(t => (t.Id, t.Owner, t.Armies)),
            game["territories"]!.AsArray().Select(t => (t!["id"]!.GetValue<string>(), t["owner"]!.GetValue<int>(), t["armies"]!.GetValue<int>())));
    }

    /// <summary>Submits an action against the CURRENT version of the game and returns the reply.</summary>
    internal async Task<Reply> SubmitAsync(JsonNode view, object command, Guid? commandId = null, int? expectedVersion = null) =>
        await PostAsync(GameUrl(view, "/actions"), ActionBody(expectedVersion ?? VersionOf(view), command, commandId));

    internal Task<Reply> SubmitAsync(JsonNode view, GameCommand command, Guid? commandId = null, int? expectedVersion = null) =>
        SubmitAsync(view, (object)Wire(command), commandId, expectedVersion);

    internal Task<JsonNode> SubmitOkAsync(JsonNode view, GameCommand command, Guid? commandId = null) =>
        SubmitOkAsync(view, (object)Wire(command), commandId);

    /// <summary>Submits and demands a 200; returns the answer's body (<c>{ game, events }</c>).</summary>
    internal async Task<JsonNode> SubmitOkAsync(JsonNode view, object command, Guid? commandId = null)
    {
        var reply = await SubmitAsync(view, command, commandId);
        Assert.True(reply.Code == 200, reply.Describe());

        return reply.Json;
    }

    /// <summary>A 2-participant game in the second round of play, in Refuerzo of the first player: every turn of the hostilities round ended.</summary>
    internal static GameState ReachRefuerzo()
    {
        var state = Games.FinishInitialPlacement(Games.DealHumans(9, 2));
        while (state.Phase != GamePhase.Reinforcement)
        {
            state = Games.Advance(state, new EndTurn(state.ActiveSeat));
        }

        return state;
    }

    private static readonly Lazy<GameState> RegroupPhase = new(() =>
    {
        // The first seed whose first player has an own country next to the big stack the helper builds: something to regroup.
        for (var seed = 9L; ; seed++)
        {
            var inAtaque = Games.FinishInitialPlacement(Games.DealHumans(seed, 2));
            var state = Games.Advance(inAtaque, new StartRegroup(inAtaque.ActiveSeat));
            if (Teg.Domain.Rules.LegalMoves.For(state, Games.Map).Regroups.Count > 0)
            {
                return state;
            }
        }
    });

    /// <summary>A 2-participant game in Reagrupe with something to regroup.</summary>
    internal static GameState InReagrupe() => RegroupPhase.Value;

    /// <summary>One card of each symbol: the cheapest valid trade.</summary>
    internal static string[] ATradeableHand() => Games.Map.Territories.GroupBy(t => t.Symbol).Select(g => g.First().Id).ToArray();

    /// <summary>The same state with this hand for the active participant (the cards leave the draw pile: 50 cards, each in one place).</summary>
    internal static GameState WithHand(GameState state, string[] cards)
    {
        var participants = state.Participants.Select(p => p.Seat == state.ActiveSeat ? p with { Cards = cards.Select(c => new HeldCard(c)).ToValueArray() } : p);

        return state with
        {
            Participants = participants.ToValueArray(),
            Deck = state.Deck with { Draw = state.Deck.Draw.Where(c => !cards.Contains(c)).ToValueArray() },
        };
    }

    /// <summary>Puts a hand-made game in the database (through the repository, as the API itself would store it) and returns its id.</summary>
    internal async Task<Guid> SeedAsync(GameState state) => await NewRepository().AddAsync(state);

    /// <summary>The view of a game that was put in the database directly.</summary>
    internal async Task<JsonNode> ViewAsync(Guid id)
    {
        var reply = await GetAsync($"/api/games/{id}");
        Assert.True(reply.Code == 200, reply.Describe());

        return reply.Json;
    }
}
