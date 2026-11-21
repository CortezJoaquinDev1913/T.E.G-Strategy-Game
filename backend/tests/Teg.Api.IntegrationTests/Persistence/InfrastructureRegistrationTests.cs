using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Teg.Api.IntegrationTests.Support;
using Teg.Application.Ports;
using Teg.Infrastructure;
using Teg.Infrastructure.Persistence;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// What <c>AddTegInfrastructure</c> puts in the container (D1, D2): the context over the configured connection string, the repository
/// behind the Application's port, a real source of seeds behind the other port, and the system clock. No database is needed: nothing
/// here opens a connection.
/// </summary>
public class InfrastructureRegistrationTests
{
    private const string ConnectionString = "Host=db.example;Port=5433;Database=teg_test;Username=u;Password=p";

    private static ServiceProvider Build(string? connectionString, Action<IServiceCollection>? before = null)
    {
        var settings = connectionString is null ? [] : new Dictionary<string, string?> { ["ConnectionStrings:Teg"] = connectionString };
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var services = new ServiceCollection();
        before?.Invoke(services);
        services.AddTegInfrastructure(configuration);

        return services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = true });
    }

    [Fact]
    public void D2_TheRepositoryBehindThePort_TheSeedSourceAndTheClock_AreRegistered()
    {
        using var provider = Build(ConnectionString);
        using var scope = provider.CreateScope();

        Assert.IsType<EfGameRepository>(scope.ServiceProvider.GetRequiredService<IGameRepository>());
        Assert.IsType<RandomSeedSource>(provider.GetRequiredService<ISeedSource>());
        Assert.Same(TimeProvider.System, provider.GetRequiredService<TimeProvider>());
    }

    [Fact]
    public void D2_TheContextUsesTheConfiguredConnectionString()
    {
        using var provider = Build(ConnectionString);
        using var scope = provider.CreateScope();

        var db = scope.ServiceProvider.GetRequiredService<TegDbContext>();

        Assert.Contains("Host=db.example", db.Database.GetConnectionString());
        Assert.Contains("Database=teg_test", db.Database.GetConnectionString());
    }

    [Fact]
    public void D2_TheContextAndTheRepositoryLiveAsLongAsTheRequest_NotLonger()
    {
        using var provider = Build(ConnectionString);
        using var first = provider.CreateScope();
        using var second = provider.CreateScope();

        Assert.Same(first.ServiceProvider.GetRequiredService<TegDbContext>(), first.ServiceProvider.GetRequiredService<TegDbContext>());
        Assert.Same(first.ServiceProvider.GetRequiredService<IGameRepository>(), first.ServiceProvider.GetRequiredService<IGameRepository>());
        Assert.NotSame(first.ServiceProvider.GetRequiredService<TegDbContext>(), second.ServiceProvider.GetRequiredService<TegDbContext>());
        Assert.NotSame(first.ServiceProvider.GetRequiredService<IGameRepository>(), second.ServiceProvider.GetRequiredService<IGameRepository>());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void D2_WithoutAConnectionString_ThereIsNoDefault_AndTheErrorSaysWhichSettingIsMissing(string? connectionString)
    {
        using var provider = Build(connectionString);
        using var scope = provider.CreateScope();

        var failure = Assert.Throws<InvalidOperationException>(() => scope.ServiceProvider.GetRequiredService<TegDbContext>());

        Assert.Contains("ConnectionStrings:Teg", failure.Message);
        Assert.Contains("ConnectionStrings__Teg", failure.Message); // and how to give it through the environment
    }

    [Fact]
    public void D2_AClockRegisteredByTheHostIsKept_ThisIsHowTestsControlTime()
    {
        var clock = new ManualTimeProvider();

        using var provider = Build(ConnectionString, services => services.AddSingleton<TimeProvider>(clock));

        Assert.Same(clock, provider.GetRequiredService<TimeProvider>());
    }

    [Fact]
    public void A1_TheSeedSource_GivesSeedsOfTheWhole64BitRange_AndTheyDiffer()
    {
        var source = new RandomSeedSource();

        var seeds = Enumerable.Range(0, 200).Select(_ => source.NextSeed()).ToList();

        Assert.Equal(200, seeds.Distinct().Count());
        Assert.Contains(seeds, seed => seed < 0);
        Assert.Contains(seeds, seed => seed > 0);
        Assert.Contains(seeds, seed => Math.Abs(seed) > int.MaxValue); // not a 32-bit number in disguise
    }
}
