using Npgsql;
using Teg.Api.IntegrationTests.Support;
using Teg.Domain.Collections;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// The schema itself (A3): the tables, the columns and the constraints that keep a game consistent even against a writer that does not
/// go through the repository. Every statement here is plain SQL against the real PostgreSQL.
/// </summary>
[Collection(PostgresCollection.Name)]
public class SchemaTests(PostgresFixture postgres) : DatabaseTest(postgres)
{
    private async Task<Guid> AGameOfThree() => await NewRepository().AddAsync(DealHumans(1, 3));

    [Fact]
    public async Task A3_TheTablesAreTheDocumentedOnes_WithSnakeCaseNames()
    {
        await using var connection = OpenConnection();
        await using var tables = Command(connection, "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> '__EFMigrationsHistory'");
        var names = new List<string>();
        await using (var reader = await tables.ExecuteReaderAsync())
        {
            while (await reader.ReadAsync())
            {
                names.Add(reader.GetString(0));
            }
        }

        Assert.Equal(
            new[] { "game_cards", "game_commands", "game_events", "game_territories", "games", "participants" },
            names.Order(StringComparer.Ordinal));

        await using var columns = Command(connection, "SELECT table_name || '.' || column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> '__EFMigrationsHistory'");
        await using var columnReader = await columns.ExecuteReaderAsync();
        var count = 0;
        while (await columnReader.ReadAsync())
        {
            Assert.Matches("^[a-z0-9_]+\\.[a-z0-9_]+$", columnReader.GetString(0));
            count++;
        }

        Assert.True(count > 40, $"only {count} columns found");
    }

    [Theory]
    [InlineData("games", "id", "uuid")]
    [InlineData("games", "version", "integer")]
    [InlineData("games", "status", "text")]
    [InlineData("games", "rng_seed", "bigint")]
    [InlineData("games", "rng_draws", "bigint")]
    [InlineData("games", "ranking", "ARRAY")]
    [InlineData("games", "turn_context", "jsonb")]
    [InlineData("games", "created_at", "timestamp with time zone")]
    [InlineData("games", "updated_at", "timestamp with time zone")]
    [InlineData("game_events", "payload", "jsonb")]
    [InlineData("game_events", "command_id", "uuid")]
    [InlineData("game_commands", "command_id", "uuid")]
    [InlineData("game_territories", "game_id", "uuid")]
    public async Task A3_ColumnTypes_AreUuidJsonbArraysAndTimestamptz(string table, string column, string type)
    {
        var actual = await ScalarAsync<string>(
            "SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = @t AND column_name = @c",
            ("t", table), ("c", column));

        Assert.Equal(type, actual);
    }

