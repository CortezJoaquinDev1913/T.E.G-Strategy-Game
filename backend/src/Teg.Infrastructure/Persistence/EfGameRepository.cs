using System.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Teg.Application.Ports;
using Teg.Application.Views;
using Teg.Domain.State;
using Teg.Infrastructure.Persistence.Entities;
using Teg.Infrastructure.Persistence.Mapping;

namespace Teg.Infrastructure.Persistence;

/// <summary>
/// <see cref="IGameRepository"/> over EF Core and PostgreSQL. A saved game is spread over relational tables (see
/// <see cref="TegDbContext"/>); the repository keeps no state of its own besides the context it is given, so it is cheap to create:
/// one per request (scoped), or one per test for a "restart".
/// <para>
/// <see cref="SaveAsync"/> is the heart of A2/A3: ONE transaction in which the command id is judged first, then the version is CLAIMED
/// with <c>UPDATE games SET version = @new WHERE id = @id AND version = @expected</c> (no row: somebody else got there first), and only
/// then are the rows written. Claiming first takes the row lock of the game, so writers of the same game queue up behind it instead
/// of working in parallel and deadlocking; the loser finds the version moved when its turn comes and gets a conflict, never a corrupted
/// game. Whatever goes wrong rolls everything back, the claim included.
/// </para>
/// </summary>
public sealed class EfGameRepository(TegDbContext db, TimeProvider time) : IGameRepository
{
    public async Task<Guid> AddAsync(GameState initial, CancellationToken ct = default)
    {
        var now = time.GetUtcNow();
        var entity = GameMapper.NewEntity(Guid.CreateVersion7(now), initial, now);

        db.ChangeTracker.Clear();
        try
        {
            db.Games.Add(entity);
            await db.SaveChangesAsync(ct);
        }
        finally
        {
            db.ChangeTracker.Clear();
        }

        return entity.Id;
    }

    public async Task<GameState?> FindAsync(Guid id, CancellationToken ct = default) =>
        await ReadAsync(
            async () =>
            {
                var entity = await Aggregates(tracked: false).SingleOrDefaultAsync(game => game.Id == id, ct);

                return entity is null ? null : GameMapper.ToState(entity);
            },
            ct);

    public Task<bool> CommandAppliedAsync(Guid gameId, Guid commandId, CancellationToken ct = default) =>
        db.Commands.AnyAsync(command => command.GameId == gameId && command.CommandId == commandId, ct);

    public async Task<SaveOutcome> SaveAsync(Guid gameId, GameChange change, CancellationToken ct = default)
    {
        if (change.NewState.Version != change.ExpectedVersion + 1)
        {
            throw new ArgumentException(
                $"The new state is at version {change.NewState.Version}, but a change made against version {change.ExpectedVersion} must produce version {change.ExpectedVersion + 1}.",
                nameof(change));
        }

        db.ChangeTracker.Clear();
        try
        {
            return await SaveInTransactionAsync(gameId, change, ct);
        }
        catch (Exception failure) when (LostARace(failure))
        {
            // The transaction is already rolled back. Why did the rival win: with this very command, or with another one?
            db.ChangeTracker.Clear();
            if (await CommandAppliedAsync(gameId, change.CommandId, ct))
            {
                return SaveOutcome.AlreadyApplied;
            }

            if (await db.Games.AsNoTracking().AnyAsync(game => game.Id == gameId && game.Version != change.ExpectedVersion, ct))
            {
                return SaveOutcome.VersionConflict;
            }

            throw;
        }
        finally
        {
            db.ChangeTracker.Clear();
        }
    }

    public async Task<IReadOnlyList<GameSummary>> ListAsync(GameStatus? status, CancellationToken ct = default) =>
        await ReadAsync<IReadOnlyList<GameSummary>>(
            async () =>
            {
                var games = Aggregates(tracked: false);
                if (status is { } wanted)
                {
                    games = games.Where(game => game.Status == wanted);
                }

                // The id breaks the tie of two games changed at the same instant: the order is always the same.
                var found = await games.OrderByDescending(game => game.UpdatedAt).ThenByDescending(game => game.Id).ToListAsync(ct);

                return found.Select(game => GameSummary.From(game.Id, GameMapper.ToState(game))).ToArray();
            },
            ct);

