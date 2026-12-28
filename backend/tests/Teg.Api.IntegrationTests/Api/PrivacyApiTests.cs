using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Teg.Api.IntegrationTests.Support;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;
using static Teg.Api.IntegrationTests.Support.Scenarios;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// What the table reads while a mission is fulfilled and the game goes on, over the real host and a real PostgreSQL (PV1, PV4, PV-e,
/// PV-f): nobody may learn, from anything the API shows, that a participant fulfilled their mission, answered the question it asks, or
/// that the question was ever asked, until the game is over; and then the standings show every mission and every counter.
/// Hiding the screen (what the active participant alone sees in <c>activePrivate</c> and in the legal moves) is cosmetic in a shared
/// screen (R§2); what the API guarantees is what is asserted here.
/// </summary>
[Collection(PostgresApiMissionsCollection.Name)]
public partial class PrivacyApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    [GeneratedRegex("mission|latch|fulfil|decision", RegexOptions.IgnoreCase)]
    private static partial Regex PrivateWords();

    private static readonly string[] PrivateEvents = ["MissionFulfilled", "MissionDecisionMade"];

    /// <summary>The view as the whole table reads it: what the active participant alone may see is taken out.</summary>
    private static JsonObject PublicPartOf(JsonNode view)
    {
        var copy = view.DeepClone().AsObject();
        copy.Remove("activePrivate");

        return copy;
    }

    /// <summary>A command id that is the same in two games that play the same public moves.</summary>
    private static Guid IdOfStep(int step) => new(step, 0, 0, [0, 0, 0, 0, 0, 0, 0, 1]);

    // ---- PV-e: nothing is shown while the game goes on -------------------------------------------------------------------------------

    [Fact]
    public async Task PVe_AMissionThatIsFulfilledAndContinued_LeavesNoTraceInWhatTheTableReads_WhileTheGameGoesOn()
    {
        var oneShort = MissionOneConquestShort();
        var (hero, other) = (oneShort.ActiveSeat, 1 - oneShort.ActiveSeat);
        var game = await HttpGame.SeededAsync(this, oneShort);
        var shown = new List<string>();

        async Task ReadTheTableAsync(Reply reply)
        {
            shown.Add(reply.Json["events"]!.ToJsonString());
            shown.Add(PublicPartOf(reply.Json["game"]!).ToJsonString());
            shown.Add(PublicPartOf((await GetAsync(game.Url())).Json).ToJsonString());
            shown.Add((await GetAsync(game.Url("/events"))).Body);
            shown.Add((await GetAsync("/api/games?status=all")).Body);
        }

        // The hero attacks until the dice give the country that fulfils the mission, occupies it, and answers "Sí, quiero".
        var attacks = 0;
        while (game.Local.Turn.PendingConquest is null)
        {
            Assert.True(attacks++ < 20, "The dice never gave the country.");
            await ReadTheTableAsync(await game.SubmitAsync(new Attack(hero, MissionOrigin, MissionPrey)));
        }

        await ReadTheTableAsync(await game.SubmitAsync(new MoveAfterConquest(hero, 3)));
        Assert.True(game.Local.Turn.MissionDecisionPending);
        await ReadTheTableAsync(await game.SubmitAsync(new DecideAfterMission(hero, KeepPlaying: true)));
        Assert.True(game.Local.Participants[hero].MissionFulfilled); // the engine did latch it, and the game is on
        Assert.Equal("Active", game.View["status"]!.GetValue<string>());

        // The table goes on: the turn passes to the other seat and back to the hero.
        await ReadTheTableAsync(await game.SubmitAsync(new EndTurn(hero)));
        var theOthersTurn = await GetAsync(game.Url());
        Assert.Equal(other, theOthersTurn.Json["activeSeat"]!.GetValue<int>());
        Assert.False(theOthersTurn.Json["activePrivate"]!["missionFulfilled"]!.GetValue<bool>()); // the one who has the turn is not the one who fulfilled it
        Assert.False(theOthersTurn.Json["activePrivate"]!["missionDecisionPending"]!.GetValue<bool>());
        await ReadTheTableAsync(await game.SubmitAsync(new EndTurn(other)));

        Assert.All(shown, body => Assert.DoesNotMatch(PrivateWords(), body));
        var types = OfflineApi.EventTypes((await GetAsync(game.Url("/events"))).Json);
        Assert.DoesNotContain(types, type => PrivateEvents.Contains(type));
        await game.VerifyRecordAsync(); // the history has no hole, as many events as the table was told of (the answer is a command of its own that shows nothing)
    }

    /// <summary>The same public moves in a game where the hero fulfilled their mission and one where they did not: <paramref name="answers"/> says whether the hero's mission is the one that was fulfilled.</summary>
    private async Task<(HttpGame Game, List<string> Replies)> PlayTheSamePublicMovesAsync(GameState oneShort, bool answers)
    {
        var hero = oneShort.ActiveSeat;
        var other = 1 - hero;
        var game = await HttpGame.SeededAsync(this, answers ? oneShort : oneShort with
        {
            Participants = oneShort.Participants.Select(p => p.Seat == hero ? p with { Objective = Objective.None } : p).ToValueArray(),
        });
        var replies = new List<string>();
        var step = 0;

        async Task PlayAsync(GameCommand command) => replies.Add((await game.SubmitAsync(command, IdOfStep(++step))).Json["events"]!.ToJsonString());

        while (game.Local.Turn.PendingConquest is null)
        {
            await PlayAsync(new Attack(hero, MissionOrigin, MissionPrey));
        }

        await PlayAsync(new MoveAfterConquest(hero, 3));
        if (answers)
        {
            Assert.True(game.Local.Turn.MissionDecisionPending);
            await game.SubmitAsync(new DecideAfterMission(hero, KeepPlaying: true), Guid.NewGuid()); // the one command only this game has
        }
        else
        {
            Assert.False(game.Local.Turn.MissionDecisionPending);
        }

        await PlayAsync(new EndTurn(hero));
        await PlayAsync(new EndTurn(other));
        while (game.Local.Phase == GamePhase.Reinforcement)
        {
            await PlayAsync(WholePool(game.Local)); // the hero's Refuerzo of the second round, pool after pool
        }

        await PlayAsync(new EndTurn(hero));

        return (game, replies);
    }

    [Fact]
    public async Task PVe_TwoGamesThatPlayTheSamePublicMoves_ShowTheSameHistoryWord_ForWord_SeqAndVersionIncluded_WhetherOrNotAMissionWasFulfilled()
    {
        var oneShort = MissionOneConquestShort();

        var (latched, latchedReplies) = await PlayTheSamePublicMovesAsync(oneShort, answers: true);
        var (plain, plainReplies) = await PlayTheSamePublicMovesAsync(oneShort, answers: false);

        // The answer "Sí, quiero" is an action of its own: the game that has it is one version ahead...
        Assert.Equal(plain.Local.Version + 1, latched.Local.Version);
        Assert.Contains(latched.Local.Participants, p => p.MissionFulfilled);
        Assert.DoesNotContain(plain.Local.Participants, p => p.MissionFulfilled);

        // ... and nothing the history says tells them apart: not an event, not a seq, not a version, not a hole.
        var latchedHistory = (await GetAsync(latched.Url("/events"))).Body;
        var plainHistory = (await GetAsync(plain.Url("/events"))).Body;
        Assert.Equal(plainHistory, latchedHistory);
        Assert.Equal(plainReplies, latchedReplies);
        Assert.NotEmpty(JsonNode.Parse(plainHistory)!.AsArray());
        var seqs = JsonNode.Parse(latchedHistory)!.AsArray().Select(e => e!["seq"]!.GetValue<int>()).ToArray();
        Assert.Equal(Enumerable.Range(1, seqs.Length), seqs);

        // Every cursor reads the same too.
        foreach (var cursor in new[] { 0, 1, seqs.Length / 2, seqs.Length - 1, seqs.Length })
        {
            Assert.Equal(
                (await GetAsync(plain.Url($"/events?afterSeq={cursor}"))).Body,
                (await GetAsync(latched.Url($"/events?afterSeq={cursor}"))).Body);
        }

        // The view of the table is the same apart from the version (every action raises it, and that cannot be hidden from the one who acts).
        JsonObject Table(JsonNode view)
        {
            var copy = PublicPartOf(view);
            copy.Remove("id");
            copy.Remove("version");

            return copy;
        }

        var latchedView = (await GetAsync(latched.Url())).Json;
        var plainView = (await GetAsync(plain.Url())).Json;
        Assert.Equal(Table(plainView).ToJsonString(), Table(latchedView).ToJsonString());
        Assert.Equal(plainView["version"]!.GetValue<int>() + 1, latchedView["version"]!.GetValue<int>());
    }

    // ---- PV4 / PV-f: the standings -----------------------------------------------------------------------------------------------------

    [Fact]
    public async Task PV4_WhileTheGameIsOn_TheViewHasNoStandingsAndNoCloser_EvenWhenAMissionIsLatched()
    {
        var game = await HttpGame.SeededAsync(this, Deciding(MissionOneConquestShort())); // the mission is fulfilled and the answer is pending

        var view = (await GetAsync(game.Url())).Json;

        Assert.Equal("Active", view["status"]!.GetValue<string>());
        Assert.Null(view["standings"]);
        Assert.Null(view["closedBy"]);
        Assert.Null(view["winner"]);
        Assert.Null(view["winReason"]);
        foreach (var summary in (await GetAsync("/api/games?status=all")).Json.AsArray())
        {
            Assert.DoesNotMatch(PrivateWords(), summary!.ToJsonString());
        }
    }

    [Fact]
    public async Task PVf_WhenTheGameIsFinished_TheViewShowsTheStandings_EveryMissionEveryCounterAndTheirPoints()
    {
        var oneShort = MissionOneConquestShort();
        var hero = oneShort.ActiveSeat;
        var other = 1 - hero;
        var game = await HttpGame.SeededAsync(this, Deciding(oneShort));

        var closed = await game.SubmitAsync(new DecideAfterMission(hero, KeepPlaying: false)); // "No, paso"
        Assert.Equal(200, closed.Code);

        var view = (await GetAsync(game.Url())).Json;
        Assert.Equal("Finished", view["status"]!.GetValue<string>());
        Assert.Equal(hero, view["winner"]!.GetValue<int>());
        Assert.Equal(hero, view["closedBy"]!.GetValue<int>());
        Assert.Null(view["activePrivate"]);

        var standings = view["standings"]!;
        Assert.False(standings["byScore"]!.GetValue<bool>()); // only the hero fulfilled a mission: no competition
        var weights = standings["weights"]!;
        Assert.Equal((5m, 2m, 20m, 0.5m, 3m), (
            weights["countriesAtEnd"]!.GetValue<decimal>(), weights["countriesConquered"]!.GetValue<decimal>(), weights["eliminations"]!.GetValue<decimal>(),
            weights["armiesPlaced"]!.GetValue<decimal>(), weights["cardsEarned"]!.GetValue<decimal>()));

        var rows = standings["rows"]!.AsArray();
        Assert.Equal([0, 1], rows.Select(r => r!["seat"]!.GetValue<int>()).Order()); // everybody is in the table, nobody twice
        Assert.Equal(2, rows.Count);
        foreach (var row in rows.Select(r => r!))
        {
            var seat = row["seat"]!.GetValue<int>();
            var local = game.Local.Participants[seat];

            // Every participant: the mission revealed, and every counter next to what it is worth.
            Assert.NotNull(row["mission"]);
            Assert.NotEqual("None", row["mission"]!["kind"]!.GetValue<string>());
            var stats = row["stats"]!;
            Assert.Equal(local.Stats.CountriesConquered, stats["countriesConquered"]!.GetValue<int>());
            Assert.Equal(local.Stats.Eliminations, stats["eliminations"]!.GetValue<int>());
            Assert.Equal(local.Stats.ArmiesPlaced, stats["armiesPlaced"]!.GetValue<int>());
            Assert.Equal(local.Stats.CardsEarned, stats["cardsEarned"]!.GetValue<int>());
            var countries = game.Local.Territories.Count(t => t.Owner == seat);
            Assert.Equal(countries, row["countriesAtEnd"]!.GetValue<int>());

            var points = row["points"]!;
            Assert.Equal(countries * 5m, points["countriesAtEnd"]!.GetValue<decimal>());
            Assert.Equal(local.Stats.CountriesConquered * 2m, points["countriesConquered"]!.GetValue<decimal>());
            Assert.Equal(local.Stats.Eliminations * 20m, points["eliminations"]!.GetValue<decimal>());
            Assert.Equal(local.Stats.ArmiesPlaced * 0.5m, points["armiesPlaced"]!.GetValue<decimal>());
            Assert.Equal(local.Stats.CardsEarned * 3m, points["cardsEarned"]!.GetValue<decimal>());
            Assert.Equal(
                points["countriesAtEnd"]!.GetValue<decimal>() + points["countriesConquered"]!.GetValue<decimal>() + points["eliminations"]!.GetValue<decimal>()
                    + points["armiesPlaced"]!.GetValue<decimal>() + points["cardsEarned"]!.GetValue<decimal>(),
                points["total"]!.GetValue<decimal>());
        }

        var heroRow = rows.Single(r => r!["seat"]!.GetValue<int>() == hero)!;
        var otherRow = rows.Single(r => r!["seat"]!.GetValue<int>() == other)!;
        Assert.Equal("Winner", heroRow["status"]!.GetValue<string>());
        Assert.Equal("Alive", otherRow["status"]!.GetValue<string>());
        Assert.True(heroRow["candidate"]!.GetValue<bool>());
        Assert.False(otherRow["candidate"]!.GetValue<bool>());
        Assert.Equal("Occupation", heroRow["mission"]!["kind"]!.GetValue<string>());
        Assert.Equal(3, heroRow["mission"]!["number"]!.GetValue<int>());
        Assert.Equal(1, heroRow["missionFulfilledRound"]!.GetValue<int>());
        Assert.Null(otherRow["missionFulfilledRound"]);
        Assert.Equal(1, heroRow["stats"]!["countriesConquered"]!.GetValue<int>());

        // The rows go by score, and the winner is not always the first: the other seat holds far more countries but fulfilled nothing.
        Assert.Equal(1, otherRow["rank"]!.GetValue<int>());
        Assert.Equal(2, heroRow["rank"]!.GetValue<int>());
        Assert.True(otherRow["points"]!["total"]!.GetValue<decimal>() > heroRow["points"]!["total"]!.GetValue<decimal>());
        Assert.Equal([other, hero], rows.Select(r => r!["seat"]!.GetValue<int>()));
    }
}
