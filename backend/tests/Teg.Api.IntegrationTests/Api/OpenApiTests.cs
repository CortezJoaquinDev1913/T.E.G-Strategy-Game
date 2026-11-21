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
        ["PlaceInitialArmies", "PlaceReinforcements", "TradeCards", "StartRegroup", "Attack", "Regroup", "MoveAfterConquest", "EndTurn"];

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
    public async Task TheCommand_OfAnAction_IsAUnionOfTheEightCommands_DiscriminatedByType()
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
