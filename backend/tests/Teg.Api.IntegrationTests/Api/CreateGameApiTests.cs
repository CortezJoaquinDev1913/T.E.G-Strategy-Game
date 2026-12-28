using System.Text.Json.Nodes;
using Teg.Api.IntegrationTests.Support;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// <c>POST /api/games</c> (A1) through the real host: a created game answers 201 with its <c>Location</c> and the public view, with the
/// right deal, the seed stored but never shown and the private part for the ACTIVE participant only; everything that cannot be a game is
/// a 400 ProblemDetails with a stable code and nothing saved.
/// </summary>
[Collection(PostgresApiCreateCollection.Name)]
public class CreateGameApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    // ---- 201 -----------------------------------------------------------------------------------------------------------------

    [Theory]
    [InlineData(2, new[] { 25, 25 })]
    [InlineData(3, new[] { 17, 17, 16 })]
    [InlineData(4, new[] { 13, 13, 12, 12 })]
    public async Task A1_ACreatedGame_Is201_WithTheDealOfItsSize(int participants, int[] territories)
    {
        var kinds = Enumerable.Range(0, participants).Select(seat => seat == 0 ? H : B).ToArray();

        var reply = await PostAsync("/api/games", new { participants = Table(kinds), seed = 11 });

        Assert.True(reply.Code == 201, reply.Describe());
        Assert.Equal("application/json", reply.ContentType);
        var view = reply.Json;
        Assert.Equal(territories, view["participants"]!.AsArray().Select(p => p!["territoryCount"]!.GetValue<int>()).OrderByDescending(n => n));
        Assert.Equal(territories.Sum(), view["territories"]!.AsArray().Count);
        Assert.Equal(50, view["territories"]!.AsArray().Count);
        Assert.Equal(participants, view["participants"]!.AsArray().Count);
        Assert.Equal(0, VersionOf(view));
        Assert.Equal("Active", view["status"]!.GetValue<string>());
        Assert.Equal("InitialPlacement", view["phase"]!.GetValue<string>());
        Assert.Equal(1, view["placementRound"]!.GetValue<int>());
        Assert.All(view["territories"]!.AsArray(), t => Assert.Equal(1, t!["armies"]!.GetValue<int>()));
        Assert.Equal(view["ranking"]![0]!.GetValue<int>(), view["activeSeat"]!.GetValue<int>());
        Assert.Equal(view["activeSeat"]!.GetValue<int>(), view["firstSeat"]!.GetValue<int>());
        Assert.Equal(50, view["drawPileCount"]!.GetValue<int>());
        Assert.Equal(0, view["discardPileCount"]!.GetValue<int>());
        Assert.Null(view["winner"]);
    }

    [Fact]
    public async Task A1_TheLocationHeader_PointsAtTheGame_WhichAnswersTheSameView()
    {
        var reply = await PostAsync("/api/games", new { participants = Table(H, B), seed = 3 });

        Assert.Equal(201, reply.Code);
        Assert.Equal($"/api/games/{IdOf(reply.Json)}", reply.Location?.OriginalString);
        var fetched = await GetAsync(reply.Location!.OriginalString);
        Assert.Equal(200, fetched.Code);
        Assert.Equal(reply.Json.ToJsonString(), fetched.Json.ToJsonString());
    }

    [Fact]
    public async Task A1_TheParticipants_AreInTableOrder_WithTheirKindAndColour()
    {
        var view = await CreateAsync(5, H, B, B);

        var participants = view["participants"]!.AsArray();
        Assert.Equal(["Human", "Bot", "Bot"], participants.Select(p => p!["kind"]!.GetValue<string>()));
        Assert.Equal(["Azul", "Rojo", "Negro"], participants.Select(p => p!["color"]!.GetValue<string>()));
        Assert.Equal(["Jugador 1", "Jugador 2", "Jugador 3"], participants.Select(p => p!["name"]!.GetValue<string>()));
        Assert.Equal([0, 1, 2], participants.Select(p => p!["seat"]!.GetValue<int>()));
    }

    // ---- hidden information -----------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A1_TheView_ShowsTheSecretsOfTheActiveParticipantOnly_AndNeitherTheSeedNorTheDeck()
    {
        var reply = await PostAsync("/api/games", new { participants = Table(H, B, B, B), seed = 424242 });
        Assert.Equal(201, reply.Code);
        var view = reply.Json;
        var active = view["activeSeat"]!.GetValue<int>();

        var privatePart = view["activePrivate"]!;
        Assert.Equal(active, privatePart["seat"]!.GetValue<int>());
        Assert.NotNull(privatePart["objective"]!["kind"]);
        Assert.Empty(privatePart["cards"]!.AsArray());

        // The top-level shape is exactly the public one: nothing about the seed or the order of the deck.
        Assert.Equal(
            ["activePrivate", "activeSeat", "closedBy", "discardPileCount", "drawPileCount", "firstSeat", "id", "participants", "phase", "placementRound",
             "ranking", "round", "standings", "status", "territories", "turn", "version", "winReason", "winner"],
            view.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal));
        Assert.Equal(
            ["cards", "missionDecisionPending", "missionFulfilled", "objective", "seat"],
            privatePart.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal));
        Assert.Null(view["standings"]); // the result is only told when the game is over
        Assert.All(view["participants"]!.AsArray(), p => Assert.Equal(
            ["cardCount", "color", "eliminated", "kind", "name", "seat", "territoryCount", "tradesDone"],
            p!.AsObject().Select(property => property.Key).Order(StringComparer.Ordinal)));

        // 4 participants all hold an objective, but only one is in the answer; the seed and the deck order appear nowhere.
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(reply.Body, "\"objective\""));
        Assert.DoesNotContain("424242", reply.Body);
        Assert.DoesNotContain("seed", reply.Body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("rng", reply.Body, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task A1_TheSeed_IsStoredWithTheGame_AndTheSameSeedDealsTheSameGame()
    {
        var first = await CreateAsync(777, H, B);
        var second = await CreateAsync(777, H, B);
        var other = await CreateAsync(778, H, B);

        Assert.Equal(777L, await ScalarAsync<long>("SELECT rng_seed FROM games WHERE id = @id", ("id", IdOf(first))));
        Assert.Equal(first["territories"]!.ToJsonString(), second["territories"]!.ToJsonString());
        Assert.Equal(first["ranking"]!.ToJsonString(), second["ranking"]!.ToJsonString());
        Assert.NotEqual(IdOf(first), IdOf(second));
        Assert.NotEqual(first["territories"]!.ToJsonString(), other["territories"]!.ToJsonString());
    }

    [Fact]
    public async Task A1_WithoutASeed_TheServerDrawsOne_AndEveryGameGetsItsOwn()
    {
        var first = await CreateAsync(null, H, B);
        var second = await CreateAsync(null, H, B);

        var seeds = await ScalarAsync<long>("SELECT count(DISTINCT rng_seed) FROM games");
        Assert.Equal(2L, seeds);
        Assert.NotEqual(first["territories"]!.ToJsonString(), second["territories"]!.ToJsonString());
    }

    // ---- 400 -------------------------------------------------------------------------------------------------------------------

    public static TheoryData<string, object, string> InvalidTables => new()
    {
        { "one participant", new { participants = new[] { Participant("Ana", "Human", "Azul") } }, "INVALID_PARTICIPANT_COUNT" },
        {
            "five participants",
            new { participants = Enumerable.Range(0, 5).Select(i => Participant($"P{i}", i == 0 ? "Human" : "Bot", new[] { "Azul", "Rojo", "Negro", "Amarillo", "Verde" }[i])).ToArray() },
            "INVALID_PARTICIPANT_COUNT"
        },
        { "no participants", new { participants = Array.Empty<object>() }, "INVALID_PARTICIPANT_COUNT" },
        {
            "all bots",
            new { participants = new[] { Participant("A", "Bot", "Azul"), Participant("B", "Bot", "Rojo") } },
            "NO_HUMAN_PARTICIPANT"
        },
        {
            "a repeated colour",
            new { participants = new[] { Participant("A", "Human", "Azul"), Participant("B", "Bot", "Azul") } },
            "DUPLICATE_COLOR"
        },
        {
            "a blank name",
            new { participants = new[] { Participant("A", "Human", "Azul"), Participant("   ", "Bot", "Rojo") } },
            "BLANK_NAME"
        },
        {
            "an empty name",
            new { participants = new[] { Participant("", "Human", "Azul"), Participant("B", "Bot", "Rojo") } },
            "BLANK_NAME"
        },
    };

    [Theory]
    [MemberData(nameof(InvalidTables))]
    public async Task A1_ATableThatCannotPlay_Is400_WithTheReason_AndNothingIsSaved(string why, object body, string code)
    {
        var reply = await PostAsync("/api/games", body);

        Assert.True(reply.Code == 400, $"{why}: {reply.Describe()}");
        Assert.Equal("application/problem+json", reply.ContentType);
        var problem = reply.Json;
        Assert.Equal(400, problem["status"]!.GetValue<int>());
        Assert.False(string.IsNullOrWhiteSpace(problem["title"]?.GetValue<string>()));
        Assert.False(string.IsNullOrWhiteSpace(problem["detail"]?.GetValue<string>()));
        Assert.Equal(code, reply.ProblemCode);
        Assert.Equal("VALIDATION", problem["kind"]!.GetValue<string>());
        Assert.Equal(0L, await ScalarAsync<long>("SELECT count(*) FROM games"));
    }

    public static TheoryData<string, string> MalformedBodies => new()
    {
        { "broken JSON", "{ \"participants\": [" },
        { "an empty body", "" },
        { "JSON null", "null" },
        { "no participants property", "{}" },
        { "participants null", "{\"participants\":null}" },
        { "participants not a list", "{\"participants\":7}" },
        { "an unknown kind", "{\"participants\":[{\"name\":\"A\",\"kind\":\"Robot\",\"color\":\"Azul\"},{\"name\":\"B\",\"kind\":\"Bot\",\"color\":\"Rojo\"}]}" },
        { "an unknown colour", "{\"participants\":[{\"name\":\"A\",\"kind\":\"Human\",\"color\":\"Purpura\"},{\"name\":\"B\",\"kind\":\"Bot\",\"color\":\"Rojo\"}]}" },
        { "a missing name", "{\"participants\":[{\"kind\":\"Human\",\"color\":\"Azul\"},{\"name\":\"B\",\"kind\":\"Bot\",\"color\":\"Rojo\"}]}" },
        { "a null name", "{\"participants\":[{\"name\":null,\"kind\":\"Human\",\"color\":\"Azul\"},{\"name\":\"B\",\"kind\":\"Bot\",\"color\":\"Rojo\"}]}" },
        { "a seed that is not a number", "{\"participants\":[{\"name\":\"A\",\"kind\":\"Human\",\"color\":\"Azul\"},{\"name\":\"B\",\"kind\":\"Bot\",\"color\":\"Rojo\"}],\"seed\":\"abc\"}" },
        { "a numeric kind out of range", "{\"participants\":[{\"name\":\"A\",\"kind\":9,\"color\":\"Azul\"},{\"name\":\"B\",\"kind\":\"Bot\",\"color\":\"Rojo\"}]}" },
    };

    [Theory]
    [MemberData(nameof(MalformedBodies))]
    public async Task A1_AMalformedBody_Is400_AsAProblem_AndNothingIsSaved(string why, string body)
    {
        var reply = await PostRawAsync("/api/games", body);

        Assert.True(reply.Code == 400, $"{why}: {reply.Describe()}");
        Assert.Equal("application/problem+json", reply.ContentType);
        var problem = reply.Json;
        Assert.Equal(400, problem["status"]!.GetValue<int>());
        Assert.Equal("VALIDATION", reply.ProblemCode);
        Assert.Equal("VALIDATION", problem["kind"]!.GetValue<string>());
        Assert.DoesNotContain("System.", reply.Body); // no CLR type names or stack frames
        Assert.DoesNotContain("Teg.", reply.Body);
        Assert.Equal(0L, await ScalarAsync<long>("SELECT count(*) FROM games"));
    }

    [Fact]
    public async Task A1_AccentedAndUnicodeNames_AreKept()
    {
        var reply = await PostAsync("/api/games", new { participants = new[] { Participant("Ñandú 🦜", "Human", "Azul"), Participant("Martín", "Bot", "Verde") } });

        Assert.Equal(201, reply.Code);
        Assert.Equal(["Ñandú 🦜", "Martín"], reply.Json["participants"]!.AsArray().Select(p => p!["name"]!.GetValue<string>()));
    }
}
