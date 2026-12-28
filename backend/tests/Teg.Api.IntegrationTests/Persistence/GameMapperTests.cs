using Teg.Api.IntegrationTests.Support;
using Teg.Application.Views;
using Teg.Domain.Collections;
using Teg.Domain.Rng;
using Teg.Domain.State;
using Teg.Infrastructure.Persistence.Entities;
using Teg.Infrastructure.Persistence.Mapping;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Persistence;

/// <summary>
/// A5 at the level of the mapper (no database): a <c>GameState</c> turned into rows and back is EQUAL to the original, whatever the
/// state holds. The mapper is pure, so the whole matrix (every table size, every objective, every field of the turn, hands with claimed
/// bonuses, whole playouts step by step) runs here in milliseconds; the repository tests then only have to prove the database keeps rows.
/// </summary>
public class GameMapperTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 21, 12, 0, 0, TimeSpan.Zero);
    private static readonly Guid Id = new("018f3b0e-7c4a-7c4a-8c4a-0123456789ab");

    private static GameEntity Entity(GameState state) => GameMapper.NewEntity(Id, state, Now);

    private static GameState RoundTrip(GameState state) => GameMapper.ToState(Entity(state));

    public static IEnumerable<object[]> FreshGames() =>
        from participants in new[] { 2, 3, 4 }
        from seed in Enumerable.Range(1, 12)
        select new object[] { participants, (long)seed };

    [Theory]
    [MemberData(nameof(FreshGames))]
    public void A5_AFreshlyDealtGame_RoundTripsToAnEqualState(int participants, long seed)
    {
        var state = DealHumans(seed, participants);

        Assert.Equal(state, RoundTrip(state));
    }

    [Fact]
    public void A5_FourParticipantGames_CoverEveryDealtObjectiveKind_AndRoundTrip()
    {
        var kinds = new HashSet<Type>();

        for (var seed = 1L; seed <= 60; seed++)
        {
            var state = DealHumans(seed, 4);
            foreach (var participant in state.Participants)
            {
                kinds.Add(participant.Objective.GetType());
            }

            Assert.Equal(state, RoundTrip(state));
        }

        Assert.Contains(typeof(Objective.Occupation), kinds);
        Assert.Contains(typeof(Objective.Destruction), kinds);
    }

    [Fact]
    public void A5_TwoAndThreeParticipantGames_AreDealtASecretMissionEach_AndRoundTripWithIt()
    {
        foreach (var participants in new[] { 2, 3 })
        {
            var state = DealHumans(5, participants);
            var restored = RoundTrip(state);

            Assert.Equal(participants, state.Participants.Count(p => p.Objective is Objective.Occupation or Objective.Destruction));
            Assert.Equal(state.Participants.Select(p => p.Objective), restored.Participants.Select(p => p.Objective));
            Assert.Equal(state, restored);
        }
    }

    [Fact]
    public void A5_AGameSavedBeforeTheMissionsExisted_KeepsItsNone_AndItsZeroCounters()
    {
        // What the migration leaves of a 2-3 participant game: no mission, no latch, counters at their column default (0).
        var state = DealHumans(5, 3) with
        {
            Participants = DealHumans(5, 3).Participants.Select(p => p with { Objective = Objective.None }).ToValueArray(),
        };

        var restored = RoundTrip(state);

        Assert.All(restored.Participants, p => Assert.Equal(Objective.None, p.Objective));
        Assert.All(restored.Participants, p => Assert.Equal(ParticipantStats.Zero, p.Stats));
        Assert.All(restored.Participants, p => Assert.Null(p.MissionFulfilledRound));
        Assert.Equal(state, restored);
    }

    /// <summary>A state with EVERY field set to something that is not the default, so that a mapper that forgets one cannot pass.</summary>
    private static GameState KitchenSink()
    {
        var ids = Map.Territories.Select(t => t.Id).ToArray();
        var dealt = Deal(11, H, B, H, B);
        var hands = new[]
        {
            new[] { new HeldCard(ids[0], true), new HeldCard(ids[1]), new HeldCard(ids[2], true) },
            new[] { new HeldCard(ids[3]) },
            Array.Empty<HeldCard>(),
            new[] { new HeldCard(ids[4], true), new HeldCard(ids[5]) },
        };
        var objectives = new Objective[]
        {
            new Objective.Occupation(5),
            new Objective.Destruction(12, PlayerColor.Verde),
            Objective.Common,
            Objective.None,
        };

        return dealt with
        {
            Version = 41,
            Rng = new RngState(-9_000_000_000L, 123_456_789_012L),
            Phase = GamePhase.Regroup,
            PlacementRound = 2,
            Round = 3,
            FirstSeat = 2,
            ActiveSeat = 1,
            Ranking = new[] { 2, 0, 3, 1 }.ToValueArray(),
            Participants = dealt.Participants
                .Select(p => p with
                {
                    Name = $"Zoë ñandú {p.Seat}",
                    Eliminated = p.Seat == 3,
                    TradesDone = p.Seat,
                    Cards = hands[p.Seat].ToValueArray(),
                    Objective = objectives[p.Seat],
                    Stats = new ParticipantStats(p.Seat + 1, p.Seat * 2, 40 + p.Seat, 3 + p.Seat),
                    MissionFulfilledRound = p.Seat == 1 ? 7 : null,
                })
                .ToValueArray(),
            Territories = dealt.Territories.Select((t, index) => t with { Armies = 1 + (index % 9) }).ToValueArray(),
            Turn = new TurnContext(4, new[] { new ContinentPool("asia", 7), new ContinentPool("oceania", 2) }.ToValueArray())
            {
                ConquestsThisTurn = 2,
                PendingConquest = new PendingConquest("china", "mongolia"),
                MissionDecisionPending = true,
                RegroupQuotas = new[] { new RegroupQuota("china", 3), new RegroupQuota("mongolia", 0) }.ToValueArray(),
                BotActions = 17,
            },
            Deck = new Deck(Enumerable.Reverse(ids[10..40]).ToValueArray(), ids[6..10].ToValueArray()),
            Winner = 1,
            WinReason = WinReason.SecretObjective,
            ClosedBy = 2, // the winner is not always who closed the game
        };
    }

    [Fact]
    public void A5_EveryFieldOfTheState_SurvivesTheRoundTrip()
    {
        var state = KitchenSink();

        Assert.Equal(state, RoundTrip(state));
    }

    [Fact]
    public void A5_ATurnWithNothingInIt_RoundTripsToTurnContextNone()
    {
        var state = FinishInitialPlacement(DealHumans(3, 3));

        Assert.Equal(TurnContext.None, RoundTrip(state with { Turn = TurnContext.None }).Turn);
    }

    public static IEnumerable<object[]> Objectives() =>
    [
        [Objective.None, ObjectiveType.None, null!, null!],
        [Objective.Common, ObjectiveType.Common, null!, null!],
        [new Objective.Occupation(9), ObjectiveType.Occupation, 9, null!],
        [new Objective.Destruction(15, PlayerColor.Magenta), ObjectiveType.Destruction, 15, PlayerColor.Magenta],
    ];

    [Theory]
    [MemberData(nameof(Objectives))]
    public void A5_EachObjectiveCase_IsStoredAsTypeNumberAndTarget_AndComesBack(
        Objective objective, ObjectiveType type, int? number, PlayerColor? target)
    {
        var state = DealHumans(2, 2);
        var withObjective = state with
        {
            Participants = state.Participants.Select(p => p.Seat == 1 ? p with { Objective = objective } : p).ToValueArray(),
        };

        var entity = Entity(withObjective);
        var row = entity.Participants.Single(p => p.Seat == 1);

        Assert.Equal(type, row.ObjectiveType);
        Assert.Equal(number, row.ObjectiveNumber);
        Assert.Equal(target, row.ObjectiveTargetColor);
        Assert.Equal(withObjective, GameMapper.ToState(entity));
    }

    [Fact]
    public void A3_TheRowsOfAFreshGame_AreTheDocumentedRepresentation()
    {
        var state = DealHumans(7, 3);

        var entity = Entity(state);

        Assert.Equal(Id, entity.Id);
        Assert.Equal(0, entity.Version);
        Assert.Equal(GameStatus.Active, entity.Status);
        Assert.Equal(GamePhase.InitialPlacement, entity.Phase);
        Assert.Equal(state.Rng.Seed, entity.RngSeed);
        Assert.Equal(state.Rng.Draws, entity.RngDraws);
        Assert.Equal(state.Ranking.ToArray(), entity.Ranking);
        Assert.Equal(state.FirstSeat, entity.FirstSeat);
        Assert.Null(entity.WinnerSeat);
        Assert.Null(entity.WinReason);
        Assert.Null(entity.ClosedBy);
        Assert.Equal(Now, entity.CreatedAt);
        Assert.Equal(Now, entity.UpdatedAt);

        Assert.Equal(new[] { 0, 1, 2 }, entity.Participants.Select(p => p.Seat).Order());
        Assert.All(entity.Participants, p => Assert.Equal(Id, p.GameId));
        Assert.All(entity.Participants, p => Assert.Equal((0, 0, 0, 0, (int?)null), (p.CountriesConquered, p.Eliminations, p.ArmiesPlaced, p.CardsEarned, p.MissionFulfilledRound)));

        Assert.Equal(50, entity.Territories.Count);
        Assert.Equal(state.Territories.Select(t => t.Id), entity.Territories.OrderBy(t => t.Position).Select(t => t.TerritoryId));
        Assert.Equal(Enumerable.Range(0, 50), entity.Territories.Select(t => t.Position).Order());
        Assert.All(entity.Territories, t => Assert.Equal(state.FindTerritory(t.TerritoryId)!.Owner, t.OwnerSeat));

        // The draw pile is 50 cards, the top one first; nobody holds a card yet.
        Assert.Equal(50, entity.Cards.Count);
        Assert.All(entity.Cards, c => Assert.Equal(CardLocation.Draw, c.Location));
        Assert.All(entity.Cards, c => Assert.Null(c.HolderSeat));
        Assert.Equal(state.Deck.Draw, entity.Cards.OrderBy(c => c.Position).Select(c => c.TerritoryId));
    }

    [Fact]
    public void A3_ACardInAHand_IsStoredWithItsHolderItsOrderAndItsClaimFlag_AndAPileCardWithoutThem()
    {
        var state = KitchenSink();

        var cards = Entity(state).Cards.ToDictionary(c => c.TerritoryId);
        var ids = Map.Territories.Select(t => t.Id).ToArray();

        Assert.Equal((CardLocation.Hand, 0, 0, true), (cards[ids[0]].Location, cards[ids[0]].HolderSeat, cards[ids[0]].Position, cards[ids[0]].BonusClaimed));
        Assert.Equal((CardLocation.Hand, 0, 1, false), (cards[ids[1]].Location, cards[ids[1]].HolderSeat, cards[ids[1]].Position, cards[ids[1]].BonusClaimed));
        Assert.Equal((CardLocation.Hand, 3, 0, true), (cards[ids[4]].Location, cards[ids[4]].HolderSeat, cards[ids[4]].Position, cards[ids[4]].BonusClaimed));
        Assert.Equal((CardLocation.Discard, null, 0, false), (cards[ids[6]].Location, cards[ids[6]].HolderSeat, cards[ids[6]].Position, cards[ids[6]].BonusClaimed));
        Assert.Equal((CardLocation.Discard, null, 3, false), (cards[ids[9]].Location, cards[ids[9]].HolderSeat, cards[ids[9]].Position, cards[ids[9]].BonusClaimed));
        Assert.Equal(CardLocation.Draw, cards[ids[39]].Location); // the draw pile was built reversed: ids[39] is its top card
        Assert.Equal(0, cards[ids[39]].Position);
    }

    [Theory]
    [InlineData(1, 1)] // the winner closed the game
    [InlineData(1, 0)] // somebody else closed it and the winner beat them on score
    public void A3_AFinishedGame_IsStoredAsFinished_WithItsWinnerItsReasonAndWhoClosedIt(int winner, int closedBy)
    {
        var state = DealHumans(4, 2) with { Phase = GamePhase.Finished, Winner = winner, WinReason = WinReason.CommonObjective, ClosedBy = closedBy };

        var entity = Entity(state);

        Assert.Equal(GameStatus.Finished, entity.Status);
        Assert.Equal(winner, entity.WinnerSeat);
        Assert.Equal(WinReason.CommonObjective, entity.WinReason);
        Assert.Equal(closedBy, entity.ClosedBy);
        Assert.Equal(state, GameMapper.ToState(entity));
    }

    [Fact]
    public void PS1_TheCountersTheLatchAndTheCloser_AreStoredInTheirOwnColumns_AndComeBack()
    {
        var state = KitchenSink();

        var entity = Entity(state);
        var rows = entity.Participants.OrderBy(row => row.Seat).ToArray();

        Assert.Equal(new[] { 1, 2, 3, 4 }, rows.Select(row => row.CountriesConquered));
        Assert.Equal(new[] { 0, 2, 4, 6 }, rows.Select(row => row.Eliminations));
        Assert.Equal(new[] { 40, 41, 42, 43 }, rows.Select(row => row.ArmiesPlaced));
        Assert.Equal(new[] { 3, 4, 5, 6 }, rows.Select(row => row.CardsEarned));
        Assert.Equal(new int?[] { null, 7, null, null }, rows.Select(row => row.MissionFulfilledRound));
        Assert.Equal(2, entity.ClosedBy);
        Assert.Equal(state, GameMapper.ToState(entity));
    }

    [Fact]
    public void PS1_ApplyingALaterState_OverRowsThatAlreadyExist_UpdatesTheCountersTheLatchAndTheCloser()
    {
        var before = DealHumans(6, 2);
        var entity = Entity(before);
        var after = before with
        {
            Phase = GamePhase.Finished,
            Winner = 0,
            WinReason = WinReason.SecretObjective,
            ClosedBy = 1,
            Participants = before.Participants
                .Select(p => p.Seat == 0 ? p with { Stats = new ParticipantStats(5, 1, 33, 2), MissionFulfilledRound = 4 } : p)
                .ToValueArray(),
        };

        GameMapper.Apply(entity, after, Now.AddMinutes(1));

        var row = entity.Participants.Single(p => p.Seat == 0);
        Assert.Equal((5, 1, 33, 2, (int?)4), (row.CountriesConquered, row.Eliminations, row.ArmiesPlaced, row.CardsEarned, row.MissionFulfilledRound));
        Assert.Equal(1, entity.ClosedBy);
        Assert.Equal(after, GameMapper.ToState(entity));
    }

    [Fact]
    public void PS3_AFulfilledMission_WaitsForItsAnswer_AndTheLatchSurvivesTheSaveAndReload()
    {
        var oneShort = Scenarios.MissionOneConquestShort();
        var hero = oneShort.ActiveSeat;
        var justFulfilled = Scenarios.JustFulfilled(oneShort);
        var deciding = Scenarios.Deciding(oneShort);
        var answered = Advance(deciding, new Teg.Domain.Commands.DecideAfterMission(hero, KeepPlaying: true));

        // The latch is already set when the occupation is pending; the decision is stored with the turn.
        Assert.NotNull(justFulfilled.Participants[hero].MissionFulfilledRound);
        Assert.True(justFulfilled.Turn.MissionDecisionPending);
        Assert.NotNull(justFulfilled.Turn.PendingConquest);
        Assert.Equal(justFulfilled, RoundTrip(justFulfilled));

        // Occupied: only the decision is pending.
        var restoredDeciding = RoundTrip(deciding);
        Assert.True(restoredDeciding.Turn.MissionDecisionPending);
        Assert.Null(restoredDeciding.Turn.PendingConquest);
        Assert.Equal(deciding, restoredDeciding);

        // Answered: the decision is gone, the latch stays, and the counters of the conquest are there.
        var restoredAnswered = RoundTrip(answered);
        Assert.False(restoredAnswered.Turn.MissionDecisionPending);
        Assert.Equal(answered.Participants[hero].MissionFulfilledRound, restoredAnswered.Participants[hero].MissionFulfilledRound);
        Assert.NotNull(restoredAnswered.Participants[hero].MissionFulfilledRound);
        Assert.True(restoredAnswered.Participants[hero].Stats.CountriesConquered >= 1);
        Assert.Equal(answered, restoredAnswered);
    }

    [Fact]
    public void PS3_ThePendingDecision_IsAFieldOfTheTurnDocument_AndAnOlderDocumentWithoutItReadsAsNotPending()
    {
        var pending = new TurnContext(0, ValueArray<ContinentPool>.Empty) { MissionDecisionPending = true, ConquestsThisTurn = 1 };

        using var written = System.Text.Json.JsonDocument.Parse(TurnDocument.Write(pending));
        Assert.True(written.RootElement.GetProperty("missionDecisionPending").GetBoolean());
        Assert.True(TurnDocument.Read(TurnDocument.Write(pending)).MissionDecisionPending);
        Assert.False(TurnDocument.Read(TurnDocument.Write(pending with { MissionDecisionPending = false })).MissionDecisionPending);

        // The document of a game saved before the decision existed has no such property.
        var older = """{"freeArmies":3,"continentPools":[],"conquestsThisTurn":2,"pendingConquest":null,"regroupQuotas":[],"botActions":5}""";
        var read = TurnDocument.Read(older);

        Assert.False(read.MissionDecisionPending);
        Assert.Equal((3, 2, 5), (read.FreeArmies, read.ConquestsThisTurn, read.BotActions));
    }

    [Fact]
    public void A5_TheStateIsRebuiltFromTheKeysOfTheRows_NotFromTheOrderTheyComeBackIn()
    {
        var state = KitchenSink();
        var entity = Entity(state);

        entity.Participants.Reverse();
        entity.Territories.Reverse();
        entity.Cards.Reverse();

        Assert.Equal(state, GameMapper.ToState(entity));
    }

    public static IEnumerable<object[]> Playouts() =>
    [
        [2, 21L, 300, 0],
        [3, 22L, 300, 1],
        [4, 23L, 300, 2],
    ];

    [Theory]
    [MemberData(nameof(Playouts))]
    public void A3_ApplyingEveryStateOfAWholeGameToTheSameRows_KeepsThemEqualToTheState(int participants, long seed, int commands, int conqueror)
    {
        var start = DealHumans(seed, participants);
        var entity = Entity(start);
        var seen = new HashSet<string>();
        var later = Now;

        foreach (var step in Playout.Run(start, seed, commands, conqueror))
        {
            later = later.AddSeconds(1);
            var state = step.After.State;

            GameMapper.Apply(entity, state, later);

            Assert.Equal(state, GameMapper.ToState(entity));
            Assert.Equal(later, entity.UpdatedAt);
            Assert.Equal(Now, entity.CreatedAt);
            Assert.Equal(50, entity.Territories.Count);
            Assert.Equal(50, entity.Cards.Count);
            Observe(state, seen);
        }

        // The playout really exercised what makes the rows change: hands, pending conquests, quotas, claimed premiums.
        Assert.Contains("hand", seen);
        Assert.Contains("pending", seen);
        Assert.Contains("quotas", seen);
        Assert.Contains("claimed", seen);
        Assert.Contains("stats", seen); // and the counters of the rules, which rows have to follow too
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

        if (state.Participants.Any(p => p.Stats.CountriesConquered > 0 && p.Stats.ArmiesPlaced > 0))
        {
            seen.Add("stats");
        }
    }

    [Fact]
    public void A3_ApplyingAStateOverExistingRows_SetsTheVersionTheStatusAndOnlyMovesUpdatedAt()
    {
        var start = DealHumans(8, 2);
        var entity = Entity(start);
        var next = ApplyOk(start, WholePool(start)).State;
        var later = Now.AddMinutes(5);

        GameMapper.Apply(entity, next, later);

        Assert.Equal(1, entity.Version);
        Assert.Equal(Now, entity.CreatedAt);
        Assert.Equal(later, entity.UpdatedAt);
    }

    [Fact]
    public void A3_ACardThatLeavesTheGame_LeavesTheRows()
    {
        var state = DealHumans(8, 2);
        var entity = Entity(state);
        var gone = state.Deck.Draw[0];
        var fewer = state with { Deck = state.Deck with { Draw = state.Deck.Draw.Skip(1).ToValueArray() } };

        GameMapper.Apply(entity, fewer, Now);

        Assert.Equal(49, entity.Cards.Count);
        Assert.DoesNotContain(entity.Cards, row => row.TerritoryId == gone);
        Assert.Equal(fewer, GameMapper.ToState(entity));
    }

    [Fact]
    public void A3_AGameCannotChangeItsParticipantsOrItsBoard_OnceSaved()
    {
        var state = DealHumans(9, 3);
        var entity = Entity(state);

        var fewer = state with { Participants = state.Participants.Take(2).ToValueArray() };
        var otherBoard = state with { Territories = state.Territories.Skip(1).ToValueArray() };

        Assert.Throws<InvalidOperationException>(() => GameMapper.Apply(entity, fewer, Now));
        Assert.Throws<InvalidOperationException>(() => GameMapper.Apply(entity, otherBoard, Now));
    }
}
