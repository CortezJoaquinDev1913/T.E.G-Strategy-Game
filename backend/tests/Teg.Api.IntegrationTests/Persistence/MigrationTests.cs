using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using Teg.Api.IntegrationTests.Support;
using Teg.Application.UseCases;
using Teg.Application.Views;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.State;
using Teg.Infrastructure.Persistence;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// The model and its migration (A3, D2). The first test needs no database: the snapshot that <c>dotnet ef</c> keeps must describe the
/// model of the code, or the next migration would carry changes nobody asked for.
/// </summary>
public class ModelSnapshotTests
{
    private static TegDbContext Context() =>
        new(new DbContextOptionsBuilder<TegDbContext>().UseNpgsql("Host=localhost;Database=never_opened").Options);

    [Fact]
    public void A3_TheModelHasNoPendingChanges_ComparedToTheMigrationSnapshot()
    {
        using var db = Context();

        Assert.False(
            db.Database.HasPendingModelChanges(),
            "The model changed since the last migration: run `dotnet ef migrations add <Name>` (see the README).");
    }

    [Fact]
    public void D2_TheMigrationsOfTheAssembly_AreTheInitialOne_AndTheOneOfTheMissionsAndTheStats()
    {
        using var db = Context();

        var migrations = db.Database.GetMigrations().ToArray();

        Assert.Equal(2, migrations.Length);
        Assert.EndsWith("_Initial", migrations[0]);
        Assert.EndsWith("_AddMissionsAndStats", migrations[1]);
    }
}

[Collection(PostgresCollection.Name)]
public class MigrationTests(PostgresFixture postgres)
{
    private static readonly string[] Tables =
        ["game_cards", "game_commands", "game_events", "game_territories", "games", "participants"];

    private static readonly string[] Constraints =
    [
        "ck_game_cards_holder_matches_location", "ck_game_events_seq_positive", "ck_game_territories_armies_positive",
        "ck_games_closed_by_with_winner", "ck_games_version_not_negative", "ck_games_winner_with_reason",
        "ck_participants_objective_shape", "ck_participants_stats_not_negative",
        "fk_game_cards_games", "fk_game_commands_games", "fk_game_events_game_commands", "fk_game_territories_games",
        "fk_game_territories_participants", "fk_participants_games",
        "pk_game_cards", "pk_game_commands", "pk_game_events", "pk_game_territories", "pk_games", "pk_participants",
    ];

    private static readonly string[] Indexes =
    [
        "ix_game_events_game_command", "ix_game_territories_game_owner", "ix_games_status_updated_at",
        "ux_game_territories_game_position", "ux_participants_game_color",
    ];

    private static TegDbContext Context(string connectionString) =>
        new(new DbContextOptionsBuilder<TegDbContext>().UseNpgsql(connectionString).Options);

    private static async Task<List<string>> Strings(string connectionString, string sql)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        await using var reader = await command.ExecuteReaderAsync();
        var rows = new List<string>();
        while (await reader.ReadAsync())
        {
            rows.Add(reader.GetString(0));
        }

        rows.Sort(StringComparer.Ordinal);

