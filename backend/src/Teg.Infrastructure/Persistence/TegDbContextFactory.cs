using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Teg.Infrastructure.Persistence;

/// <summary>
/// What <c>dotnet ef</c> uses to get a context at design time (<c>migrations add</c>), so the tool never has to start the API.
/// Creating a migration does not connect to anything; the connection string is only read from the environment
/// (<c>ConnectionStrings__Teg</c>) for the commands that do (<c>database update</c>), and the fallback holds no credentials.
/// </summary>
public sealed class TegDbContextFactory : IDesignTimeDbContextFactory<TegDbContext>
{
    private const string NoCredentials = "Host=localhost;Database=teg";

    public TegDbContext CreateDbContext(string[] args)
    {
        var connectionString = Environment.GetEnvironmentVariable("ConnectionStrings__Teg");

        return new TegDbContext(
            new DbContextOptionsBuilder<TegDbContext>()
                .UseNpgsql(string.IsNullOrWhiteSpace(connectionString) ? NoCredentials : connectionString)
                .Options);
    }
}
