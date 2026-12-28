using System.Text.Json.Nodes;
using Teg.Api.IntegrationTests.Support;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// What the OpenAPI document says about the missions, through the real host over a store in memory (no database needed): the command
/// of the decision, the end of the game with its closer and its score, the legal move of the decision, no private event anywhere, and
/// enumerations that are plain strings (the nullability of a field belongs to the field, not to the enumeration).
/// </summary>
public sealed class MissionContractTests : IDisposable
{
    private readonly OfflineApi _api = new();

    public void Dispose() => _api.Dispose();

    private async Task<JsonNode> DocumentAsync()
    {
        var reply = await _api.GetAsync("/openapi/v1.json");
        Assert.True(reply.Code == 200, reply.Describe());

        return reply.Json;
    }

    private static JsonNode Schema(JsonNode document, string name) =>
        document["components"]!["schemas"]![name] ?? throw new InvalidOperationException($"No schema {name}.");

    private static string[] Required(JsonNode schema) => [.. schema["required"]!.AsArray().Select(r => r!.GetValue<string>()).Order(StringComparer.Ordinal)];

    [Fact]
    public async Task PV3_TheCommandOfTheDecision_IsAMemberOfTheUnion_WithItsSeatAndItsAnswer()
    {
        var document = await DocumentAsync();

        var union = Schema(document, "ApiCommand");
        var alternatives = union["oneOf"]!.AsArray().Select(a => a!["$ref"]!.GetValue<string>()).ToArray();
        Assert.Contains("#/components/schemas/DecideAfterMissionCommand", alternatives);
        Assert.Equal("#/components/schemas/DecideAfterMissionCommand", union["discriminator"]!["mapping"]!["DecideAfterMission"]!.GetValue<string>());

        var command = Schema(document, "DecideAfterMissionCommand");
        Assert.Equal(["DecideAfterMission"], command["properties"]!["type"]!["enum"]!.AsArray().Select(v => v!.GetValue<string>()));
        Assert.Equal(["keepPlaying", "seat", "type"], Required(command));
        Assert.Equal("boolean", command["properties"]!["keepPlaying"]!["type"]!.GetValue<string>());
        Assert.Equal("integer", command["properties"]!["seat"]!["type"]!.GetValue<string>());
    }

    [Fact]
    public async Task PV3_TheEndOfTheGame_CarriesWhoClosedItAndWhetherTheScoreDecidedIt()
    {
        var document = await DocumentAsync();

        var won = Schema(document, "GameWonEvent");

        Assert.Equal("integer", won["properties"]!["closedBy"]!["type"]!.GetValue<string>());
        Assert.Equal("boolean", won["properties"]!["byScore"]!["type"]!.GetValue<string>());
        Assert.Equal(["byScore", "closedBy", "reason", "seat", "type"], Required(won));
    }

    [Fact]
    public async Task PV3_TheLegalMoves_SayWhetherTheMissionDecisionIsPending()
    {
        var document = await DocumentAsync();

        var moves = Schema(document, "LegalMovesView");

        Assert.Equal("boolean", moves["properties"]!["missionDecision"]!["type"]!.GetValue<string>());
        Assert.Contains("missionDecision", Required(moves));
    }

    [Fact]
    public async Task PV1_NoPrivateEvent_HasASchema_AndTheUnionOfTheEventsHasNoMemberForThem()
    {
        var document = await DocumentAsync();

        var schemas = document["components"]!["schemas"]!.AsObject().Select(s => s.Key).ToArray();
        var events = Schema(document, "ApiEvent")["oneOf"]!.AsArray().Select(a => a!["$ref"]!.GetValue<string>()).ToArray();

        Assert.DoesNotContain(schemas, name => name.StartsWith("MissionFulfilled", StringComparison.Ordinal) || name.StartsWith("MissionDecisionMade", StringComparison.Ordinal));
        Assert.DoesNotContain(events, reference => reference.Contains("Mission", StringComparison.Ordinal));
        Assert.Equal(16, events.Length);
        Assert.Contains("#/components/schemas/GameWonEvent", events);
    }

    [Fact]
    public async Task PV6_TheEnumerations_AreStringsWithoutNull_TheNullabilityBelongsToTheField()
    {
        var document = await DocumentAsync();

        var reasons = Schema(document, "WinReason");

        Assert.Equal("string", reasons["type"]!.GetValue<string>());
        Assert.Equal(
            ["Elimination", "CommonObjective", "SecretObjective"],
            reasons["enum"]!.AsArray().Select(v => v!.GetValue<string>()));

        // Every enumeration of the document: strings only, none lets null in.
        foreach (var (name, schema) in document["components"]!["schemas"]!.AsObject())
        {
            if (schema!["enum"] is not JsonArray values)
            {
                continue;
            }

            Assert.All(values, value => Assert.True(value is not null, $"The enumeration {name} lets null in."));
            Assert.Equal("string", schema["type"]!.GetValue<string>());
        }

        // The field that may be empty says so itself.
        var winReason = Schema(document, "GameView")["properties"]!["winReason"]!.ToJsonString();
        Assert.Contains("null", winReason);
        Assert.Contains("WinReason", winReason);
    }
}
