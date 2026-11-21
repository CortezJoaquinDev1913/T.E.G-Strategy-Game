using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Teg.Application.Views;
using Teg.Domain.State;
using Teg.Infrastructure.Persistence.Entities;

namespace Teg.Infrastructure.Persistence;

/// <summary>
/// The relational schema of a saved game (design §2). Tables and columns are snake_case, ids are <c>uuid</c>, only the current turn is a
/// <c>jsonb</c> document, and the constraints that keep a game consistent live in the database too (see <c>EntityConfigurations</c>), not
/// only in the code that writes it.
/// </summary>
public sealed class TegDbContext(DbContextOptions<TegDbContext> options) : DbContext(options)
{
    public DbSet<GameEntity> Games => Set<GameEntity>();

    public DbSet<ParticipantEntity> Participants => Set<ParticipantEntity>();

    public DbSet<TerritoryEntity> Territories => Set<TerritoryEntity>();

    public DbSet<CardEntity> Cards => Set<CardEntity>();

    public DbSet<CommandEntity> Commands => Set<CommandEntity>();

    public DbSet<EventEntity> Events => Set<EventEntity>();

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        // Enums are stored as their NAMES: readable in the database, and not tied to the numbers of the enum.
        configurationBuilder.Properties<GamePhase>().HaveConversion<string>();
        configurationBuilder.Properties<GameStatus>().HaveConversion<string>();
        configurationBuilder.Properties<WinReason>().HaveConversion<string>();
        configurationBuilder.Properties<ParticipantKind>().HaveConversion<string>();
        configurationBuilder.Properties<PlayerColor>().HaveConversion<string>();
        configurationBuilder.Properties<ObjectiveType>().HaveConversion<string>();
        configurationBuilder.Properties<CardLocation>().HaveConversion<string>();
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(TegDbContext).Assembly);

        foreach (var property in modelBuilder.Model.GetEntityTypes().SelectMany(entity => entity.GetProperties()))
        {
            property.SetColumnName(SnakeCase(property.Name));
        }
    }

    private static string SnakeCase(string name) => Regex.Replace(name, "(?<=[a-z0-9])(?=[A-Z])", "_").ToLowerInvariant();
}
