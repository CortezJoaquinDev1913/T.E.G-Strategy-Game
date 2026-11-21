using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Teg.Api.IntegrationTests.Support;
using Teg.Infrastructure.Persistence;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// The development environment (D1, D2) through the real host: in Development the API migrates its database when it starts, and ONLY
/// there; the connection string comes from <c>appsettings.Development.json</c> (the docker compose database) and the environment
/// overrides it; Production has no default at all.
/// </summary>
[Collection(PostgresCollection.Name)]
public class DevelopmentMigrationTests(PostgresFixture postgres)
{
    private static WebApplicationFactory<Program> HostIn(string environment, string connectionString) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment(environment);

            // The same as the environment variable ConnectionStrings__Teg would do: a source that comes after the json files.
            builder.ConfigureAppConfiguration((_, configuration) =>
                configuration.AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:Teg"] = connectionString }));
        });

    private static async Task<string?> TableOf(string connectionString, string table)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand("SELECT to_regclass(@table)::text", connection);
        command.Parameters.AddWithValue("table", table);

        return await command.ExecuteScalarAsync() as string;
    }

    [Fact]
    public async Task D2_InDevelopment_TheApiMigratesTheDatabaseWhenItStarts()
    {
        var connectionString = await postgres.CreateEmptyDatabaseAsync();
        Assert.Null(await TableOf(connectionString, "public.games"));

        await using (var factory = HostIn("Development", connectionString))
        {
            using var client = factory.CreateClient(); // starts the host: the migration is done when it returns
        }

        Assert.Equal("games", await TableOf(connectionString, "public.games"));
        Assert.Equal("participants", await TableOf(connectionString, "public.participants"));
        Assert.Equal("game_events", await TableOf(connectionString, "public.game_events"));
    }

    [Fact]
    public async Task D2_InDevelopment_TheMigratedDatabaseWorksThroughTheContainer()
    {
        var connectionString = await postgres.CreateEmptyDatabaseAsync();

        await using var factory = HostIn("Development", connectionString);
        using var client = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TegDbContext>();

        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
        Assert.Equal(0, await db.Games.CountAsync());
    }

    [Theory]
    [InlineData("Production")]
    [InlineData("Staging")]
    public async Task D2_OutsideDevelopment_TheApiNeverMigratesAnything(string environment)
    {
        var connectionString = await postgres.CreateEmptyDatabaseAsync();

        await using (var factory = HostIn(environment, connectionString))
        {
            using var client = factory.CreateClient();
        }

        Assert.Null(await TableOf(connectionString, "public.games"));
        Assert.Null(await TableOf(connectionString, "public.\"__EFMigrationsHistory\""));
    }

    [Fact]
    public async Task D2_InProduction_ThereIsNoConnectionStringUnlessTheEnvironmentGivesOne()
    {
        // An empty value overrides whatever the machine of the test has in its environment: the point is what the files hold.
        await using var factory = HostIn("Production", string.Empty);
        using var client = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();

        var failure = Assert.Throws<InvalidOperationException>(() => scope.ServiceProvider.GetRequiredService<TegDbContext>());

        Assert.Contains("ConnectionStrings:Teg", failure.Message);
    }

    private static string RepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "docker-compose.yml")))
        {
            directory = directory.Parent;
        }

        return directory?.FullName ?? throw new InvalidOperationException("docker-compose.yml not found above the test binaries.");
    }

    [Fact]
    public void D1_TheDevelopmentConnectionString_IsTheOneOfTheComposeDatabase()
    {
        var root = RepositoryRoot();
        var development = new ConfigurationBuilder()
            .AddJsonFile(Path.Combine(root, "backend", "src", "Teg.Api", "appsettings.Development.json"))
            .Build();

        var connection = new NpgsqlConnectionStringBuilder(development.GetConnectionString("Teg"));
        var compose = File.ReadAllText(Path.Combine(root, "docker-compose.yml"));

        Assert.Equal(("localhost", 5432, "teg", "teg", "teg"), (connection.Host, connection.Port, connection.Database, connection.Username, connection.Password));
        Assert.Contains("POSTGRES_USER: teg", compose);
        Assert.Contains("POSTGRES_PASSWORD: teg", compose);
        Assert.Contains("POSTGRES_DB: teg", compose);
        Assert.Contains("\"5432:5432\"", compose);
    }

    [Fact]
    public void D2_TheBaseSettings_CarryNoConnectionString()
    {
        // Either there are no base settings at all, or they hold no connection string: Production has to be told where its database is.
        var baseSettings = Path.Combine(RepositoryRoot(), "backend", "src", "Teg.Api", "appsettings.json");
        var carriesOne = File.Exists(baseSettings)
            && new ConfigurationBuilder().AddJsonFile(baseSettings).Build().GetConnectionString("Teg") is not null;

        Assert.False(carriesOne);
    }
}
