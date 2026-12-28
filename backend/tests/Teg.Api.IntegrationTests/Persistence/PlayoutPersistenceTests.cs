using System.Diagnostics;
using Teg.Api.IntegrationTests.Support;
using Teg.Application.Ports;
using Teg.Domain.Events;
using Teg.Domain.State;
using Xunit.Abstractions;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// A3 and A5 over WHOLE GAMES: every command of a playout is saved and the game is read back through a brand new repository and
/// context (what a restart does); the state read must be EQUAL to the one the engine made, after every single command, and at the
/// end the stored events are the events of the game, in order, with the right command ids. The games are chosen (by measurement) so
/// that together they reach what makes the state rich: hands with claimed premiums, pending conquests, regroup quotas, discard piles,
/// eliminated participants, a destruction objective that fell back to common, and each way of winning.
/// </summary>
[Collection(PostgresPlayoutsCollection.Name)]
public class PlayoutPersistenceTests(PostgresFixture postgres, ITestOutputHelper output) : DatabaseTest(postgres)
{
    /// <summary>
    /// One whole game: who sits at the table, the seeds, the cap, the seat that plays to win (none: everybody wanders) and what whoever
    /// fulfils a mission answers ("Sí, quiero" unless the game is meant to end with a "No, paso").
    /// </summary>
    private sealed record Match(string Name, int Participants, long Seed, int Cap, int? Conqueror, bool KeepPlaying = true);

    private static readonly Match[] Matches =
    [
        new("2p conqueror, wins by elimination", 2, 15, 500, 0),
        new("3p conqueror, two eliminated", 3, 6, 700, 0),
        new("4p conqueror, fulfils its mission, keeps playing and wins by the common objective", 4, 6, 400, 0),
        new("2p conqueror, fulfils its mission and closes the game with \"No, paso\"", 2, 2, 400, 0, KeepPlaying: false),
        new("4p conqueror, an objective falls back to common", 4, 9, 800, 0),
        new("2p wanderers", 2, 31, 160, null),
        new("3p wanderers", 3, 32, 160, null),
        new("4p wanderers", 4, 33, 160, null),
    ];

    private sealed record Played(Match Match, int Commands, int Events, GameState Final, HashSet<string> Seen, long SaveMs, long FindMs);

    [Fact]
    public async Task A3_EveryCommandOfWholeGames_IsSavedAndReadBackEqual_AndTheEventsReplayInOrder()
    {
        // The games are independent (each has its own id), so they are played at the same time over the same database.
        var played = await Task.WhenAll(Matches.Select(match => Task.Run(() => PlayAsync(match))));

        foreach (var game in played)
        {
            output.WriteLine(
                $"{game.Match.Name}: {game.Commands} commands, {game.Events} events, {game.Final.Phase}/{game.Final.WinReason}, " +
                $"save {(double)game.SaveMs / game.Commands:F1} ms and find {(double)game.FindMs / game.Commands:F1} ms per command [{string.Join(",", game.Seen.Order())}]");
        }

        var everything = played.SelectMany(game => game.Seen).ToHashSet();
        foreach (var expected in new[] { "hand", "pending", "quotas", "claimed", "discard", "eliminated", "common", "fellBack", "latch", "decision", "stats" })
        {
            Assert.Contains(expected, everything);
        }

        Assert.Equal(
            new[] { WinReason.Elimination, WinReason.CommonObjective, WinReason.SecretObjective },
            played.Where(game => game.Final.WinReason is not null).Select(game => game.Final.WinReason!.Value).Distinct().Order());
    }

