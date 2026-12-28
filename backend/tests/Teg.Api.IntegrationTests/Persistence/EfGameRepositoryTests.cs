using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Teg.Api.IntegrationTests.Support;
using Teg.Application.Ports;
using Teg.Application.Views;
using Teg.Domain.Collections;
using Teg.Domain.Events;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// The reading side of <see cref="Teg.Infrastructure.Persistence.EfGameRepository"/> against a real PostgreSQL (A1, A4, A5): a game
/// that is added is found EQUAL through another context (what a restart does), the id belongs to the store, the history is read in
/// order from any point, and the resume list is sorted and filtered. The writing side (SaveAsync) is in
/// <see cref="EfGameRepositorySaveTests"/>.
/// </summary>
[Collection(PostgresCollection.Name)]
public class EfGameRepositoryTests(PostgresFixture postgres) : DatabaseTest(postgres)
{
    [Fact]
    public async Task A5_AGameThatIsAdded_IsFoundEqual_ByAnotherRepositoryOverAnotherContext()
    {
        var kinds = new HashSet<Type>();

        foreach (var participants in new[] { 2, 3, 4 })
        {
            for (var seed = 1L; seed <= (participants == 4 ? 20 : 6); seed++)
            {
                var state = DealHumans(seed, participants);
                var id = await NewRepository().AddAsync(state);

                var found = await NewRepository().FindAsync(id);

                Assert.Equal(state, found);
                kinds.UnionWith(state.Participants.Select(p => p.Objective.GetType()));
            }
        }

        // Every objective that a deal hands out went through the database; since the secret missions every table of 2 to 4 gets one
        // each, so a deal never hands out "no objective" (that one only survives in games stored before the missions existed).
        Assert.Contains(typeof(Objective.Occupation), kinds);
        Assert.Contains(typeof(Objective.Destruction), kinds);
        Assert.DoesNotContain(typeof(Objective.NoObjective), kinds);
    }

    [Fact]
    public async Task A5_AGameWithoutObjectives_TheOneStoredBeforeTheMissions_IsFoundEqualToo()
    {
        var dealt = DealHumans(2, 3);
        var legacy = dealt with { Participants = dealt.Participants.Select(p => p with { Objective = Objective.None }).ToValueArray() };

        var id = await NewRepository().AddAsync(legacy);

        Assert.Equal(legacy, await NewRepository().FindAsync(id));
        Assert.Equal(3L, await ScalarAsync<long>("SELECT count(*) FROM participants WHERE game_id = @id AND objective_type = 'None'", ("id", id)));
    }

    [Fact]
    public async Task A1_TheStoreGivesTheId_ADifferentOneToEveryGame_AndItIsATimeOrderedUuidV7()
    {
        var repository = NewRepository();

        var first = await repository.AddAsync(DealHumans(1, 2));
        var second = await repository.AddAsync(DealHumans(1, 2));

        Assert.NotEqual(first, second);
        Assert.Equal(7, first.Version);
        Assert.Equal(7, second.Version);
    }

    [Fact]
    public async Task A5_AnUnknownGame_IsNull()
    {
        Assert.Null(await NewRepository().FindAsync(Guid.NewGuid()));
    }

    [Fact]
    public async Task A5_AGameAddedMidWay_KeepsItsVersion()
    {
        var midGame = FinishInitialPlacement(DealHumans(3, 3));
        Assert.Equal(6, midGame.Version);

        var id = await NewRepository().AddAsync(midGame);

        Assert.Equal(midGame, await NewRepository().FindAsync(id));
        Assert.Equal(6, await ScalarAsync<int>("SELECT version FROM games WHERE id = @id", ("id", id)));
    }

    [Fact]
    public async Task A3_BothTimestampsOfANewGame_ComeFromTheTimeProvider_NotFromTheDomain()
    {
        var id = await NewRepository().AddAsync(DealHumans(5, 2));

        Assert.Equal(Clock.GetUtcNow(), await ScalarAsync<DateTimeOffset>("SELECT created_at FROM games WHERE id = @id", ("id", id)));
        Assert.Equal(Clock.GetUtcNow(), await ScalarAsync<DateTimeOffset>("SELECT updated_at FROM games WHERE id = @id", ("id", id)));

        Clock.Advance(TimeSpan.FromHours(3));
        var later = await NewRepository().AddAsync(DealHumans(6, 2));

        Assert.Equal(Clock.GetUtcNow(), await ScalarAsync<DateTimeOffset>("SELECT created_at FROM games WHERE id = @id", ("id", later)));
    }