    public async Task<IReadOnlyList<StoredEvent>> EventsAsync(Guid gameId, int afterSeq, CancellationToken ct = default)
    {
        var rows = await db.Events.AsNoTracking()
            .Where(row => row.GameId == gameId && row.Seq > afterSeq)
            .OrderBy(row => row.Seq)
            .ToListAsync(ct);

        return rows
            .Select(row => new StoredEvent(row.Seq, row.Version, row.CommandId, row.ActorSeat, EventSerializer.Deserialize(row.Type, row.Payload)))
            .ToArray();
    }

    private async Task<SaveOutcome> SaveInTransactionAsync(Guid gameId, GameChange change, CancellationToken ct)
    {
        // Leaving this method without committing (an early return, an exception) rolls the transaction back.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);

        // 1. The command id first: a repeat is a repeat even when the version has moved on since.
        if (await CommandAppliedAsync(gameId, change.CommandId, ct))
        {
            return SaveOutcome.AlreadyApplied;
        }

        // 2. Claim the version. No row means the game is not at the version the change was made against.
        var now = time.GetUtcNow();
        var claimed = await db.Games
            .Where(game => game.Id == gameId && game.Version == change.ExpectedVersion)
            .ExecuteUpdateAsync(
                set => set.SetProperty(game => game.Version, change.NewState.Version).SetProperty(game => game.UpdatedAt, now),
                ct);

        if (claimed == 0)
        {
            // The version moved while we waited. If the writer that moved it applied THIS command, ours is a repeat: the id wins.
            if (await CommandAppliedAsync(gameId, change.CommandId, ct))
            {
                return SaveOutcome.AlreadyApplied;
            }

            return await db.Games.AnyAsync(game => game.Id == gameId, ct)
                ? SaveOutcome.VersionConflict
                : throw new KeyNotFoundException($"There is no game {gameId}.");
        }

        // 3. The rows: EF writes only what changed. We hold the game's row lock, so nobody else writes this game until we commit.
        var game = await Aggregates(tracked: true).SingleAsync(row => row.Id == gameId, ct);
        GameMapper.Apply(game, change.NewState, now);

        db.Commands.Add(new CommandEntity
        {
            GameId = gameId,
            CommandId = change.CommandId,
            Version = change.NewState.Version,
            ActorSeat = change.ActorSeat,
            CreatedAt = now,
        });

        var lastSeq = await db.Events.Where(row => row.GameId == gameId).MaxAsync(row => (int?)row.Seq, ct) ?? 0;
        db.Events.AddRange(change.Events.Select((gameEvent, index) => new EventEntity
        {
            GameId = gameId,
            Seq = lastSeq + index + 1,
            Version = change.NewState.Version,
            CommandId = change.CommandId,
            ActorSeat = change.ActorSeat,
            Type = EventSerializer.TypeOf(gameEvent),
            Payload = EventSerializer.Serialize(gameEvent),
            CreatedAt = now,
        }));

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);

        return SaveOutcome.Saved;
    }

    /// <summary>
    /// A writer that got in first, seen from the rows: the version moved under us, or its command id or its event numbers took the key
    /// we wanted. With the claim in front of the writes this is a safety net, not the usual path; the other unique violations (a card in
    /// two places...) are real faults and propagate.
    /// </summary>
    private static bool LostARace(Exception failure) => failure switch
    {
        DbUpdateConcurrencyException => true,
        DbUpdateException { InnerException: PostgresException { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "pk_game_commands" or "pk_game_events" } } => true,
        _ => false,
    };

    /// <summary>Games with everything that makes up their state.</summary>
    private IQueryable<GameEntity> Aggregates(bool tracked) =>
        (tracked ? db.Games.AsTracking() : db.Games.AsNoTracking())
            .Include(game => game.Participants)
            .Include(game => game.Territories)
            .Include(game => game.Cards)
            .AsSplitQuery();

    /// <summary>
    /// Runs a read that takes several queries (the game, its participants, its board, its cards) over ONE snapshot of the database, so
    /// that a save that commits in between can never leave a state made of two versions.
    /// </summary>
    private async Task<T> ReadAsync<T>(Func<Task<T>> read, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var result = await read();
        await transaction.CommitAsync(ct);

        return result;
    }
}