    private async Task<Played> PlayAsync(Match match)
    {
        var start = DealHumans(match.Seed, match.Participants);
        var id = await NewRepository().AddAsync(start);
        var changes = new List<GameChange>();
        var seen = new HashSet<string>();
        var last = start;
        long saveMs = 0;
        long findMs = 0;

        foreach (var step in Playout.Run(start, match.Seed, match.Cap, match.Conqueror, match.KeepPlaying))
        {
            var change = new GameChange(step.Before.Version, step.After.State, step.After.Events, Guid.NewGuid(), step.Command.Seat);
            var clock = Stopwatch.StartNew();

            var outcome = await NewRepository().SaveAsync(id, change);
            saveMs += clock.ElapsedMilliseconds;
            clock.Restart();
            var found = await NewRepository().FindAsync(id);
            findMs += clock.ElapsedMilliseconds;

            Assert.True(outcome == SaveOutcome.Saved, $"{match.Name}: command {step.Index} ({step.Command}) was {outcome}.");
            Assert.True(
                step.After.State.Equals(found),
                $"{match.Name}: the state read back differs from the one the engine made after command {step.Index} ({step.Command}).");
            changes.Add(change);
            Observe(step.After.State, seen);
            last = step.After.State;
        }

        // The history: every event of the game, in order, numbered from 1 without gaps, with its version, command and actor.
        var expected = new List<StoredEvent>();
        foreach (var change in changes)
        {
            expected.AddRange(change.Events.Select(e => new StoredEvent(expected.Count + 1, change.NewState.Version, change.CommandId, change.ActorSeat, e)));
        }

        var stored = await NewRepository().EventsAsync(id, 0);
        Assert.True(expected.SequenceEqual(stored), $"{match.Name}: the stored events are not the events of the game.");
        Assert.Equal(changes.Count, last.Version);
        Assert.Equal((long)changes.Count, await ScalarAsync<long>("SELECT count(*) FROM game_commands WHERE game_id = @id", ("id", id)));

        // The events are stored whole: a card awarded names its card, and the fall back of an objective is in the history.
        Assert.All(stored.Select(e => e.Event).OfType<CardAwarded>(), awarded => Assert.NotEqual(string.Empty, awarded.Card));
        if (stored.Any(e => e.Event is ObjectiveFellBackToCommon))
        {
            seen.Add("fellBack");
        }

        if (match.Conqueror is not null)
        {
            Assert.True(last.Phase == GamePhase.Finished && last.Winner is not null && last.WinReason is not null, $"{match.Name}: the game did not finish.");
            Assert.Equal(last.Winner, await ScalarAsync<int?>("SELECT winner_seat FROM games WHERE id = @id", ("id", id)));
            Assert.Equal(last.WinReason.ToString(), await ScalarAsync<string>("SELECT win_reason FROM games WHERE id = @id", ("id", id)));
            Assert.NotNull(last.ClosedBy);
            Assert.Equal(last.ClosedBy, await ScalarAsync<int?>("SELECT closed_by FROM games WHERE id = @id", ("id", id)));
            Assert.Equal("Finished", await ScalarAsync<string>("SELECT status FROM games WHERE id = @id", ("id", id)));
        }

        return new Played(match, changes.Count, stored.Count, last, seen, saveMs, findMs);
    }

    private static void Observe(GameState state, HashSet<string> seen)
    {
        if (state.Participants.Any(p => p.Cards.Count > 0))
        {
            seen.Add("hand");
        }

        if (state.Turn.PendingConquest is not null)
        {
            seen.Add("pending");
        }

        if (state.Turn.RegroupQuotas.Count > 0)
        {
            seen.Add("quotas");
        }

        if (state.Participants.Any(p => p.Cards.Any(c => c.BonusClaimed)))
        {
            seen.Add("claimed");
        }

        if (state.Participants.Any(p => p.Eliminated))
        {
            seen.Add("eliminated");
        }

        if (state.Deck.Discard.Count > 0)
        {
            seen.Add("discard");
        }

        if (state.Participants.Any(p => p.Objective is Objective.CommonObjective))
        {
            seen.Add("common");
        }

        if (state.Participants.Any(p => p.MissionFulfilledRound is not null))
        {
            seen.Add("latch");
        }

        if (state.Turn.MissionDecisionPending)
        {
            seen.Add("decision");
        }

        if (state.Participants.Any(p => p.Stats != ParticipantStats.Zero))
        {
            seen.Add("stats");
        }

        if (state.ClosedBy is not null)
        {
            seen.Add("closer");
        }
    }
}
