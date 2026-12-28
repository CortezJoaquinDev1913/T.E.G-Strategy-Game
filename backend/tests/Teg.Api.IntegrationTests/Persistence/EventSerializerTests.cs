using System.Text.Json;
using Teg.Api.IntegrationTests.Support;
using Teg.Domain.Collections;
using Teg.Domain.Events;
using Teg.Domain.State;
using Teg.Infrastructure.Persistence.Mapping;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// A3/A5 for the history: every event is stored in FULL as a type name plus a JSON document, and comes back EQUAL, so a stored game
/// replays what happened (the masking for the table is the Application's job, not the store's).
/// </summary>
public class EventSerializerTests
{
    private static ValueArray<ArmyPlacement> Placements() =>
        new[] { new ArmyPlacement("china", 3), new ArmyPlacement("gobi", 2) }.ToValueArray();

    /// <summary>One event of EVERY kind, with values that are not defaults.</summary>
    private static readonly GameEvent[] Samples =
    [
        new InitialArmiesPlaced(1, 2, Placements()),
        new ReinforcementPoolComputed(2, 5, new[] { new ContinentPool("asia", 7), new ContinentPool("oceania", 2) }.ToValueArray()),
        new ReinforcementsPlaced(0, Placements()),
        new CardsTraded(3, new[] { "china", "gobi", "aral" }.ToValueArray(), 15),
        new CardAwarded(1, "francia"),
        new BonusArmiesPlaced(1, "francia", 2),
        new AttackResolved(2, "china", "mongolia", new[] { 6, 5, 1 }.ToValueArray(), new[] { 4, 4 }.ToValueArray(), 1, 1),
        new TerritoryConquered(2, "china", "mongolia", 1),
        new ParticipantEliminated(1, 2, new[] { "alaska", "yukon" }.ToValueArray()),
        new ObjectiveFellBackToCommon(3),
        new MissionFulfilled(1, 4),
        new MissionDecisionMade(1, KeepPlaying: false),
        new GameWon(2, WinReason.SecretObjective, ClosedBy: 1, ByScore: true),
        new ArmiesMovedAfterConquest(2, "china", "mongolia", 3),
        new ArmiesRegrouped(0, "china", "gobi", 4),
        new PhaseChanged(1, GamePhase.Attack, GamePhase.Regroup),
        new TurnStarted(3, 4, GamePhase.Reinforcement),
        new TurnEnded(3),
        new RoundAdvanced(5),
    ];

    private static IEnumerable<Type> EveryEventType() =>
        typeof(GameEvent).Assembly.GetTypes().Where(type => type is { IsAbstract: false } && type.IsSubclassOf(typeof(GameEvent)));

    public static IEnumerable<object[]> EverySample() => Samples.Select(sample => new object[] { sample });

    [Fact]
    public void A3_ThereIsASampleForEveryKindOfEvent_SoANewEventCannotBeForgottenHere()
    {
        var sampled = Samples.Select(sample => sample.GetType()).ToHashSet();

        Assert.Equal(EveryEventType().Select(type => type.Name).Order(), sampled.Select(type => type.Name).Order());
        Assert.Equal(19, sampled.Count);
    }

    [Fact]
    public void A3_TheSerializerKnowsEveryKindOfEvent_ByTheNameOfItsRecord()
    {
        Assert.Equal(EveryEventType().Select(type => type.Name).Order(), EventSerializer.KnownTypes.Select(type => type.Name).Order());
    }

    [Theory]
    [MemberData(nameof(EverySample))]
    public void A5_EveryKindOfEvent_ComesBackEqual(GameEvent original)
    {
        var type = EventSerializer.TypeOf(original);
        var payload = EventSerializer.Serialize(original);

        Assert.Equal(original.GetType().Name, type);
        Assert.Equal(original, EventSerializer.Deserialize(type, payload));
    }