        return rows;
    }

    [Fact]
    public async Task A3_MigratingACleanDatabase_CreatesTheSchema_ItsConstraintsAndItsIndexes_AndRecordsTheMigration()
    {
        var connectionString = await postgres.CreateEmptyDatabaseAsync();
        await using var db = Context(connectionString);
        Assert.Equal(2, (await db.Database.GetPendingMigrationsAsync()).Count());

        await db.Database.MigrateAsync();

        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
        Assert.Equal(db.Database.GetMigrations(), await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal(
            Tables,
            await Strings(connectionString, "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> '__EFMigrationsHistory'"));
        Assert.Equal(
            Constraints,
            await Strings(connectionString, "SELECT conname FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conrelid::regclass::text <> '\"__EFMigrationsHistory\"'"));
        Assert.Equal(
            Indexes,
            await Strings(connectionString, "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname !~ '^(pk_|PK_)'"));
    }

    [Fact]
    public async Task A3_MigratingTwice_ChangesNothing()
    {
        var connectionString = await postgres.CreateEmptyDatabaseAsync();
        await using var db = Context(connectionString);

        await db.Database.MigrateAsync();
        await db.Database.MigrateAsync();

        Assert.Equal(2, (await db.Database.GetAppliedMigrationsAsync()).Count());
    }

    // ---- the migration of the missions and the stats (PS1, PS2) --------------------------------------------------------------------

    private static readonly string[] Inspections =
    [
        "SELECT table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || COALESCE(column_default, '') FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> '__EFMigrationsHistory'",
        "SELECT conrelid::regclass::text || '.' || conname || ':' || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace",
    ];

    /// <summary>Every column (type, nullability, default) and every constraint of the schema, as text: two schemas are equal when these are.</summary>
    private static async Task<List<string>> SchemaOf(string connectionString)
    {
        var lines = new List<string>();
        foreach (var inspection in Inspections)
        {
            lines.AddRange(await Strings(connectionString, inspection));
        }

        return lines;
    }

    private static async Task<int> Execute(string connectionString, string sql)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);

        return await command.ExecuteNonQueryAsync();
    }

    private static async Task<List<string>> Rows(string connectionString, string sql)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        await using var reader = await command.ExecuteReaderAsync();
        var rows = new List<string>();
        while (await reader.ReadAsync())
        {
            rows.Add(string.Join("|", Enumerable.Range(0, reader.FieldCount).Select(i => reader.IsDBNull(i) ? "null" : reader.GetValue(i).ToString())));
        }

        return rows;
    }

    private const string FirstGame = "aaaaaaaa-0000-0000-0000-000000000001";
    private const string SecondGame = "aaaaaaaa-0000-0000-0000-000000000002";

    /// <summary>Two games as the INITIAL schema stored them: one finished (seat 1 won by the common objective) and one being played, a 3-participant game without missions.</summary>
    private static async Task InsertLegacyGames(string connectionString)
    {
        await Execute(connectionString, $$"""
            INSERT INTO games (id, version, status, phase, rng_seed, rng_draws, placement_round, round, first_seat, active_seat, ranking, winner_seat, win_reason, turn_context, created_at, updated_at) VALUES
              ('{{FirstGame}}', 40, 'Finished', 'Finished', 1, 100, 2, 9, 0, 1, ARRAY[0,1,2], 1, 'CommonObjective', '{}', now(), now()),
              ('{{SecondGame}}', 12, 'Active', 'Attack', 2, 50, 2, 3, 0, 0, ARRAY[0,1,2], NULL, NULL, '{}', now(), now());
            INSERT INTO participants (game_id, seat, name, kind, color, eliminated, trades_done, objective_type, objective_number, objective_target_color) VALUES
              ('{{FirstGame}}', 0, 'Ana', 'Human', 'Azul', false, 0, 'None', NULL, NULL),
              ('{{FirstGame}}', 1, 'Beto', 'Bot', 'Rojo', false, 2, 'None', NULL, NULL),
              ('{{FirstGame}}', 2, 'Cata', 'Human', 'Negro', true, 1, 'None', NULL, NULL),
              ('{{SecondGame}}', 0, 'Dani', 'Human', 'Azul', false, 0, 'None', NULL, NULL),
              ('{{SecondGame}}', 1, 'Eli', 'Human', 'Rojo', false, 0, 'None', NULL, NULL),
              ('{{SecondGame}}', 2, 'Fer', 'Bot', 'Negro', false, 0, 'None', NULL, NULL);
            """);
    }

    [Fact]
    public async Task PS2_AGameSavedByTheInitialSchema_IsMigrated_WithZeroCountersNoLatchAndTheWinnerAsTheCloser()
    {
        var connectionString = await postgres.CreateEmptyDatabaseAsync();
        await using var db = Context(connectionString);
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(db.Database.GetMigrations().First());
        await InsertLegacyGames(connectionString);

        await migrator.MigrateAsync();

        // Nobody had a mission or a counter: the columns' own defaults. The history is not replayed.
        Assert.Equal(
            new[] { "0|0|0|0|null", "0|0|0|0|null", "0|0|0|0|null", "0|0|0|0|null", "0|0|0|0|null", "0|0|0|0|null" },
            await Rows(connectionString, "SELECT countries_conquered, eliminations, armies_placed, cards_earned, mission_fulfilled_round FROM participants ORDER BY game_id, seat"));
        // The only data step: whoever won closed the finished game (the closer of the games that finished before the score existed). An active game has no closer.
        Assert.Equal(
            new[] { $"{FirstGame}|1|1", $"{SecondGame}|null|null" },
            await Rows(connectionString, "SELECT id, winner_seat, closed_by FROM games ORDER BY id"));
    }

    [Fact]
    public async Task PS2_TheNewColumns_AreThere_WithTheirDefaults_AndTheLatchAndTheCloserCanBeNull()
    {
        var connectionString = await postgres.CreateEmptyDatabaseAsync();
        await using var db = Context(connectionString);
        await db.Database.MigrateAsync();

        Assert.Equal(
            new[]
            {
                "participants.armies_placed:integer:NO:0", "participants.cards_earned:integer:NO:0",
                "participants.countries_conquered:integer:NO:0", "participants.eliminations:integer:NO:0",
                "participants.mission_fulfilled_round:integer:YES:",
            },
            await Strings(connectionString, "SELECT table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || COALESCE(column_default, '') FROM information_schema.columns WHERE table_name = 'participants' AND column_name IN ('countries_conquered', 'eliminations', 'armies_placed', 'cards_earned', 'mission_fulfilled_round')"));
        Assert.Equal(
            new[] { "games.closed_by:integer:YES:" },
            await Strings(connectionString, "SELECT table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || COALESCE(column_default, '') FROM information_schema.columns WHERE table_name = 'games' AND column_name = 'closed_by'"));
    }

    [Fact]
    public async Task PS3_TheDownMigration_LeavesTheSchemaAsTheInitialOneMadeIt()
    {
        var initialOnly = await postgres.CreateEmptyDatabaseAsync();
        await using (var first = Context(initialOnly))
        {
            await first.GetService<IMigrator>().MigrateAsync(first.Database.GetMigrations().First());
        }

        var roundTrip = await postgres.CreateEmptyDatabaseAsync();
        await using var db = Context(roundTrip);
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync();
        Assert.NotEqual(await SchemaOf(initialOnly), await SchemaOf(roundTrip)); // the new schema really is different

        await migrator.MigrateAsync(db.Database.GetMigrations().First());

        Assert.Equal(await SchemaOf(initialOnly), await SchemaOf(roundTrip));
        Assert.Single(await db.Database.GetAppliedMigrationsAsync());
    }

    [Fact]
    public async Task PS3_TheDownMigration_KeepsTheGamesThatWereThere_AndMigratingAgainRestoresTheCloser()
    {
        var connectionString = await postgres.CreateEmptyDatabaseAsync();
        await using var db = Context(connectionString);
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(db.Database.GetMigrations().First());
        await InsertLegacyGames(connectionString);
        await migrator.MigrateAsync();

        await migrator.MigrateAsync(db.Database.GetMigrations().First());
        Assert.Equal(new[] { FirstGame, SecondGame }, await Rows(connectionString, "SELECT id FROM games ORDER BY id"));
        Assert.Equal(6L, long.Parse((await Rows(connectionString, "SELECT count(*) FROM participants"))[0]));

        await migrator.MigrateAsync();
        Assert.Equal(new[] { "1", "null" }, await Rows(connectionString, "SELECT closed_by FROM games ORDER BY id"));
    }

    private static readonly string[] CopiedTables = ["games", "participants", "game_territories", "game_cards"];

    /// <summary>Copies the rows of a game from <paramref name="from"/> into <paramref name="to"/>: the columns that the target does not have are left out.</summary>
    private static async Task CopyGameAsync(string from, string to, Guid id)
    {
        foreach (var table in CopiedTables)
        {
            var key = table == "games" ? "id" : "game_id";
            string rows;
            await using (var source = new NpgsqlConnection(from))
            {
                await source.OpenAsync();
                await using var read = new NpgsqlCommand($"SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb)::text FROM {table} t WHERE t.{key} = @id", source);
                read.Parameters.AddWithValue("id", id);
                rows = (string)(await read.ExecuteScalarAsync())!;
            }

            await using var target = new NpgsqlConnection(to);
            await target.OpenAsync();
            await using var write = new NpgsqlCommand($"INSERT INTO {table} SELECT r.* FROM jsonb_populate_recordset(null::{table}, CAST(@rows AS jsonb)) r", target);
            write.Parameters.AddWithValue("rows", rows);
            await write.ExecuteNonQueryAsync();
        }
    }

    [Fact]
    public async Task PSa_ALegacyTableWithoutMissions_IsMigrated_LoadsWithZeroedStats_AndPlaysToItsEnd_WithZeroedStandings()
    {
        // A 3-participant game as the old code dealt it (nobody has a mission), one strike from the end of the board for its first player.
        var table = Scenarios.MissionTable(participants: 3, heroCountries: 48);
        var hero = table.ActiveSeat;
        var legacy = table with { Participants = table.Participants.Select(p => p with { Objective = Objective.None }).ToValueArray() };
        var donor = await postgres.CreateDatabaseAsync();
        Guid id;
        await using (var donorDb = Context(donor))
        {
            id = await new EfGameRepository(donorDb, TimeProvider.System).AddAsync(legacy);
        }

        // The database as the initial schema left it, with that game in it; then it is migrated.
        var connectionString = await postgres.CreateEmptyDatabaseAsync();
        await using var db = Context(connectionString);
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(db.Database.GetMigrations().First());
        Assert.Equal(0L, long.Parse((await Rows(connectionString, "SELECT count(*) FROM information_schema.columns WHERE table_name = 'participants' AND column_name = 'eliminations'"))[0]));
        await CopyGameAsync(donor, connectionString, id);
        await migrator.MigrateAsync();

        // It loads as it was (the old schema had no counters: they start at zero, whatever the current engine counted when it dealt the table).
        await using var loadDb = Context(connectionString);
        var repository = new EfGameRepository(loadDb, TimeProvider.System);
        var loaded = (await repository.FindAsync(id))!;
        Assert.NotEqual(legacy, loaded); // the counters of the dealt table are not in the old rows...
        Assert.Equal(legacy with { Participants = legacy.Participants.Select(p => p with { Stats = ParticipantStats.Zero }).ToValueArray() }, loaded); // ... and nothing else changed
        Assert.All(loaded.Participants, p =>
        {
            Assert.Equal(Objective.None, p.Objective);
            Assert.Null(p.MissionFulfilledRound);
            Assert.Equal(ParticipantStats.Zero, p.Stats);
        });
        Assert.Null(loaded.ClosedBy);

        // It plays on to its end, with the rules of today: the last survivor wins (the common objective of a table of three is the whole board).
        var submit = new SubmitAction(repository, Map);
        var state = loaded;
        var second = state.Territories.Single(t => t.Id == Scenarios.MissionPrey).Owner;
        var third = state.Participants.Select(p => p.Seat).Single(seat => seat != hero && seat != second);
        var last = state.Territories.Single(t => t.Owner == third);
        var neighbour = Map.Neighbors(last.Id).First(n => state.FindTerritory(n)!.Owner == hero && state.FindTerritory(n)!.Armies >= 2);
        for (var steps = 0; state.Phase != GamePhase.Finished; steps++)
        {
            Assert.True(steps < 80, "The legacy game did not finish.");
            GameCommand command = state.Turn.PendingConquest is not null ? new MoveAfterConquest(hero, 1)
                : state.Territories.Single(t => t.Id == Scenarios.MissionPrey).Owner == second ? new Attack(hero, Scenarios.MissionOrigin, Scenarios.MissionPrey)
                : new Attack(hero, neighbour, last.Id);
            var played = await submit.ExecuteAsync(new SubmitActionRequest(id, state.Version, Guid.NewGuid(), command));
            Assert.True(played.IsSuccess, played.IsSuccess ? null : played.Error.Message);
            state = (await repository.FindAsync(id))!;
        }

        Assert.Equal((hero, WinReason.Elimination, hero), (state.Winner, state.WinReason, state.ClosedBy));
        var view = (await new GetGame(repository).ExecuteAsync(id)).Value;
        Assert.Equal(hero, view.ClosedBy);
        Assert.False(view.Standings!.ByScore);
        Assert.All(view.Standings.Rows, row =>
        {
            Assert.Equal(ObjectiveKind.None, row.Mission.Kind); // the table had no missions to reveal
            Assert.Null(row.MissionFulfilledRound);
        });
        var rows = view.Standings.Rows.ToDictionary(row => row.Seat);
        Assert.Equal(2, rows[hero].Stats.Eliminations); // what happened since the migration is counted, what happened before is not
        Assert.Equal(new StatsView(0, 0, 0, 0), rows[second].Stats);
        Assert.Equal(new StatsView(0, 0, 0, 0), rows[third].Stats);
        Assert.Equal(StandingStatus.Winner, rows[hero].Status);
    }

    [Fact]
    public async Task A5_ADatabaseBuiltByTheMigration_HoldsAGameAndGivesItBackEqual()
    {
        var connectionString = await postgres.CreateEmptyDatabaseAsync();
        await using var db = Context(connectionString);
        await db.Database.MigrateAsync();
        var repository = new EfGameRepository(db, TimeProvider.System);
        var state = DealHumans(4, 4);

        var id = await repository.AddAsync(state);

        await using var other = Context(connectionString);
        Assert.Equal(state, await new EfGameRepository(other, TimeProvider.System).FindAsync(id));
    }
}
