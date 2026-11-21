using Microsoft.EntityFrameworkCore;
using Npgsql;
using Teg.Infrastructure.Persistence;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>Every row a game has in every table, as text: two snapshots are equal exactly when the database holds the same data.</summary>
public sealed record GameSnapshot(string Game, string Participants, string Territories, string Cards, string Commands, string Events);

/// <summary>
/// The base of the database tests: each test gets its OWN database (a copy of the template the fixture made), a clock it controls, and
/// helpers to open a repository (each over a context of its own: two of them are two processes as far as the database can tell) and to
/// look at the tables with plain SQL, so what a test asserts about the database does not depend on the code under test.
/// </summary>
public abstract class DatabaseTest(PostgresFixture postgres) : IAsyncLifetime
{
    private readonly List<TegDbContext> _contexts = [];

    internal ManualTimeProvider Clock { get; } = new();

    protected string ConnectionString { get; private set; } = string.Empty;

    public async Task InitializeAsync() => ConnectionString = await postgres.CreateDatabaseAsync();

    public async Task DisposeAsync()
    {
        foreach (var context in _contexts)
        {
            await context.DisposeAsync();
        }

        // (Idle connections of this test's database are closed by the pool after two seconds: see PostgresFixture.)
    }

    protected TegDbContext NewContext(Action<DbContextOptionsBuilder<TegDbContext>>? configure = null)
    {
        var builder = new DbContextOptionsBuilder<TegDbContext>().UseNpgsql(ConnectionString);
        configure?.Invoke(builder);
        var context = new TegDbContext(builder.Options);
        lock (_contexts)
        {
            _contexts.Add(context);
        }

        return context;
    }

    internal EfGameRepository NewRepository(Action<DbContextOptionsBuilder<TegDbContext>>? configure = null) =>
        new(NewContext(configure), Clock);

    // ---- plain SQL, independent of the code under test ----------------------------------------------------------------------

    protected async Task<T> ScalarAsync<T>(string sql, params (string Name, object Value)[] arguments)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = Command(connection, sql, arguments);
        var value = await command.ExecuteScalarAsync();

        return value switch
        {
            null or DBNull => default!,
            DateTime utc when typeof(T) == typeof(DateTimeOffset) => (T)(object)new DateTimeOffset(utc, TimeSpan.Zero), // timestamptz comes as UTC
            _ => (T)value,
        };
    }

    protected async Task<int> ExecuteAsync(string sql, params (string Name, object Value)[] arguments)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = Command(connection, sql, arguments);

        return await command.ExecuteNonQueryAsync();
    }

    protected NpgsqlConnection OpenConnection()
    {
        var connection = new NpgsqlConnection(ConnectionString);
        connection.Open();

        return connection;
    }

    protected static NpgsqlCommand Command(NpgsqlConnection connection, string sql, params (string Name, object Value)[] arguments)
    {
        var command = new NpgsqlCommand(sql, connection);
        foreach (var (name, value) in arguments)
        {
            command.Parameters.AddWithValue(name, value);
        }

        return command;
    }

    protected async Task<GameSnapshot> SnapshotAsync(Guid gameId)
    {
        async Task<string> Dump(string table, string key) => await ScalarAsync<string>(
            $"SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text, '[]') FROM {table} t WHERE t.{key} = @id",
            ("id", gameId));

        return new GameSnapshot(
            await Dump("games", "id"),
            await Dump("participants", "game_id"),
            await Dump("game_territories", "game_id"),
            await Dump("game_cards", "game_id"),
            await Dump("game_commands", "game_id"),
            await Dump("game_events", "game_id"));
    }
}
