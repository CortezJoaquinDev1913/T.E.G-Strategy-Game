using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Teg.Infrastructure.Persistence.Entities;

namespace Teg.Infrastructure.Persistence;

// The table of every entity: names, keys, constraints. Constraint and index names are explicit and lower snake_case, because the
// tests (and the people who read an error from the database) refer to them.

internal sealed class GameConfiguration : IEntityTypeConfiguration<GameEntity>
{
    public void Configure(EntityTypeBuilder<GameEntity> builder)
    {
        builder.ToTable("games", table =>
        {
            table.HasCheckConstraint("ck_games_version_not_negative", "version >= 0");
            table.HasCheckConstraint("ck_games_winner_with_reason", "(winner_seat IS NULL) = (win_reason IS NULL)");
            table.HasCheckConstraint("ck_games_closed_by_with_winner", "(winner_seat IS NULL) = (closed_by IS NULL)");
        });

        builder.HasKey(game => game.Id).HasName("pk_games");
        builder.Property(game => game.Id).ValueGeneratedNever();
        builder.Property(game => game.Version).IsConcurrencyToken();
        builder.Property(game => game.TurnContext).HasColumnType("jsonb");

        // The resume list: a status, the most recently changed first.
        builder.HasIndex(game => new { game.Status, game.UpdatedAt }).IsDescending(false, true).HasDatabaseName("ix_games_status_updated_at");

        builder.HasMany(game => game.Participants).WithOne().HasForeignKey(row => row.GameId)
            .HasConstraintName("fk_participants_games").OnDelete(DeleteBehavior.Cascade);
        builder.HasMany(game => game.Territories).WithOne().HasForeignKey(row => row.GameId)
            .HasConstraintName("fk_game_territories_games").OnDelete(DeleteBehavior.Cascade);
        builder.HasMany(game => game.Cards).WithOne().HasForeignKey(row => row.GameId)
            .HasConstraintName("fk_game_cards_games").OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class ParticipantConfiguration : IEntityTypeConfiguration<ParticipantEntity>
{
    public void Configure(EntityTypeBuilder<ParticipantEntity> builder)
    {
        builder.ToTable("participants", table =>
        {
            table.HasCheckConstraint(
                "ck_participants_objective_shape",
                "(objective_type IN ('None', 'Common') AND objective_number IS NULL AND objective_target_color IS NULL)"
                + " OR (objective_type = 'Occupation' AND objective_number IS NOT NULL AND objective_target_color IS NULL)"
                + " OR (objective_type = 'Destruction' AND objective_number IS NOT NULL AND objective_target_color IS NOT NULL)");
            table.HasCheckConstraint(
                "ck_participants_stats_not_negative",
                "countries_conquered >= 0 AND eliminations >= 0 AND armies_placed >= 0 AND cards_earned >= 0");
        });

        // A game saved before the counters existed reads them as 0 (and as no latch): the default is the one the migration gives the old rows.
        builder.Property(row => row.CountriesConquered).HasDefaultValue(0);
        builder.Property(row => row.Eliminations).HasDefaultValue(0);
        builder.Property(row => row.ArmiesPlaced).HasDefaultValue(0);
        builder.Property(row => row.CardsEarned).HasDefaultValue(0);

        builder.HasKey(row => new { row.GameId, row.Seat }).HasName("pk_participants");
        builder.HasIndex(row => new { row.GameId, row.Color }).IsUnique().HasDatabaseName("ux_participants_game_color");
    }
}

internal sealed class TerritoryConfiguration : IEntityTypeConfiguration<TerritoryEntity>
{
    public void Configure(EntityTypeBuilder<TerritoryEntity> builder)
    {
        builder.ToTable("game_territories", table => table.HasCheckConstraint("ck_game_territories_armies_positive", "armies >= 1"));

        builder.HasKey(row => new { row.GameId, row.TerritoryId }).HasName("pk_game_territories");
        builder.HasIndex(row => new { row.GameId, row.Position }).IsUnique().HasDatabaseName("ux_game_territories_game_position");
        builder.HasIndex(row => new { row.GameId, row.OwnerSeat }).HasDatabaseName("ix_game_territories_game_owner");

        // A country belongs to a participant of ITS game. NO ACTION: deleting a game removes both in the same statement.
        builder.HasOne<ParticipantEntity>().WithMany()
            .HasForeignKey(row => new { row.GameId, row.OwnerSeat })
            .HasPrincipalKey(participant => new { participant.GameId, participant.Seat })
            .HasConstraintName("fk_game_territories_participants")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

internal sealed class CardConfiguration : IEntityTypeConfiguration<CardEntity>
{
    public void Configure(EntityTypeBuilder<CardEntity> builder)
    {
        builder.ToTable("game_cards", table => table.HasCheckConstraint(
            "ck_game_cards_holder_matches_location", "(location = 'Hand') = (holder_seat IS NOT NULL)"));

        builder.HasKey(row => new { row.GameId, row.TerritoryId }).HasName("pk_game_cards");
    }
}

internal sealed class CommandConfiguration : IEntityTypeConfiguration<CommandEntity>
{
    public void Configure(EntityTypeBuilder<CommandEntity> builder)
    {
        builder.ToTable("game_commands");

        // The key is what makes a command id unique per game: applying it twice is a unique violation, whoever races.
        builder.HasKey(row => new { row.GameId, row.CommandId }).HasName("pk_game_commands");

        builder.HasOne<GameEntity>().WithMany().HasForeignKey(row => row.GameId)
            .HasConstraintName("fk_game_commands_games").OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class EventConfiguration : IEntityTypeConfiguration<EventEntity>
{
    public void Configure(EntityTypeBuilder<EventEntity> builder)
    {
        builder.ToTable("game_events", table => table.HasCheckConstraint("ck_game_events_seq_positive", "seq >= 1"));

        builder.HasKey(row => new { row.GameId, row.Seq }).HasName("pk_game_events");
        builder.Property(row => row.Payload).HasColumnType("jsonb");
        builder.HasIndex(row => new { row.GameId, row.CommandId }).HasDatabaseName("ix_game_events_game_command");

        // An event belongs to the command that produced it (and so, through it, to the game).
        builder.HasOne<CommandEntity>().WithMany()
            .HasForeignKey(row => new { row.GameId, row.CommandId })
            .HasPrincipalKey(command => new { command.GameId, command.CommandId })
            .HasConstraintName("fk_game_events_game_commands")
            .OnDelete(DeleteBehavior.Cascade);
    }
}
