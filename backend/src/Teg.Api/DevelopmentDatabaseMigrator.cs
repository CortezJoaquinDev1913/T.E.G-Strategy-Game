using Microsoft.EntityFrameworkCore;
using Teg.Infrastructure.Persistence;

namespace Teg.Api;

/// <summary>
/// Brings the database up to date when the API starts, in DEVELOPMENT ONLY (D2): the developer's docker compose database follows the
/// migrations by itself. Anywhere else this does nothing, because a schema is not something a service changes the moment it starts:
/// those environments apply the migrations on purpose. It is a hosted service so that the migration is finished before the API
/// accepts its first request (and a failure stops the start instead of failing every request).
/// </summary>
internal sealed class DevelopmentDatabaseMigrator(IServiceProvider services, IHostEnvironment environment) : IHostedService
{
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        if (!environment.IsDevelopment())
        {
            return;
        }

        await using var scope = services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<TegDbContext>().Database.MigrateAsync(cancellationToken);
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