    public static IEnumerable<object[]> Violations() =>
    [
        // armies >= 1 (a country is never empty)
        ["UPDATE game_territories SET armies = 0 WHERE game_id = @id AND position = 0", "23514", "ck_game_territories_armies_positive"],
        // a colour is used once per game
        ["UPDATE participants SET color = (SELECT color FROM participants WHERE game_id = @id AND seat = 0) WHERE game_id = @id AND seat = 1", "23505", "ux_participants_game_color"],
        // a command id is applied once per game
        ["INSERT INTO game_commands (game_id, command_id, version, actor_seat, created_at) VALUES (@id, '11111111-1111-1111-1111-111111111111', 1, 0, now()), (@id, '11111111-1111-1111-1111-111111111111', 2, 0, now())", "23505", "pk_game_commands"],
        // the events of a game are numbered once
        ["INSERT INTO game_commands (game_id, command_id, version, actor_seat, created_at) VALUES (@id, '11111111-1111-1111-1111-111111111111', 1, 0, now()); INSERT INTO game_events (game_id, seq, version, command_id, actor_seat, type, payload, created_at) VALUES (@id, 1, 1, '11111111-1111-1111-1111-111111111111', 0, 'TurnEnded', '{}', now()), (@id, 1, 1, '11111111-1111-1111-1111-111111111111', 0, 'TurnEnded', '{}', now())", "23505", "pk_game_events"],
        // an event belongs to a command of its game
        ["INSERT INTO game_events (game_id, seq, version, command_id, actor_seat, type, payload, created_at) VALUES (@id, 1, 1, '22222222-2222-2222-2222-222222222222', 0, 'TurnEnded', '{}', now())", "23503", "fk_game_events_game_commands"],
        // a country belongs to a participant of its game
        ["UPDATE game_territories SET owner_seat = 9 WHERE game_id = @id AND position = 0", "23503", "fk_game_territories_participants"],
        // a country appears once on the board
        ["UPDATE game_territories SET position = 1 WHERE game_id = @id AND position = 0", "23505", "ux_game_territories_game_position"],
        // a card is held by somebody exactly when it is in a hand
        ["UPDATE game_cards SET location = 'Hand' WHERE game_id = @id AND position = 0", "23514", "ck_game_cards_holder_matches_location"],
        ["UPDATE game_cards SET holder_seat = 0 WHERE game_id = @id AND position = 0", "23514", "ck_game_cards_holder_matches_location"],
        // an objective is one of its four shapes
        ["UPDATE participants SET objective_type = 'Occupation', objective_number = NULL WHERE game_id = @id AND seat = 0", "23514", "ck_participants_objective_shape"],
        ["UPDATE participants SET objective_type = 'Destruction', objective_number = 12, objective_target_color = NULL WHERE game_id = @id AND seat = 0", "23514", "ck_participants_objective_shape"],
        ["UPDATE participants SET objective_type = 'None', objective_number = 3 WHERE game_id = @id AND seat = 0", "23514", "ck_participants_objective_shape"],
        // a game has a winner exactly when it has a reason
        // (closed_by is set too: Postgres checks the constraints in name order, and each case must fail for ITS OWN reason)
        ["UPDATE games SET winner_seat = 1, closed_by = 1 WHERE id = @id", "23514", "ck_games_winner_with_reason"],
        ["UPDATE games SET win_reason = 'Elimination' WHERE id = @id", "23514", "ck_games_winner_with_reason"],
        ["UPDATE games SET version = -1 WHERE id = @id", "23514", "ck_games_version_not_negative"],
        // ... and exactly when it knows who closed it (the closer is not always the winner)
        ["UPDATE games SET winner_seat = 1, win_reason = 'Elimination' WHERE id = @id", "23514", "ck_games_closed_by_with_winner"],
        ["UPDATE games SET closed_by = 1 WHERE id = @id", "23514", "ck_games_closed_by_with_winner"],
        // the counters of a participant never go below zero
        ["UPDATE participants SET countries_conquered = -1 WHERE game_id = @id AND seat = 0", "23514", "ck_participants_stats_not_negative"],
        ["UPDATE participants SET eliminations = -1 WHERE game_id = @id AND seat = 0", "23514", "ck_participants_stats_not_negative"],
        ["UPDATE participants SET armies_placed = -1 WHERE game_id = @id AND seat = 0", "23514", "ck_participants_stats_not_negative"],
        ["UPDATE participants SET cards_earned = -1 WHERE game_id = @id AND seat = 0", "23514", "ck_participants_stats_not_negative"],
    ];

    [Fact]
    public async Task PS1_ACounterAlwaysHasAValue_ButTheLatchOfAMissionMayBeEmpty()
    {
        var id = await AGameOfThree();

        var failure = await Assert.ThrowsAsync<PostgresException>(
            () => ExecuteAsync("UPDATE participants SET armies_placed = NULL WHERE game_id = @id AND seat = 0", ("id", id)));

        Assert.Equal("23502", failure.SqlState);
        Assert.Equal("armies_placed", failure.ColumnName);
        Assert.Equal(1, await ExecuteAsync("UPDATE participants SET mission_fulfilled_round = NULL WHERE game_id = @id AND seat = 0", ("id", id)));
        Assert.Equal(1, await ExecuteAsync("UPDATE participants SET mission_fulfilled_round = 4 WHERE game_id = @id AND seat = 0", ("id", id)));
    }

