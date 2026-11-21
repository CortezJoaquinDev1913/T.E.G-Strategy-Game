using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Teg.Api.IntegrationTests.Support;
using Teg.Infrastructure.Persistence;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// The 409 cases and the failures (A2, A3) through the real host: a stale or repeated action changes NOTHING (the same rows before and
/// after), a repeat answers with the CURRENT game, two racing writers have exactly one winner, and a store that breaks down in the
/// middle of an action answers a bare 500 and leaves the game as it was.
/// </summary>
[Collection(PostgresApiConflictsCollection.Name)]
public class ConflictApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    private async Task<(JsonNode Start, JsonNode After)> GameWithOneActionAsync()
    {
        var start = await CreateAsync(31, H, B);
        var answer = await SubmitOkAsync(start, await PlaceFirstPoolAsync(start));

        return (start, answer["game"]!);
    }

    // ---- stale version -----------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A2_AStaleVersion_Is409_VersionConflict_AndTheDatabaseIsUnchanged()
    {
        var (start, current) = await GameWithOneActionAsync(); // the game is at version 1; the next client still looks at version 0
        var before = await SnapshotAsync(IdOf(start));
        var historyBefore = (await GetAsync(GameUrl(start, "/events"))).Body;

        var reply = await SubmitAsync(current, await PlaceFirstPoolAsync(current), expectedVersion: 0);

        Assert.Equal(409, reply.Code);
        Assert.Equal("application/problem+json", reply.ContentType);
        Assert.Equal(409, reply.Json["status"]!.GetValue<int>());
        Assert.Equal("VERSION_CONFLICT", reply.ProblemCode);
        Assert.Equal("VERSION_CONFLICT", reply.Json["kind"]!.GetValue<string>());
        Assert.False(string.IsNullOrWhiteSpace(reply.Json["detail"]?.GetValue<string>()));
        Assert.Equal(before, await SnapshotAsync(IdOf(start))); // every row of the game, its commands and its events
        Assert.Equal(current.ToJsonString(), (await ViewAsync(start)).ToJsonString());
        Assert.Equal(historyBefore, (await GetAsync(GameUrl(start, "/events"))).Body);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(2)]
    [InlineData(7)]
    [InlineData(-1)]
    public async Task A2_AnyVersionButTheCurrentOne_Is409(int expected)
    {
        var (start, current) = await GameWithOneActionAsync(); // version 1
        var before = await SnapshotAsync(IdOf(start));

        var reply = await SubmitAsync(current, await PlaceFirstPoolAsync(current), expectedVersion: expected);

        Assert.Equal(409, reply.Code);
        Assert.Equal("VERSION_CONFLICT", reply.ProblemCode);
        Assert.Equal(before, await SnapshotAsync(IdOf(start)));
    }

    [Fact]
    public async Task A2_AfterAConflict_TheClientThatRefetchesCanGoOn()
    {
        var (start, current) = await GameWithOneActionAsync();
        var command = await PlaceFirstPoolAsync(current);
        Assert.Equal(409, (await SubmitAsync(current, command, expectedVersion: 0)).Code);

        var refetched = await ViewAsync(start);
        var answer = await SubmitOkAsync(refetched, command);

        Assert.Equal(2, VersionOf(answer["game"]!));
    }

    // ---- the same command id -----------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A2_ARepeatedCommandId_Is409_AlreadyApplied_WithTheCurrentGame_AndNothingIsAppliedTwice()
    {
        var start = await CreateAsync(31, H, B);
        var command = await PlaceFirstPoolAsync(start);
        var commandId = Guid.NewGuid();
        var first = await SubmitAsync(start, command, commandId);
        Assert.Equal(200, first.Code);
        var before = await SnapshotAsync(IdOf(start));

        var repeat = await SubmitAsync(start, command, commandId, expectedVersion: 1); // same id, even against the new version

        Assert.Equal(409, repeat.Code);
        Assert.Equal("application/problem+json", repeat.ContentType);
        Assert.Equal("ALREADY_APPLIED", repeat.ProblemCode);
        Assert.Equal("ALREADY_APPLIED", repeat.Json["kind"]!.GetValue<string>());
        // The body carries the game as it is NOW, so that the client that lost the answer can carry on from it.
        Assert.Equal(first.Json["game"]!.ToJsonString(), repeat.Json["game"]!.ToJsonString());
        Assert.Equal(1, VersionOf(repeat.Json["game"]!));
        Assert.Equal(before, await SnapshotAsync(IdOf(start)));
        Assert.Equal(1L, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", IdOf(start))));
    }

    [Fact]
    public async Task A2_ARepeatedCommandId_IsAlreadyApplied_EvenWhenTheVersionIsStaleToo()
    {
        var start = await CreateAsync(31, H, B);
        var commandId = Guid.NewGuid();
        var first = await SubmitOkAsync(start, await PlaceFirstPoolAsync(start), commandId);
        var second = await SubmitOkAsync(first["game"]!, await PlaceFirstPoolAsync(first["game"]!)); // the game moved on to version 2
        var before = await SnapshotAsync(IdOf(start));

        var repeat = await SubmitAsync(start, await PlaceFirstPoolAsync(start), commandId, expectedVersion: 0); // old id AND old version

        Assert.Equal(409, repeat.Code);
        Assert.Equal("ALREADY_APPLIED", repeat.ProblemCode); // a repeat is recognised before the version is judged
        Assert.Equal(2, VersionOf(repeat.Json["game"]!));
        Assert.Equal(second["game"]!.ToJsonString(), repeat.Json["game"]!.ToJsonString());
        Assert.Equal(before, await SnapshotAsync(IdOf(start)));
    }

    [Fact]
    public async Task A2_TheSameIdOnAnotherGame_IsNotARepeat()
    {
        var first = await CreateAsync(31, H, B);
        var second = await CreateAsync(32, H, B);
        var commandId = Guid.NewGuid();
        Assert.Equal(200, (await SubmitAsync(first, await PlaceFirstPoolAsync(first), commandId)).Code);

        var reply = await SubmitAsync(second, await PlaceFirstPoolAsync(second), commandId);

        Assert.Equal(200, reply.Code);
    }

    // ---- two writers at once ---------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A2_TwoWritersWithTheSameExpectedVersion_AtTheSameTime_ExactlyOneWins()
    {
        for (var round = 0; round < 3; round++)
        {
            var start = await CreateAsync(40 + round, H, B);
            var command = await PlaceFirstPoolAsync(start);
            var before = await SnapshotAsync(IdOf(start));

            var replies = await Task.WhenAll(
                Enumerable.Range(0, 2).Select(_ => SubmitAsync(start, command, Guid.NewGuid(), expectedVersion: 0)));

            Assert.True(replies.Count(r => r.Code == 200) == 1, string.Join(" | ", replies.Select(r => r.Describe())));
            var loser = replies.Single(r => r.Code != 200);
            Assert.Equal(409, loser.Code);
            Assert.Equal("VERSION_CONFLICT", loser.ProblemCode);

            // The winner's action is in the database once, and only once.
            var winner = replies.Single(r => r.Code == 200).Json;
            var game = await ViewAsync(start);
            Assert.Equal(1, VersionOf(game));
            Assert.Equal(winner["game"]!.ToJsonString(), game.ToJsonString());
            Assert.Equal(1L, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", IdOf(start))));
            var events = (await GetAsync(GameUrl(start, "/events"))).Json.AsArray();
            Assert.Equal(winner["events"]!.AsArray().Count, events.Count);
            Assert.NotEqual(before, await SnapshotAsync(IdOf(start)));
        }
    }

    [Fact]
    public async Task A2_TheSameActionSentTwiceAtTheSameTime_IsAppliedOnce()
    {
        var start = await CreateAsync(33, H, B);
        var command = await PlaceFirstPoolAsync(start);
        var commandId = Guid.NewGuid();

        var replies = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ => SubmitAsync(start, command, commandId, expectedVersion: 0)));

        Assert.Equal(1, replies.Count(r => r.Code == 200));
        var loser = replies.Single(r => r.Code != 200);
        Assert.Equal(409, loser.Code);
        Assert.Equal("ALREADY_APPLIED", loser.ProblemCode); // the id wins over the version: a repeat, not a conflict
        Assert.Equal(1, VersionOf(loser.Json["game"]!));
        Assert.Equal(1L, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", IdOf(start))));
    }

    // ---- the store fails -------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A3_AStoreFailureInTheMiddleOfAnAction_Is500_WithNoInternals_AndTheGameIsAsItWas()
    {
        var interceptor = new FaultingInterceptor();
        ConfigureHost(services => services.ConfigureDbContext<TegDbContext>(options => options.AddInterceptors(interceptor)));
        var start = await CreateAsync(31, H, B);
        var first = await SubmitOkAsync(start, await PlaceFirstPoolAsync(start)); // one real action first: the history is not empty
        var current = first["game"]!;
        var command = await PlaceFirstPoolAsync(current);
        var commandId = Guid.NewGuid();
        var before = await SnapshotAsync(IdOf(start));
        var eventsBefore = (await GetAsync(GameUrl(start, "/events"))).Body;

        interceptor.Armed = true;
        var reply = await SubmitAsync(current, command, commandId);
        interceptor.Armed = false;

        Assert.Equal(1, interceptor.Failures); // the failure really happened inside the save
        Assert.Equal(500, reply.Code);
        Assert.Equal("application/problem+json", reply.ContentType);
        Assert.Equal(500, reply.Json["status"]!.GetValue<int>());
        Assert.Equal("INTERNAL_ERROR", reply.ProblemCode);
        // The version, the countries, the command id and the events: ALL as before (A3).
        Assert.Equal(before, await SnapshotAsync(IdOf(start)));
        Assert.Equal(1, VersionOf(await ViewAsync(start)));
        Assert.Equal(current.ToJsonString(), (await ViewAsync(start)).ToJsonString());
        Assert.Equal(eventsBefore, (await GetAsync(GameUrl(start, "/events"))).Body);

        // Nothing was used up: the very same request now goes through.
        var retried = await SubmitAsync(current, command, commandId);
        Assert.Equal(200, retried.Code);
        Assert.Equal(2, VersionOf(retried.Json["game"]!));
    }

    [Fact]
    public async Task A3_The500_RevealsNothingOfTheFailure()
    {
        var interceptor = new FaultingInterceptor();
        ConfigureHost(services => services.ConfigureDbContext<TegDbContext>(options => options.AddInterceptors(interceptor)));
        var start = await CreateAsync(31, H, B);
        var command = await PlaceFirstPoolAsync(start);

        interceptor.Armed = true;
        var reply = await SubmitAsync(start, command);

        Assert.Equal(500, reply.Code);
        var problem = reply.Json;
        Assert.Equal(
            ["code", "detail", "kind", "status", "title", "type"],
            problem.AsObject().Select(p => p.Key).Where(k => k is not ("instance" or "traceId")).Order(StringComparer.Ordinal));
        foreach (var leak in new[]
        {
            FaultingInterceptor.Message, "InvalidOperationException", "Exception", "StackTrace", "   at ", ".cs", "Teg.", "Npgsql", "EntityFramework",
            "SaveChanges", "Microsoft.", "System.", "INSERT", "UPDATE", ConnectionString,
        })
        {
            Assert.DoesNotContain(leak, reply.Body, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public async Task A3_AStoreFailureWhileReading_Is500_Too()
    {
        var id = await SeedAsync(Deal(31, H, B)); // straight into the database: the host is not built yet
        ConfigureHost(services => services.ConfigureDbContext<TegDbContext>(options => options.UseNpgsql("Host=127.0.0.1;Port=1;Database=none;Username=x;Password=x;Timeout=1")));

        var reply = await GetAsync($"/api/games/{id}");

        Assert.Equal(500, reply.Code);
        Assert.Equal("INTERNAL_ERROR", reply.ProblemCode);
        Assert.DoesNotContain("127.0.0.1", reply.Body);
        Assert.DoesNotContain("Npgsql", reply.Body);
    }
}
