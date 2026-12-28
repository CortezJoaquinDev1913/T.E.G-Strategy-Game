using System.Text.Json.Nodes;
using Teg.Api.IntegrationTests.Support;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// The OpenAPI document (phase 17 generates the TypeScript client from it with <c>openapi-typescript</c>): it is served, it names every
/// operation, and the commands and the events are a union with a <c>type</c> discriminator that the generator can turn into a
/// discriminated union (<c>oneOf</c> + <c>discriminator</c> with a mapping, and the <c>type</c> property of each member a one-value enum).
/// </summary>
[Collection(PostgresApiReadCollection.Name)]
public class OpenApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    private static readonly string[] CommandTypes =
        ["PlaceInitialArmies", "PlaceReinforcements", "TradeCards", "StartRegroup", "Attack", "Regroup", "MoveAfterConquest", "DecideAfterMission", "EndTurn"];

    private static readonly string[] EventTypes =
    [
        "InitialArmiesPlaced", "ReinforcementPoolComputed", "ReinforcementsPlaced", "CardsTraded", "CardAwarded", "BonusArmiesPlaced",
        "AttackResolved", "TerritoryConquered", "ParticipantEliminated", "GameWon", "ArmiesMovedAfterConquest", "ArmiesRegrouped",
        "PhaseChanged", "TurnStarted", "TurnEnded", "RoundAdvanced",
    ];

    private async Task<JsonNode> DocumentAsync()
    {
        var reply = await GetAsync("/openapi/v1.json");
        Assert.True(reply.Code == 200, reply.Describe());

        return reply.Json;
    }

    private static JsonNode Schema(JsonNode document, string name) =>
        document["components"]!["schemas"]![name] ?? throw new InvalidOperationException($"No schema {name}.");

    /// <summary>Follows a <c>$ref</c> into the components (a schema without one is returned as it is).</summary>
    private static JsonNode Resolve(JsonNode document, JsonNode schema) =>
        schema["$ref"]?.GetValue<string>() is { } reference ? Schema(document, reference["#/components/schemas/".Length..]) : schema;

    // ---- the document --------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task TheDocument_IsServed_AsOpenApi3_AtOpenapiV1Json()
    {
        var reply = await GetAsync("/openapi/v1.json");

        Assert.Equal(200, reply.Code);
        Assert.Equal("application/json", reply.ContentType);
        Assert.StartsWith("3.", reply.Json["openapi"]!.GetValue<string>());
        Assert.False(string.IsNullOrWhiteSpace(reply.Json["info"]!["title"]!.GetValue<string>()));
    }

    [Fact]
    public async Task TheDocument_ContainsEveryEndpoint_EachWithItsOwnOperationId()
    {
        var document = await DocumentAsync();

        var operations = document["paths"]!.AsObject()
            .SelectMany(path => path.Value!.AsObject().Select(operation => (Path: path.Key, Method: operation.Key.ToUpperInvariant(), Id: operation.Value!["operationId"]?.GetValue<string>())))
            .OrderBy(o => o.Path, StringComparer.Ordinal).ThenBy(o => o.Method, StringComparer.Ordinal)
            .ToArray();

        (string, string, string?)[] expected =
        [
            ("/api/games", "GET", "listGames"),
            ("/api/games", "POST", "createGame"),
            ("/api/games/{id}", "GET", "getGame"),
            ("/api/games/{id}/actions", "POST", "submitAction"),
            ("/api/games/{id}/bot-turn", "POST", "botTurn"),
            ("/api/games/{id}/events", "GET", "getEvents"),
            ("/api/games/{id}/legal-moves", "GET", "getLegalMoves"),
            ("/api/map", "GET", "getMap"),
        ];
        Assert.Equal(expected, operations);
        Assert.Equal(operations.Length, operations.Select(o => o.Id).Distinct().Count());
    }

    [Fact]
    public async Task TheOperations_DocumentTheirSuccessAndTheirProblems()
    {
        var document = await DocumentAsync();
        string[] Responses(string path, string method) => [.. document["paths"]![path]![method]!["responses"]!.AsObject().Select(r => r.Key).Order(StringComparer.Ordinal)];

        Assert.Equal(["201", "400"], Responses("/api/games", "post"));
        Assert.Equal(["200", "400"], Responses("/api/games", "get"));
        Assert.Equal(["200", "404"], Responses("/api/games/{id}", "get"));
        Assert.Equal(["200", "400", "404", "409", "422"], Responses("/api/games/{id}/actions", "post"));
        Assert.Equal(["200", "400", "404", "409", "422"], Responses("/api/games/{id}/bot-turn", "post"));
        Assert.Equal(["200", "400", "404"], Responses("/api/games/{id}/events", "get"));
        Assert.Equal(["200", "404"], Responses("/api/games/{id}/legal-moves", "get"));
        Assert.Equal(["200"], Responses("/api/map", "get"));
        Assert.NotNull(document["paths"]!["/api/games/{id}/actions"]!["post"]!["responses"]!["409"]!["content"]!["application/problem+json"]);
        Assert.NotNull(document["paths"]!["/api/games"]!["post"]!["responses"]!["201"]!["content"]!["application/json"]);
    }

    // ---- the discriminated unions ------------------------------------------------------------------------------------------------------

    private static void AssertDiscriminatedUnion(JsonNode document, string schemaName, string[] types, string memberSuffix)
    {
        var union = Resolve(document, Schema(document, schemaName));

        Assert.Equal("type", union["discriminator"]!["propertyName"]!.GetValue<string>());
        var alternatives = (union["oneOf"] ?? union["anyOf"])!.AsArray().Select(a => a!["$ref"]!.GetValue<string>()).ToArray();
        Assert.Equal(types.Select(t => $"#/components/schemas/{t}{memberSuffix}").Order(StringComparer.Ordinal), alternatives.Order(StringComparer.Ordinal));
        var mapping = union["discriminator"]!["mapping"]!.AsObject().ToDictionary(m => m.Key, m => m.Value!.GetValue<string>());
        Assert.Equal(types.Order(StringComparer.Ordinal), mapping.Keys.Order(StringComparer.Ordinal));
        Assert.All(types, type => Assert.Equal($"#/components/schemas/{type}{memberSuffix}", mapping[type]));

        // Each member NAMES its type with a one-value enum (or const) and requires it: that is what turns into a literal type in TypeScript.
        foreach (var type in types)
        {
            var member = Schema(document, $"{type}{memberSuffix}");
            var discriminator = member["properties"]!["type"]!;
            var values = (discriminator["enum"]?.AsArray().Select(v => v!.GetValue<string>()) ?? [discriminator["const"]!.GetValue<string>()]).ToArray();
            Assert.Equal([type], values);
            Assert.Contains("type", member["required"]!.AsArray().Select(r => r!.GetValue<string>()));
        }
    }

    [Fact]
    public async Task TheCommand_OfAnAction_IsAUnionOfTheNineCommands_DiscriminatedByType()
    {
        var document = await DocumentAsync();

        var body = Resolve(document, document["paths"]!["/api/games/{id}/actions"]!["post"]!["requestBody"]!["content"]!["application/json"]!["schema"]!);
        Assert.Equal(["command", "commandId", "expectedVersion"], body["properties"]!.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal));
        Assert.Equal(["command", "commandId", "expectedVersion"], body["required"]!.AsArray().Select(r => r!.GetValue<string>()).Order(StringComparer.Ordinal));
        Assert.Equal("uuid", body["properties"]!["commandId"]!["format"]!.GetValue<string>());
        Assert.Equal("#/components/schemas/ApiCommand", body["properties"]!["command"]!["$ref"]!.GetValue<string>());

        AssertDiscriminatedUnion(document, "ApiCommand", CommandTypes, "Command");
    }

    [Fact]
    public async Task TheEvents_OfAnAnswer_AreAUnionOfTheEventsOfTheGame_DiscriminatedByType()
    {
        var document = await DocumentAsync();

        AssertDiscriminatedUnion(document, "ApiEvent", EventTypes, "Event");
        // The event that is never shown to the table has no schema at all.
        Assert.Null(document["components"]!["schemas"]!["ObjectiveFellBackToCommonEvent"]);
        Assert.Null(document["components"]!["schemas"]!["MissionFulfilledEvent"]);
        Assert.Null(document["components"]!["schemas"]!["MissionDecisionMadeEvent"]);
    }

    [Fact]
    public async Task TheBotTurn_AnswersTheViewTheEventsAndTheCommandItPlayed()
    {
        var document = await DocumentAsync();

        var schema = Resolve(document, document["paths"]!["/api/games/{id}/bot-turn"]!["post"]!["responses"]!["200"]!["content"]!["application/json"]!["schema"]!);

        Assert.Equal(["command", "events", "game"], schema["properties"]!.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal));
        Assert.Equal("#/components/schemas/ApiCommand", schema["properties"]!["command"]!["$ref"]!.GetValue<string>());
        Assert.Equal("#/components/schemas/GameView", schema["properties"]!["game"]!["$ref"]!.GetValue<string>());
    }

    // ---- what the schemas say --------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task TheEnumerations_AreStrings_WithTheirNames()
    {
        var document = await DocumentAsync();

        string[] Values(string name) => [.. Schema(document, name)["enum"]!.AsArray().Select(v => v!.GetValue<string>())];
        Assert.Equal("string", Schema(document, "GamePhase")["type"]!.GetValue<string>());
        Assert.Equal(["InitialPlacement", "Reinforcement", "Attack", "Regroup", "Card", "Finished"], Values("GamePhase"));
        Assert.Equal(["Human", "Bot"], Values("ParticipantKind"));
        Assert.Equal(["Azul", "Rojo", "Negro", "Amarillo", "Verde", "Magenta"], Values("PlayerColor"));
        Assert.Equal(["Active", "Finished"], Values("GameStatus"));
    }

    [Fact]
    public async Task TheGameView_HasNoSeedAndNoDeck_AndItsFieldsAreRequired()
    {
        var document = await DocumentAsync();

        var view = Schema(document, "GameView");

        var properties = view["properties"]!.AsObject().Select(p => p.Key).ToArray();
        Assert.DoesNotContain(properties, p => p.Contains("seed", StringComparison.OrdinalIgnoreCase) || p.Contains("rng", StringComparison.OrdinalIgnoreCase) || p.Contains("deck", StringComparison.OrdinalIgnoreCase));
        Assert.Contains("activePrivate", properties);
        Assert.Contains("version", view["required"]!.AsArray().Select(r => r!.GetValue<string>()));
        Assert.Contains("id", view["required"]!.AsArray().Select(r => r!.GetValue<string>()));
        Assert.Equal("uuid", view["properties"]!["id"]!["format"]!.GetValue<string>());
    }

    // ---- the missions and the end of the game (PV6, PV-g) ---------------------------------------------------------------------------------

    private static string[] Required(JsonNode schema) => [.. schema["required"]!.AsArray().Select(r => r!.GetValue<string>()).Order(StringComparer.Ordinal)];

    private static string[] PropertyNames(JsonNode schema) => [.. schema["properties"]!.AsObject().Select(p => p.Key).Order(StringComparer.Ordinal)];

    [Fact]
    public async Task PVg_TheCommandOfTheDecision_AndTheEndOfTheGame_AreInTheContract()
    {
        var document = await DocumentAsync();

        var command = Schema(document, "DecideAfterMissionCommand");
        Assert.Equal(["keepPlaying", "seat", "type"], Required(command));
        Assert.Equal("boolean", command["properties"]!["keepPlaying"]!["type"]!.GetValue<string>());

        var won = Schema(document, "GameWonEvent");
        Assert.Equal(["byScore", "closedBy", "reason", "seat", "type"], Required(won));
        Assert.Equal("integer", won["properties"]!["closedBy"]!["type"]!.GetValue<string>());
        Assert.Equal("boolean", won["properties"]!["byScore"]!["type"]!.GetValue<string>());

        Assert.Equal("boolean", Schema(document, "LegalMovesView")["properties"]!["missionDecision"]!["type"]!.GetValue<string>());
    }

    [Fact]
    public async Task PVg_TheActivePrivatePart_SaysWhetherTheMissionIsFulfilledAndTheAnswerIsDue()
    {
        var document = await DocumentAsync();

        var priv = Schema(document, "ActivePrivateView");

        Assert.Equal("boolean", priv["properties"]!["missionFulfilled"]!["type"]!.GetValue<string>());
        Assert.Equal("boolean", priv["properties"]!["missionDecisionPending"]!["type"]!.GetValue<string>());
        Assert.Contains("missionFulfilled", Required(priv));
        Assert.Contains("missionDecisionPending", Required(priv));
        // The public parts of the view say nothing of the sort: only the private part of the active participant and the standings of a finished game do.
        foreach (var name in new[] { "TurnView", "ParticipantView", "GameSummary", "TerritoryView" })
        {
            Assert.DoesNotContain(PropertyNames(Schema(document, name)), p => p.Contains("mission", StringComparison.OrdinalIgnoreCase) || p.Contains("latch", StringComparison.OrdinalIgnoreCase) || p.Contains("decision", StringComparison.OrdinalIgnoreCase));
        }
    }

    [Fact]
    public async Task PVg_TheGameView_CarriesTheCloserAndTheStandings_WhichAreNullWhileTheGameIsOn()
    {
        var document = await DocumentAsync();

        var view = Schema(document, "GameView");

        Assert.Contains("closedBy", PropertyNames(view));
        Assert.Contains("standings", PropertyNames(view));
        Assert.Contains("standings", Required(view)); // always present, and null until the game is finished
        var standings = view["properties"]!["standings"]!.ToJsonString();
        Assert.Contains("FinalStandingsView", standings);
        Assert.Contains("null", standings);
        Assert.Contains("null", view["properties"]!["closedBy"]!.ToJsonString());
    }

    [Fact]
    public async Task PVg_TheStandings_HaveTheirOwnSchemas_WithEveryMissionEveryCounterAndTheWeights()
    {
        var document = await DocumentAsync();

        var final = Schema(document, "FinalStandingsView");
        Assert.Equal(["byScore", "rows", "weights"], Required(final));
        Assert.Equal("#/components/schemas/ScoreWeightsView", final["properties"]!["weights"]!["$ref"]!.GetValue<string>());
        Assert.Equal("array", final["properties"]!["rows"]!["type"]!.GetValue<string>());
        Assert.Equal("#/components/schemas/StandingView", final["properties"]!["rows"]!["items"]!["$ref"]!.GetValue<string>());

        var row = Schema(document, "StandingView");
        Assert.Equal(
            ["candidate", "commonObjectiveMet", "countriesAtEnd", "mission", "missionFulfilledRound", "points", "rank", "seat", "stats", "status"],
            PropertyNames(row));
        Assert.Contains("mission", Required(row));
        Assert.Contains("stats", Required(row));
        Assert.Contains("points", Required(row));
        Assert.Contains("null", row["properties"]!["missionFulfilledRound"]!.ToJsonString()); // the round, or none

        Assert.Equal(["armiesPlaced", "cardsEarned", "countriesConquered", "eliminations"], PropertyNames(Schema(document, "StatsView")));
        Assert.Equal(["armiesPlaced", "cardsEarned", "countriesAtEnd", "countriesConquered", "eliminations"], PropertyNames(Schema(document, "ScoreWeightsView")));
        Assert.Equal(["armiesPlaced", "cardsEarned", "countriesAtEnd", "countriesConquered", "eliminations", "total"], PropertyNames(Schema(document, "ScorePointsView")));
        Assert.Equal(["Alive", "Eliminated", "Winner"], Schema(document, "StandingStatus")["enum"]!.AsArray().Select(v => v!.GetValue<string>()));
    }

    [Fact]
    public async Task PVg_NoPrivateEvent_IsInTheDocument_AndNoEnumerationLetsNullIn()
    {
        var reply = await GetAsync("/openapi/v1.json");
        var document = reply.Json;

        // Neither as a schema nor as a member of the union of events nor as a word of the document: the table is never told of them.
        var schemas = document["components"]!["schemas"]!.AsObject().Select(s => s.Key).ToArray();
        Assert.DoesNotContain(schemas, name => name.StartsWith("MissionFulfilled", StringComparison.Ordinal) || name.StartsWith("MissionDecisionMade", StringComparison.Ordinal));
        Assert.DoesNotContain("\"MissionFulfilled\"", reply.Body);
        Assert.DoesNotContain("\"MissionDecisionMade\"", reply.Body);
        Assert.DoesNotContain("MissionFulfilledEvent", reply.Body);
        Assert.DoesNotContain("MissionDecisionMadeEvent", reply.Body);

        // Every enumeration is a plain list of names: nullability belongs to the property that may be empty (so the generated types are literals).
        foreach (var (name, schema) in document["components"]!["schemas"]!.AsObject())
        {
            if (schema!["enum"] is JsonArray values)
            {
                Assert.All(values, value => Assert.True(value is not null, $"The enumeration {name} lets null in."));
                Assert.Equal("string", schema["type"]!.GetValue<string>());
            }
        }

        Assert.Equal(["Elimination", "CommonObjective", "SecretObjective"], Schema(document, "WinReason")["enum"]!.AsArray().Select(v => v!.GetValue<string>()));
    }

    [Fact]
    public async Task TheListFilter_SaysWhichWordsItTakes_AndTheDefault()
    {
        var document = await DocumentAsync();

        var parameter = document["paths"]!["/api/games"]!["get"]!["parameters"]!.AsArray().Single(p => p!["name"]!.GetValue<string>() == "status")!;

        Assert.Equal("query", parameter["in"]!.GetValue<string>());
        Assert.Equal("string", parameter["schema"]!["type"]!.GetValue<string>());
        Assert.Equal(["Active", "Finished", "All"], parameter["schema"]!["enum"]!.AsArray().Select(v => v!.GetValue<string>()));
        Assert.Equal("Active", parameter["schema"]!["default"]!.GetValue<string>());
    }

    [Fact]
    public async Task TheProblems_AreOneSchemaWithTheStableCode()
    {
        var document = await DocumentAsync();

        var problem = Resolve(document, document["paths"]!["/api/games/{id}/actions"]!["post"]!["responses"]!["409"]!["content"]!["application/problem+json"]!["schema"]!);

        Assert.Contains("status", problem["properties"]!.AsObject().Select(p => p.Key));
        Assert.Contains("code", problem["properties"]!.AsObject().Select(p => p.Key));
        Assert.Contains("kind", problem["properties"]!.AsObject().Select(p => p.Key));
    }
}
