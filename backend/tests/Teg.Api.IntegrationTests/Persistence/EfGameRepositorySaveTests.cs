using Microsoft.EntityFrameworkCore;
using Npgsql;
using Teg.Api.IntegrationTests.Support;
using Teg.Application.Ports;
using Teg.Domain.Collections;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// <c>SaveAsync</c> against a real PostgreSQL (A2, A3): the new state, its events and the command id go in as ONE transaction; the
/// command id is judged first and then the version; whatever is not <c>Saved</c> leaves the database exactly as it was (a snapshot of
/// every row of the game, before and after); a failure in the middle undoes everything; and writers that race resolve to one winner.
/// </summary>
[Collection(PostgresCollection.Name)]
public class EfGameRepositorySaveTests(PostgresFixture postgres) : DatabaseTest(postgres)
{
    private async Task<(Guid Id, GameState Start)> NewGame(long seed = 1, int participants = 3)
    {
        var start = DealHumans(seed, participants);

        return (await NewRepository().AddAsync(start), start);
    }

    // ---- what a save stores ------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A3_ASave_StoresTheNewState_TheEvents_AndTheCommand_AndBumpsTheVersion()
    {
        var (id, start) = await NewGame();
        var change = ChangeFor(start, WholePool(start));
        Clock.Advance(TimeSpan.FromMinutes(7));

        var outcome = await NewRepository().SaveAsync(id, change);

        Assert.Equal(SaveOutcome.Saved, outcome);
        var fresh = NewRepository();
        Assert.Equal(change.NewState, await fresh.FindAsync(id));
        Assert.Equal(1, await ScalarAsync<int>("SELECT version FROM games WHERE id = @id", ("id", id)));
        Assert.True(await fresh.CommandAppliedAsync(id, change.CommandId));

        var stored = await fresh.EventsAsync(id, 0);
        Assert.Equal(change.Events, stored.Select(e => e.Event));
        Assert.Equal(Enumerable.Range(1, change.Events.Count), stored.Select(e => e.Seq));
        Assert.All(stored, e => Assert.Equal((1, change.CommandId, change.ActorSeat), (e.Version, e.CommandId, e.ActorSeat)));

        Assert.Equal(Clock.GetUtcNow(), await ScalarAsync<DateTimeOffset>("SELECT updated_at FROM games WHERE id = @id", ("id", id)));
        Assert.Equal(Clock.GetUtcNow().AddMinutes(-7), await ScalarAsync<DateTimeOffset>("SELECT created_at FROM games WHERE id = @id", ("id", id)));
        Assert.Equal(Clock.GetUtcNow(), await ScalarAsync<DateTimeOffset>("SELECT created_at FROM game_commands WHERE game_id = @id", ("id", id)));
        Assert.Equal(1, await ScalarAsync<int>("SELECT version FROM game_commands WHERE game_id = @id", ("id", id)));
    }

    [Fact]
    public async Task A3_SeveralSaves_KeepNumberingTheEventsOnFromWhereTheHistoryEnded()
    {
        var (id, state) = await NewGame(2);
        var expected = 0;

        for (var step = 0; step < 6; step++)
        {
            var change = ChangeFor(state, WholePool(state));
            Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(id, change));
            expected += change.Events.Count;
            state = change.NewState;

            var stored = await NewRepository().EventsAsync(id, 0);
            Assert.Equal(Enumerable.Range(1, expected), stored.Select(e => e.Seq));
            Assert.Equal(step + 1, stored[^1].Version);
        }