    [Fact]
    public async Task A5_AReadThatOverlapsASave_SeesTheGameAsItWasWhenTheReadBegan_NeverAMixOfTwoVersions()
    {
        var start = DealHumans(21, 3);
        var id = await NewRepository().AddAsync(start);
        var change = ChangeFor(start, WholePool(start)); // moves armies on the board AND the version: a torn read would show both versions
        var save = new OverlappingWriteInterceptor(async () =>
            Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(id, change))); // commits after the first query of the read

        var found = await NewRepository(options => options.AddInterceptors(save)).FindAsync(id);

        Assert.True(save.Ran);
        Assert.Equal(start, found);
        Assert.Equal(change.NewState, await NewRepository().FindAsync(id)); // the save did happen, only after the read's snapshot
    }

    [Fact]
    public async Task A2_ACommandIsApplied_OnlyToTheGameItWasSavedIn()
    {
        var repository = NewRepository();
        var start = DealHumans(7, 3);
        var game = await repository.AddAsync(start);
        var other = await repository.AddAsync(start);
        var change = ChangeFor(start, WholePool(start));

        Assert.False(await NewRepository().CommandAppliedAsync(game, change.CommandId));

        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(game, change));

        Assert.True(await NewRepository().CommandAppliedAsync(game, change.CommandId));
        Assert.False(await NewRepository().CommandAppliedAsync(game, Guid.NewGuid()));
        Assert.False(await NewRepository().CommandAppliedAsync(other, change.CommandId));
        Assert.False(await NewRepository().CommandAppliedAsync(Guid.NewGuid(), change.CommandId));
    }

    // ---- the history -------------------------------------------------------------------------------------------------------

    private async Task<(Guid Id, List<StoredEvent> Expected)> AGameWithAHistory()
    {
        var state = DealHumans(9, 3);
        var id = await NewRepository().AddAsync(state);
        var expected = new List<StoredEvent>();

        for (var step = 0; step < 5; step++)
        {
            var change = ChangeFor(state, WholePool(state));
            Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(id, change));
            expected.AddRange(change.Events.Select(e => new StoredEvent(expected.Count + 1, change.NewState.Version, change.CommandId, change.ActorSeat, e)));
            state = change.NewState;
        }

        return (id, expected);
    }

    [Fact]
    public async Task A5_TheEvents_ComeBackInOrder_WithTheirSequenceVersionCommandAndActor()
    {
        var (id, expected) = await AGameWithAHistory();

        var stored = await NewRepository().EventsAsync(id, 0);

        Assert.True(expected.Count > 10);
        Assert.Equal(expected, stored);
        Assert.Equal(Enumerable.Range(1, expected.Count), stored.Select(e => e.Seq));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(3)]
    [InlineData(9)]
    public async Task A5_TheEventsAfterASequence_AreTheRestOfTheHistory(int afterSeq)
    {
        var (id, expected) = await AGameWithAHistory();

        var stored = await NewRepository().EventsAsync(id, afterSeq);

        Assert.Equal(expected.Skip(afterSeq), stored);
        Assert.Equal(expected.Count - afterSeq, stored.Count);
    }

    [Fact]
    public async Task A5_AfterTheLastEventThereIsNothing_AndAnUnknownGameHasNoHistory()
    {
        var (id, expected) = await AGameWithAHistory();

        Assert.Empty(await NewRepository().EventsAsync(id, expected.Count));
        Assert.Empty(await NewRepository().EventsAsync(Guid.NewGuid(), 0));
    }

    // ---- the resume list ---------------------------------------------------------------------------------------------------

    private static string Json(IEnumerable<GameSummary> summaries) => JsonSerializer.Serialize(summaries);

    private async Task<Guid> AddAt(GameState state)
    {
        Clock.Advance(TimeSpan.FromMinutes(1));

        return await NewRepository().AddAsync(state);
    }

    [Fact]
    public async Task A5_TheListIsMostRecentlyChangedFirst_AndASaveMovesAGameToTheTop()
    {
        var firstState = DealHumans(1, 2);
        var a = await AddAt(firstState);
        var b = await AddAt(DealHumans(2, 3));
        var c = await AddAt(DealHumans(3, 4));

        Assert.Equal(new[] { c, b, a }, (await NewRepository().ListAsync(null)).Select(g => g.Id));

        Clock.Advance(TimeSpan.FromMinutes(1));
        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(a, ChangeFor(firstState, WholePool(firstState))));

        Assert.Equal(new[] { a, c, b }, (await NewRepository().ListAsync(null)).Select(g => g.Id));
    }

    [Fact]
    public async Task A5_TheListCanBeFilteredByStatus()
    {
        var active1 = await AddAt(DealHumans(1, 2));
        var finished = await AddAt(DealHumans(2, 2) with { Phase = GamePhase.Finished, Winner = 1, WinReason = WinReason.Elimination, ClosedBy = 1 });
        var active2 = await AddAt(DealHumans(3, 3));

        var repository = NewRepository();

        Assert.Equal(new[] { active2, finished, active1 }, (await repository.ListAsync(null)).Select(g => g.Id));
        Assert.Equal(new[] { active2, active1 }, (await repository.ListAsync(GameStatus.Active)).Select(g => g.Id));
        Assert.Equal(new[] { finished }, (await repository.ListAsync(GameStatus.Finished)).Select(g => g.Id));
    }

    [Fact]
    public async Task A5_ASummary_IsTheSameThingTheApplicationBuildsFromTheState()
    {
        var finishedState = DealHumans(2, 2) with { Phase = GamePhase.Finished, Winner = 1, WinReason = WinReason.Elimination, ClosedBy = 1 };
        var midGame = FinishInitialPlacement(DealHumans(4, 4));
        var a = await AddAt(finishedState);
        var b = await AddAt(midGame);

        var listed = await NewRepository().ListAsync(null);

        Assert.Equal(
            Json([GameSummary.From(b, midGame), GameSummary.From(a, finishedState)]),
            Json(listed));
        Assert.Equal(GameStatus.Finished, listed.Single(g => g.Id == a).Status);
        Assert.Equal(1, listed.Single(g => g.Id == a).Winner);
        Assert.Equal(midGame.Participants.Count, listed.Single(g => g.Id == b).Participants.Count);
    }

    [Fact]
    public async Task A5_GamesChangedAtTheSameInstant_ComeInAStableOrder()
    {
        var ids = new List<Guid>();
        for (var seed = 1L; seed <= 4; seed++)
        {
            ids.Add(await NewRepository().AddAsync(DealHumans(seed, 2))); // the clock does not move: four equal timestamps
        }

        var first = (await NewRepository().ListAsync(null)).Select(g => g.Id).ToList();
        var second = (await NewRepository().ListAsync(null)).Select(g => g.Id).ToList();

        Assert.Equal(ids.Order(), Enumerable.Reverse(first)); // equal timestamps: the greater id first
        Assert.Equal(first, second);
    }

    [Fact]
    public async Task A5_AnEmptyStore_ListsNothing()
    {
        Assert.Empty(await NewRepository().ListAsync(null));
        Assert.Empty(await NewRepository().ListAsync(GameStatus.Active));
    }

    [Fact]
    public async Task A5_TheHistoryHoldsEveryEventInFull_TheStoreDoesNotMask()
    {
        // A card awarded at the end of a turn with a conquest: the store keeps WHICH card, the Application decides what the table sees.
        var state = FinishInitialPlacement(DealHumans(11, 2));
        var active = state.ActiveSeat;
        var drawn = state.Deck.Draw[0];
        var conquered = state with { Turn = state.Turn with { ConquestsThisTurn = 1 } };
        var id = await NewRepository().AddAsync(conquered);

        var change = ChangeFor(conquered, new Teg.Domain.Commands.EndTurn(active));
        Assert.Equal(SaveOutcome.Saved, await NewRepository().SaveAsync(id, change));

        var awarded = (await NewRepository().EventsAsync(id, 0)).Select(e => e.Event).OfType<CardAwarded>().Single();
        Assert.Equal(new CardAwarded(active, drawn), awarded);
    }
}
