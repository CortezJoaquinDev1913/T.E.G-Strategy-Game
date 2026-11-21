using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Teg.Application.Ports;
using Teg.Infrastructure.Persistence;

namespace Teg.Infrastructure;

public static class DependencyInjection
{
    /// <summary>The configuration key of the database: <c>ConnectionStrings:Teg</c>, or the environment variable <c>ConnectionStrings__Teg</c>.</summary>
    public const string ConnectionStringName = "Teg";

    /// <summary>
    /// Registers what the Application's ports need from the outside world: the database (<see cref="TegDbContext"/> over PostgreSQL,
    /// scoped, and the <see cref="IGameRepository"/> on top of it), a real source of seeds and the system clock. The connection string is
    /// read when the first context is created, from the final configuration (so a host or a test that adds a source later is heard);
    /// there is NO default: <c>appsettings.Development.json</c> carries the local one, any other environment has to give its own.
    /// A clock the host registered before this call is kept (that is how tests control time).
    /// </summary>
    public static IServiceCollection AddTegInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddDbContext<TegDbContext>(options => options.UseNpgsql(RequireConnectionString(configuration)));
        services.TryAddSingleton(TimeProvider.System);
        services.TryAddSingleton<ISeedSource, RandomSeedSource>();
        services.TryAddScoped<IGameRepository, EfGameRepository>();

        return services;
    }

    private static string RequireConnectionString(IConfiguration configuration) =>
        configuration.GetConnectionString(ConnectionStringName) is { } connectionString && !string.IsNullOrWhiteSpace(connectionString)
            ? connectionString
            : throw new InvalidOperationException(
                $"The database connection string is not configured: set 'ConnectionStrings:{ConnectionStringName}' "
                + $"(in the environment: ConnectionStrings__{ConnectionStringName}). "
                + "In Development it comes from appsettings.Development.json (the docker compose database).");
}
