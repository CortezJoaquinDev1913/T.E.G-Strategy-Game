using Microsoft.EntityFrameworkCore;
using Npgsql;
using Teg.Api.IntegrationTests.Support;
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
    public void D2_TheMigrationsOfTheAssembly_AreTheInitialOne()
    {
        using var db = Context();

        var migration = Assert.Single(db.Database.GetMigrations());
        Assert.EndsWith("_Initial", migration);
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
        "ck_games_version_not_negative", "ck_games_winner_with_reason", "ck_participants_objective_shape",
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
        Assert.Single(await db.Database.GetPendingMigrationsAsync());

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

        Assert.Single(await db.Database.GetAppliedMigrationsAsync());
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