    [Fact]
    public async Task PS1_AGameOfThree_IsStoredWithItsMissions_ItsLatchesAndItsCounters_InTheirOwnColumns()
    {
        var state = Deal(7, H, H, H);
        var played = state with
        {
            Participants = state.Participants
                .Select(p => p.Seat == 1 ? p with { Stats = new Teg.Domain.State.ParticipantStats(4, 1, 55, 2), MissionFulfilledRound = 3 } : p)
                .ToValueArray(),
        };

        var id = await NewRepository().AddAsync(played);

        Assert.Equal(3L, await ScalarAsync<long>("SELECT count(*) FROM participants WHERE game_id = @id AND objective_type IN ('Occupation', 'Destruction')", ("id", id)));
        Assert.Equal(4, await ScalarAsync<int>("SELECT countries_conquered FROM participants WHERE game_id = @id AND seat = 1", ("id", id)));
        Assert.Equal(1, await ScalarAsync<int>("SELECT eliminations FROM participants WHERE game_id = @id AND seat = 1", ("id", id)));
        Assert.Equal(55, await ScalarAsync<int>("SELECT armies_placed FROM participants WHERE game_id = @id AND seat = 1", ("id", id)));
        Assert.Equal(2, await ScalarAsync<int>("SELECT cards_earned FROM participants WHERE game_id = @id AND seat = 1", ("id", id)));
        Assert.Equal(3, await ScalarAsync<int>("SELECT mission_fulfilled_round FROM participants WHERE game_id = @id AND seat = 1", ("id", id)));
        Assert.Equal(0, await ScalarAsync<long>("SELECT count(*) FROM participants WHERE game_id = @id AND seat <> 1 AND mission_fulfilled_round IS NOT NULL", ("id", id)));
        Assert.Equal(played, await NewRepository().FindAsync(id));
    }

    [Theory]
    [MemberData(nameof(Violations))]
    public async Task A3_TheDatabaseRefuses_WhatBreaksAnInvariant_EvenFromOutsideTheRepository(string sql, string sqlState, string constraint)
    {
        var id = await AGameOfThree();

        var failure = await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(sql, ("id", id)));

        Assert.Equal(sqlState, failure.SqlState);
        Assert.Equal(constraint, failure.ConstraintName);
    }

    [Fact]
    public async Task A3_AValidRowIsAccepted_SoTheViolationsAboveFailForTheirOwnReason()
    {
        var id = await AGameOfThree();

        // The same statements, made valid: they are accepted (the constraints reject the invalid ones, not everything).
        Assert.Equal(1, await ExecuteAsync("UPDATE game_territories SET armies = 7 WHERE game_id = @id AND position = 0", ("id", id)));
        Assert.Equal(1, await ExecuteAsync("UPDATE game_cards SET location = 'Hand', holder_seat = 0 WHERE game_id = @id AND position = 0 AND location = 'Draw'", ("id", id)));
        Assert.Equal(1, await ExecuteAsync("UPDATE participants SET objective_type = 'Occupation', objective_number = 4 WHERE game_id = @id AND seat = 0", ("id", id)));
        Assert.Equal(1, await ExecuteAsync("UPDATE games SET winner_seat = 1, win_reason = 'Elimination', closed_by = 0 WHERE id = @id", ("id", id)));
        Assert.Equal(1, await ExecuteAsync("UPDATE participants SET countries_conquered = 9, eliminations = 0 WHERE game_id = @id AND seat = 0", ("id", id)));
    }

    [Fact]
    public async Task A3_DeletingAGame_RemovesEverythingThatBelongsToIt()
    {
        var id = await AGameOfThree();

        await ExecuteAsync("DELETE FROM games WHERE id = @id", ("id", id));

        foreach (var table in new[] { "participants", "game_territories", "game_cards", "game_commands", "game_events" })
        {
            Assert.Equal(0L, await ScalarAsync<long>($"SELECT count(*) FROM {table} WHERE game_id = @id", ("id", id)));
        }
    }
}
