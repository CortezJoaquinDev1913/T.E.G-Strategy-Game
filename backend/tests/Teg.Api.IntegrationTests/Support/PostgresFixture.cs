using Microsoft.EntityFrameworkCore;
using Npgsql;
using Teg.Infrastructure.Persistence;
using Testcontainers.PostgreSql;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>
/// The PostgreSQL of the database tests (an xUnit collection fixture). There is ONE container for the whole test run, however many
/// collections use it: the first fixture to start it makes it and the schema (by running the real migrations, in a template
/// database); every test then takes its own database as a copy of the template (a few milliseconds), so tests are independent without
/// cleanup. Several collections can run at the same time against the same container, each test in its own database, which keeps the
/// run short. The container is removed when the run ends (Testcontainers' Ryuk, and a best-effort stop at process exit).
/// </summary>
public sealed class PostgresFixture : IAsyncLifetime
{
    private static readonly Lazy<Task<SharedPostgres>> Shared = new(SharedPostgres.StartAsync);

    private SharedPostgres _postgres = null!;

    public async Task InitializeAsync() => _postgres = await Shared.Value;

    public Task DisposeAsync() => Task.CompletedTask; // the container belongs to the whole run, not to this collection

    /// <summary>The connection string of a NEW database with the schema in it, unique to the caller.</summary>
    public Task<string> CreateDatabaseAsync() => _postgres.CreateDatabaseAsync(fromTemplate: true);

    /// <summary>The connection string of a new EMPTY database (no schema): for the tests that migrate it themselves.</summary>
    public Task<string> CreateEmptyDatabaseAsync() => _postgres.CreateDatabaseAsync(fromTemplate: false);

    private sealed class SharedPostgres(PostgreSqlContainer container)
    {
        private const string TemplateName = "teg_template";

        public static async Task<SharedPostgres> StartAsync()
        {
            // Durability is worthless for a database that dies with the run, and an fsync per commit is what makes tests on Docker slow.
            var container = new PostgreSqlBuilder("postgres:17-alpine")
                .WithCommand("-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off", "-c", "max_connections=300")
                .Build();
            await container.StartAsync();
            AppDomain.CurrentDomain.ProcessExit += (_, _) => container.DisposeAsync().AsTask().GetAwaiter().GetResult();

            var shared = new SharedPostgres(container);
            await shared.ExecuteAsync($"CREATE DATABASE {TemplateName}");
            await using (var db = new TegDbContext(new DbContextOptionsBuilder<TegDbContext>().UseNpgsql(shared.ConnectionStringOf(TemplateName)).Options))
            {
                await db.Database.MigrateAsync(); // the schema the tests see is the one the migrations make, not the model's
            }

            // A database can only be copied while nobody is connected to it.
            NpgsqlConnection.ClearAllPools();

            return shared;
        }

        public async Task<string> CreateDatabaseAsync(bool fromTemplate)
        {
            var name = $"teg_{Guid.NewGuid():N}";
            await ExecuteAsync(fromTemplate ? $"CREATE DATABASE \"{name}\" TEMPLATE {TemplateName}" : $"CREATE DATABASE \"{name}\"");

            return ConnectionStringOf(name);
        }

        // The tests make many databases: connections idle for two seconds are closed, so the server never runs out of them.
        private string ConnectionStringOf(string database) =>
            new NpgsqlConnectionStringBuilder(container.GetConnectionString())
            {
                Database = database,
                ConnectionIdleLifetime = 2,
                ConnectionPruningInterval = 1,
            }.ConnectionString;

        private async Task ExecuteAsync(string sql)
        {
            await using var connection = new NpgsqlConnection(container.GetConnectionString());
            await connection.OpenAsync();
            await using var command = new NpgsqlCommand(sql, connection);
            await command.ExecuteNonQueryAsync();
        }
    }
}

/// <summary>The general database tests: one collection, so its tests run one after the other.</summary>
[CollectionDefinition(Name)]
public sealed class PostgresCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres";
}

/// <summary>The whole-game playouts (the longest test), apart from the rest so that they run at the same time as the others.</summary>
[CollectionDefinition(Name)]
public sealed class PostgresPlayoutsCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres-playouts";
}

/// <summary>The use cases over the real repository, apart from the rest so that they run at the same time as the others.</summary>
[CollectionDefinition(Name)]
public sealed class PostgresUseCasesCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres-use-cases";
}