    [Fact]
    public void A3_ThePayloadFormat_IsStable_CamelCaseNamesStringEnumsAndPlainArrays()
    {
        using var phase = JsonDocument.Parse(EventSerializer.Serialize(new PhaseChanged(1, GamePhase.Attack, GamePhase.Regroup)));
        using var placed = JsonDocument.Parse(EventSerializer.Serialize(new InitialArmiesPlaced(1, 2, Placements())));
        using var won = JsonDocument.Parse(EventSerializer.Serialize(new GameWon(2, WinReason.SecretObjective, ClosedBy: 1, ByScore: true)));
        using var mission = JsonDocument.Parse(EventSerializer.Serialize(new MissionFulfilled(1, 4)));
        using var decision = JsonDocument.Parse(EventSerializer.Serialize(new MissionDecisionMade(1, KeepPlaying: false)));

        Assert.Equal(1, phase.RootElement.GetProperty("seat").GetInt32());
        Assert.Equal("Attack", phase.RootElement.GetProperty("from").GetString());
        Assert.Equal("Regroup", phase.RootElement.GetProperty("to").GetString());

        var placements = placed.RootElement.GetProperty("placements");
        Assert.Equal(JsonValueKind.Array, placements.ValueKind);
        Assert.Equal("china", placements[0].GetProperty("territoryId").GetString());
        Assert.Equal(3, placements[0].GetProperty("armies").GetInt32());

        Assert.Equal("SecretObjective", won.RootElement.GetProperty("reason").GetString());
        Assert.Equal(1, won.RootElement.GetProperty("closedBy").GetInt32());
        Assert.True(won.RootElement.GetProperty("byScore").GetBoolean());
        Assert.Equal((1, 4), (mission.RootElement.GetProperty("seat").GetInt32(), mission.RootElement.GetProperty("round").GetInt32()));
        Assert.False(decision.RootElement.GetProperty("keepPlaying").GetBoolean());
    }

    [Fact]
    public void PS2_TheGameWonOfAGameSavedBeforeTheScore_ReadsWithNoCloser_SoTheWinnerClosedIt()
    {
        // The payload the store holds for every game that finished before the closer and the score existed.
        var legacy = EventSerializer.Deserialize("GameWon", """{"seat":1,"reason":"CommonObjective"}""");

        Assert.Equal(new GameWon(1, WinReason.CommonObjective), legacy);
        var won = Assert.IsType<GameWon>(legacy);
        Assert.Null(won.ClosedBy);
        Assert.False(won.ByScore);
    }

    [Fact]
    public void PV1_TheTwoPrivateEvents_ArePartOfTheStoredHistory_InFull()
    {
        // The store keeps the whole record (a replay needs it); hiding them is the Application's job (PublicEvents).
        var latched = new MissionFulfilled(0, 3);
        var answered = new MissionDecisionMade(0, KeepPlaying: true);

        Assert.Equal(latched, EventSerializer.Deserialize("MissionFulfilled", EventSerializer.Serialize(latched)));
        Assert.Equal(answered, EventSerializer.Deserialize("MissionDecisionMade", EventSerializer.Serialize(answered)));
        Assert.Contains(typeof(MissionFulfilled), EventSerializer.KnownTypes);
        Assert.Contains(typeof(MissionDecisionMade), EventSerializer.KnownTypes);
    }

    [Fact]
    public void A3_AnUnknownKindOfEvent_IsRefused_NotGuessed()
    {
        var failure = Assert.Throws<InvalidOperationException>(() => EventSerializer.Deserialize("NoSuchEvent", "{}"));

        Assert.Contains("NoSuchEvent", failure.Message);
    }

    [Fact]
    public void A5_TheEventsOfWholeGames_ComeBackEqualInOrder()
    {
        var kinds = new HashSet<string>();
        var count = 0;

        foreach (var (participants, conqueror) in new[] { (2, 0), (3, 1), (4, 2) })
        {
            var start = DealHumans(31 + participants, participants);
            foreach (var step in Playout.Run(start, participants, 400, conqueror))
            {
                foreach (var original in step.After.Events)
                {
                    var restored = EventSerializer.Deserialize(EventSerializer.TypeOf(original), EventSerializer.Serialize(original));

                    Assert.Equal(original, restored);
                    kinds.Add(EventSerializer.TypeOf(original));
                    count++;
                }
            }
        }

        Assert.True(count > 1000, $"only {count} events were exercised");
        Assert.True(kinds.Count >= 10, $"only {kinds.Count} kinds of event were exercised: {string.Join(", ", kinds.Order())}");
    }
}