        Assert.Equal(state, await NewRepository().FindAsync(id));
    }

    [Fact]
    public async Task A3_ASave_RewritesOnlyTheRowsThatChanged()
    {
        var (id, start) = await NewGame(3);
        async Task<Dictionary<string, string>> Versions(string table, string key) =>
            await ReadVersions($"SELECT {key}::text, xmin::text FROM {table} WHERE game_id = @id", id);

        var territoriesBefore = await Versions("game_territories", "territory_id");
        var participantsBefore = await Versions("participants", "seat");
        var cardsBefore = await Versions("game_cards", "territory_id");
        var change = ChangeFor(start, WholePool(start, 2)); // the whole pool on ONE country

        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(id, change));

        var changedTerritories = (await Versions("game_territories", "territory_id")).Where(pair => pair.Value != territoriesBefore[pair.Key]).ToList();
        Assert.Single(changedTerritories);
        // The only participant row that moves is the actor's: the armies it placed are counted in its Stats (since the missions).
        var changedParticipants = (await Versions("participants", "seat")).Where(pair => pair.Value != participantsBefore[pair.Key]).Select(pair => pair.Key).ToList();
        Assert.Equal([change.ActorSeat.ToString()], changedParticipants);
        Assert.Equal(cardsBefore, await Versions("game_cards", "territory_id"));
    }

    private async Task<Dictionary<string, string>> ReadVersions(string sql, Guid id)
    {
        await using var connection = OpenConnection();
        await using var command = Command(connection, sql, ("id", id));
        await using var reader = await command.ExecuteReaderAsync();
        var rows = new Dictionary<string, string>();
        while (await reader.ReadAsync())
        {
            rows[reader.GetString(0)] = reader.GetString(1);
        }

        return rows;
    }

    // ---- what a save refuses: nothing changes ------------------------------------------------------------------------------

    [Theory]
    [InlineData(5)]
    [InlineData(-1)]
    [InlineData(1)]
    public async Task A2_AStaleOrFutureVersion_IsAVersionConflict_AndNothingChanges(int expectedVersion)
    {
        var (id, start) = await NewGame(4);
        var change = ChangeFor(start, WholePool(start)) with { ExpectedVersion = expectedVersion };
        change = change with { NewState = change.NewState with { Version = expectedVersion + 1 } };
        Clock.Advance(TimeSpan.FromHours(1));
        var before = await SnapshotAsync(id);

        var outcome = await NewRepository().SaveAsync(id, change);

        Assert.Equal(SaveOutcome.VersionConflict, outcome);
        Assert.Equal(before, await SnapshotAsync(id));
        Assert.False(await NewRepository().CommandAppliedAsync(id, change.CommandId));
    }

    [Fact]
    public async Task A2_ASaveMadeAgainstAVersionThatMovedOn_IsAVersionConflict_AndKeepsTheOtherWritersWork()
    {
        var (id, start) = await NewGame(5);
        var theirs = ChangeFor(start, WholePool(start, 0));
        var mine = ChangeFor(start, WholePool(start, 1));
        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(id, theirs));
        var before = await SnapshotAsync(id);

        Assert.Equal(SaveOutcome.VersionConflict, await NewRepository().SaveAsync(id, mine));

        Assert.Equal(before, await SnapshotAsync(id));
        Assert.Equal(theirs.NewState, await NewRepository().FindAsync(id));
    }

    [Theory]
    [InlineData(1)] // the version the game has now
    [InlineData(0)] // the version it was made against: still a repeat, not a stale version (the id is judged first)
    public async Task A2_ACommandIdThatWasApplied_IsAlreadyApplied_AndNothingChanges(int expectedVersion)
    {
        var (id, start) = await NewGame(6);
        var first = ChangeFor(start, WholePool(start));
        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(id, first));
        Clock.Advance(TimeSpan.FromHours(1));
        var before = await SnapshotAsync(id);

        var repeat = expectedVersion == 1
            ? ChangeFor(first.NewState, WholePool(first.NewState), first.CommandId)
            : ChangeFor(start, WholePool(start, 1), first.CommandId);

        Assert.Equal(SaveOutcome.AlreadyApplied, await NewRepository().SaveAsync(id, repeat));

        Assert.Equal(before, await SnapshotAsync(id));
    }

    [Fact]
    public async Task A2_TheSameCommandIdInAnotherGame_IsNotARepeat()
    {
        var (first, start) = await NewGame(7);
        var second = await NewRepository().AddAsync(start);
        var change = ChangeFor(start, WholePool(start));

        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(first, change));
        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(second, change));
    }

    [Fact]
    public async Task A3_SavingInAGameThatDoesNotExist_IsAProgrammingError_NotAConflict()
    {
        var start = DealHumans(1, 2);

        await Assert.ThrowsAsync<KeyNotFoundException>(() => NewRepository().SaveAsync(Guid.NewGuid(), ChangeFor(start, WholePool(start))));
    }

    [Fact]
    public async Task A3_ANewStateThatIsNotTheNextVersion_IsRefused_AndNothingChanges()
    {
        var (id, start) = await NewGame(8);
        var change = ChangeFor(start, WholePool(start));
        var before = await SnapshotAsync(id);

        await Assert.ThrowsAsync<ArgumentException>(() => NewRepository().SaveAsync(id, change with { NewState = start }));
        await Assert.ThrowsAsync<ArgumentException>(() => NewRepository().SaveAsync(id, change with { NewState = change.NewState with { Version = 5 } }));

        Assert.Equal(before, await SnapshotAsync(id));
    }

    // ---- a failure in the middle undoes everything -------------------------------------------------------------------------

    [Fact]
    public async Task A3_AStoreThatBreaksDownAfterTheVersionWasClaimed_LeavesNothingSaved_AndTheRetryGoesThrough()
    {
        var (id, start) = await NewGame(9);
        var change = ChangeFor(start, WholePool(start));
        var hook = new FaultingInterceptor();
        var repository = NewRepository(options => options.AddInterceptors(hook));
        Clock.Advance(TimeSpan.FromHours(1));
        var before = await SnapshotAsync(id);
        hook.Armed = true;

        var failure = await Assert.ThrowsAsync<InvalidOperationException>(() => repository.SaveAsync(id, change));

        Assert.Equal(FaultingInterceptor.Message, failure.Message);
        Assert.Equal(1, hook.Failures);
        Assert.Equal(before, await SnapshotAsync(id)); // the claim of the version, the rows, the events and the command: none survived
        Assert.Equal(start, await NewRepository().FindAsync(id));

        // Nothing was consumed: the same context retries with the same id and version, and it goes through.
        hook.Armed = false;
        Assert.Equal(SaveOutcome.Saved, await repository.SaveAsync(id, change));
        Assert.Equal(change.NewState, await NewRepository().FindAsync(id));
    }

    [Fact]
    public async Task A3_ARowThatTheDatabaseRefuses_UndoesTheWholeSave_AndPropagates()
    {
        var (id, start) = await NewGame(10);
        var change = ChangeFor(start, WholePool(start));
        var emptyCountry = change.NewState with
        {
            Territories = change.NewState.Territories.Select((t, index) => index == 3 ? t with { Armies = 0 } : t).ToValueArray(),
        };
        Clock.Advance(TimeSpan.FromHours(1));
        var before = await SnapshotAsync(id);

        var failure = await Assert.ThrowsAsync<DbUpdateException>(() => NewRepository().SaveAsync(id, change with { NewState = emptyCountry }));

        var violated = Assert.IsType<PostgresException>(failure.InnerException);
        Assert.Equal("ck_game_territories_armies_positive", violated.ConstraintName);
        Assert.Equal(before, await SnapshotAsync(id));

        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(id, change));
    }

    [Fact]
    public async Task A3_AStateThatCannotBeWrittenAsRows_UndoesTheClaimOfTheVersion()
    {
        var (id, start) = await NewGame(11);
        var change = ChangeFor(start, WholePool(start));
        var sameCardTwice = change.NewState with
        {
            Deck = new Deck(change.NewState.Deck.Draw, new[] { change.NewState.Deck.Draw[0] }.ToValueArray()),
        };
        Clock.Advance(TimeSpan.FromHours(1));
        var before = await SnapshotAsync(id);

        await Assert.ThrowsAsync<InvalidOperationException>(() => NewRepository().SaveAsync(id, change with { NewState = sameCardTwice }));

        Assert.Equal(before, await SnapshotAsync(id));
    }

    // ---- writers that race -------------------------------------------------------------------------------------------------

    [Fact]
    public async Task A3_ConcurrentSavesAgainstTheSameVersion_ExactlyOneIsSaved_TheOthersAreVersionConflicts()
    {
        for (var round = 1; round <= 6; round++)
        {
            var (id, start) = await NewGame(round);
            var changes = Enumerable.Range(0, 4).Select(country => ChangeFor(start, WholePool(start, country))).ToArray();
            var repositories = changes.Select(_ => NewRepository()).ToArray();

            var outcomes = await Task.WhenAll(changes.Select((change, index) => Task.Run(() => repositories[index].SaveAsync(id, change))));

            Assert.Equal(1, outcomes.Count(outcome => outcome == SaveOutcome.Saved));
            Assert.Equal(3, outcomes.Count(outcome => outcome == SaveOutcome.VersionConflict));

            var winner = changes[Array.IndexOf(outcomes, SaveOutcome.Saved)];
            Assert.Equal(winner.NewState, await NewRepository().FindAsync(id));
            Assert.Equal(winner.Events, (await NewRepository().EventsAsync(id, 0)).Select(e => e.Event));
            Assert.Equal(1L, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", id)));
        }
    }

    [Fact]
    public async Task A3_TheSameCommandSentTwiceAtOnce_IsSavedOnce_AndTheOtherIsAlreadyApplied()
    {
        for (var round = 1; round <= 6; round++)
        {
            var (id, start) = await NewGame(round);
            var change = ChangeFor(start, WholePool(start));
            var repositories = new[] { NewRepository(), NewRepository(), NewRepository() };

            var outcomes = await Task.WhenAll(repositories.Select(repository => Task.Run(() => repository.SaveAsync(id, change))));

            Assert.Equal(1, outcomes.Count(outcome => outcome == SaveOutcome.Saved));
            Assert.Equal(2, outcomes.Count(outcome => outcome == SaveOutcome.AlreadyApplied)); // the id wins over the version
            Assert.Equal(change.NewState, await NewRepository().FindAsync(id));
            Assert.Equal(change.Events.Count, (await NewRepository().EventsAsync(id, 0)).Count);
        }
    }

    /// <summary>Waits until some statement of the database is blocked by a lock held by another transaction.</summary>
    private async Task WaitUntilAStatementWaitsForALock()
    {
        for (var attempt = 0; attempt < 200; attempt++)
        {
            var waiting = await ScalarAsync<long>(
                "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
            if (waiting > 0)
            {
                return;
            }

            await Task.Delay(25);
        }

        Assert.Fail("No statement waited for the lock that the test holds.");
    }

    private static async Task Run(NpgsqlConnection connection, NpgsqlTransaction transaction, string sql, params (string Name, object Value)[] arguments)
    {
        await using var command = Command(connection, sql, arguments);
        command.Transaction = transaction;
        await command.ExecuteNonQueryAsync();
    }

    [Fact]
    public async Task A3_ARivalThatCommitsWhileTheSaveWaitsForTheVersion_MakesItAVersionConflict_AndStoresNothing()
    {
        var (id, start) = await NewGame(12);
        var change = ChangeFor(start, WholePool(start));
        Clock.Advance(TimeSpan.FromHours(1));
        var before = await SnapshotAsync(id);

        await using var rival = OpenConnection();
        await using var transaction = await rival.BeginTransactionAsync();
        await Run(rival, transaction, "UPDATE games SET version = 1 WHERE id = @id", ("id", id)); // a rival took version 1, not committed yet

        var saving = NewRepository().SaveAsync(id, change);
        await WaitUntilAStatementWaitsForALock();
        Assert.False(saving.IsCompleted);
        await transaction.CommitAsync();

        Assert.Equal(SaveOutcome.VersionConflict, await saving);
        var after = await SnapshotAsync(id);
        Assert.Equal(before with { Game = after.Game }, after); // nothing of the loser in any other table
        Assert.Equal(1, await ScalarAsync<int>("SELECT version FROM games WHERE id = @id", ("id", id)));
        Assert.Equal(before.Game.Replace("\"version\": 0", "\"version\": 1"), after.Game); // the games row is only what the rival wrote
    }

    [Fact]
    public async Task A3_TheSameCommandCommittedByARivalWhileTheSaveWaits_IsAlreadyApplied_NotAVersionConflict()
    {
        var (id, start) = await NewGame(13);
        var change = ChangeFor(start, WholePool(start));
        Clock.Advance(TimeSpan.FromHours(1));

        await using var rival = OpenConnection();
        await using var transaction = await rival.BeginTransactionAsync();
        await Run(rival, transaction, "UPDATE games SET version = 1 WHERE id = @id", ("id", id));
        await Run(
            rival, transaction,
            "INSERT INTO game_commands (game_id, command_id, version, actor_seat, created_at) VALUES (@id, @command, 1, 0, now())",
            ("id", id), ("command", change.CommandId));

        var saving = NewRepository().SaveAsync(id, change);
        await WaitUntilAStatementWaitsForALock();
        await transaction.CommitAsync();

        Assert.Equal(SaveOutcome.AlreadyApplied, await saving);
        Assert.Equal(0L, await ScalarAsync<long>("SELECT count(*) FROM game_events WHERE game_id = @id", ("id", id)));
        Assert.Equal(start.Territories, (await NewRepository().FindAsync(id))!.Territories); // nothing of the loser's state
    }

    [Fact]
    public async Task A3_TheSameCommandInsertedByARivalAfterTheVersionWasClaimed_IsAlreadyApplied_AndRollsBack()
    {
        var (id, start) = await NewGame(14);
        var change = ChangeFor(start, WholePool(start));
        Clock.Advance(TimeSpan.FromHours(1));

        // The rival only inserts the command row (it does not touch the version), so the save claims the version and then has to wait
        // for the same primary key: when the rival commits, the key is taken.
        await using var rival = OpenConnection();
        await using var transaction = await rival.BeginTransactionAsync();
        await Run(
            rival, transaction,
            "INSERT INTO game_commands (game_id, command_id, version, actor_seat, created_at) VALUES (@id, @command, 1, 0, now())",
            ("id", id), ("command", change.CommandId));

        var saving = NewRepository().SaveAsync(id, change);
        await WaitUntilAStatementWaitsForALock();
        await transaction.CommitAsync();

        Assert.Equal(SaveOutcome.AlreadyApplied, await saving);
        Assert.Equal(0, await ScalarAsync<int>("SELECT version FROM games WHERE id = @id", ("id", id))); // the claim was rolled back
        Assert.Equal(0L, await ScalarAsync<long>("SELECT count(*) FROM game_events WHERE game_id = @id", ("id", id)));
        Assert.Equal(start, await NewRepository().FindAsync(id));
    }
}
