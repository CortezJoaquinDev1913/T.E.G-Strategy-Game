using Teg.Domain.Commands;
using Teg.Domain.Map;
using Teg.Domain.State;
using Teg.Domain.Tests.Support;
using static Teg.Domain.Tests.Support.CardFixtures;
using static Teg.Domain.Tests.Support.CombatFixtures;
using static Teg.Domain.Tests.Support.GameFixtures;
using static Teg.Domain.Tests.Support.ReinforcementFixtures;
using static Teg.Domain.Tests.Support.RegroupFixtures;

namespace Teg.Domain.Tests.StatsRules;

/// <summary>
/// SC1-SC2 / the score of a game: every participant carries four counters (countries conquered, participants eliminated, armies
/// placed, cards earned), raised by the rules at the very place where they emit the matching event, so a replay of the same
/// commands gives the same counters. What counts:
/// <list type="bullet">
/// <item>conquered: each <c>TerritoryConquered</c> of the actor; eliminations: each <c>ParticipantEliminated</c> of the actor;</item>
/// <item>cards earned: each <c>CardAwarded</c> and NOTHING else (the hand inherited from an eliminated rival is paid by the elimination);</item>
/// <item>armies placed: initial placement + reinforcements + the country premiums of the card phase, each when it is PLACED: a trade
/// only adds armies to the pool, which count when they are put on the board; the one army per country of the deal, the occupation
/// after a conquest and a regroup are not placements.</item>
/// </list>
/// A participant also carries the round in which they fulfilled their mission (the latch, null until then).
/// </summary>
public sealed class StatsTests
{
    private static ParticipantStats StatsOf(GameState state, int seat) => state.Participants[seat].Stats;

    private static ParticipantStats Stats(int conquered = 0, int eliminations = 0, int armies = 0, int cards = 0) =>
        new(conquered, eliminations, armies, cards);

    // ---- the record ---------------------------------------------------------------------------------------------------

    [Fact]
    public void SC1_AParticipantBuiltByHand_HasZeroStats_AndNoMissionLatch()
    {
        var participant = new Participant(0, "Ana", ParticipantKind.Human, PlayerColor.Azul);

        Assert.Equal(ParticipantStats.Zero, participant.Stats);
        Assert.Equal(Stats(), participant.Stats);
        Assert.Null(participant.MissionFulfilledRound);
        Assert.False(participant.MissionFulfilled);
    }

    [Fact]
    public void SC1_TheMissionIsFulfilled_ExactlyWhenTheLatchHasARound()
    {
        var participant = new Participant(0, "Ana", ParticipantKind.Human, PlayerColor.Azul);

        Assert.True((participant with { MissionFulfilledRound = 7 }).MissionFulfilled);
        Assert.True((participant with { MissionFulfilledRound = 0 }).MissionFulfilled); // round 0 is a round too: only null means "not yet"
        Assert.NotEqual(participant, participant with { MissionFulfilledRound = 7 });
        Assert.NotEqual(participant, participant with { Stats = Stats(armies: 1) });
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    public void SC1_ADealtGame_StartsEveryParticipantAtZero_TheArmyOfTheDealIsNotAPlacement(int participants)
    {
        var state = Deal(participants, seed: 5);

        Assert.All(state.Participants, p =>
        {
            Assert.Equal(ParticipantStats.Zero, p.Stats);
            Assert.False(p.MissionFulfilled);
        });
    }

    // ---- initial placement ----------------------------------------------------------------------------------------------

    [Theory]
    [InlineData(2, 6)]
    [InlineData(3, 5)]
    [InlineData(4, 5)]
    public void SC2_InitialPlacement_CountsTheArmiesOfThePoolOfTheActiveParticipant_AndOnlyTheirs(int participants, int pool)
    {
        var state = Deal(participants, seed: 3);
        var placing = state.ActiveSeat;

        var next = ApplyOk(state, WholePoolOnFirstCountry(state)).State;

        Assert.Equal(Stats(armies: pool), StatsOf(next, placing));
        Assert.All(next.Participants.Where(p => p.Seat != placing), p => Assert.Equal(ParticipantStats.Zero, p.Stats));
    }

    [Theory]
    [InlineData(2, 12)]
    [InlineData(3, 8)]
    [InlineData(4, 8)]
    public void SC2_InitialPlacement_AddsUpTheTwoRounds(int participants, int bothPools)
    {
        var state = FinishPlacementRound(FinishPlacementRound(Deal(participants, seed: 3)));

        Assert.Equal(GamePhase.Attack, state.Phase);
        Assert.All(state.Participants, p => Assert.Equal(Stats(armies: bothPools), p.Stats));
    }

    // ---- reinforcements ---------------------------------------------------------------------------------------------------

    [Fact]
    public void SC2_Reinforcements_CountEachArmyWhenItIsPlaced_AcrossSeveralCommands()
    {
        var country = SpreadCountries(10)[0];
        var state = ReinforcementOfSeatOne(SpreadCountries(10));
        Assert.Equal(5, state.Turn.PendingArmies);

        var afterTwo = ApplyOk(state, Reinforcing(1, (country, 2))).State;
        Assert.Equal(Stats(armies: 2), StatsOf(afterTwo, 1));

        var afterAll = ApplyOk(afterTwo, Reinforcing(1, (country, 3))).State;
        Assert.Equal(Stats(armies: 5), StatsOf(afterAll, 1));
        Assert.Equal(ParticipantStats.Zero, StatsOf(afterAll, 0)); // the other participant placed nothing
    }

    [Fact]
    public void SC2_Reinforcements_CountTheContinentBonusToo_Whole()
    {
        var state = ReinforcementOfSeatOne(ContinentCountries("oceania"));
        var pool = state.Turn.PendingArmies;
        Assert.True(state.Turn.ContinentPools.Count > 0); // a continent bonus is in the pool

        var placed = PlaceWholePool(state);

        Assert.Equal(Stats(armies: pool), StatsOf(placed, 1));
    }

    [Fact]
    public void SC2_ATrade_GrantsArmiesButCountsNone_TheyCountWhenTheyArePlaced_SC_c()
    {
        var country = SpreadCountries(10)[0];
        var hand = ReinforcementOfSeatOne(SpreadCountries(10));
        var state = WithHand(hand, 1, CardsOf(CardSymbol.Galeon, 3));

        var traded = ApplyOk(state, Trading(1, CardsOf(CardSymbol.Galeon, 3))).State;

        Assert.Equal(5 + 4, traded.Turn.PendingArmies); // the first trade is worth 4 armies, in the pool...
        Assert.Equal(ParticipantStats.Zero, StatsOf(traded, 1)); // ...and not a single one is placed yet

        var firstAction = ApplyOk(traded, Reinforcing(1, (country, 6))).State;
        Assert.Equal(Stats(armies: 6), StatsOf(firstAction, 1));

        var secondAction = ApplyOk(firstAction, Reinforcing(1, (country, 3))).State;
        Assert.Equal(Stats(armies: 9), StatsOf(secondAction, 1)); // the pool of 5 plus the 4 of the trade, once each
    }

    // ---- the card phase ------------------------------------------------------------------------------------------------------

    private static readonly GameState Board = InPlay(2, GamePhase.Attack, round: 2, activeSeat: 0);

    private static GameState Closing(int conquests, params string[] draw) => WithConquests(WithDeck(Board, draw), conquests);

    [Fact]
    public void SC2_ACardAwarded_IsOneCardEarned_AndThePremiumArmiesAreArmiesPlaced()
    {
        var foreign = OwnedBy(Board, 1)[0]; // not the participant's country: no premium
        var own = OwnedBy(Board, 0)[0]; // the participant's country: the card pays 2 armies at once

        var withoutPremium = ApplyOk(Closing(1, foreign), new EndTurn(0)).State;
        var withPremium = ApplyOk(Closing(1, own), new EndTurn(0)).State;

        Assert.Equal(Stats(cards: 1), StatsOf(withoutPremium, 0));
        Assert.Equal(Stats(armies: 2, cards: 1), StatsOf(withPremium, 0));
    }

    [Fact]
    public void SC2_NoCardDue_NothingIsEarned()
    {
        var closed = ApplyOk(Closing(0, OwnedBy(Board, 1)[0]), new EndTurn(0)).State;

        Assert.Equal(ParticipantStats.Zero, StatsOf(closed, 0));
    }

    [Fact]
    public void SC2_ThePremiumsOfSeveralCardsInHand_AreEachPlacedOnce_AndEarnNoCard()
    {
        var owned = OwnedBy(Board, 0);
        var state = WithConquests(WithHand(Board, 0, owned[0], owned[1]), 0); // two cards of own countries, no card due

        var closed = ApplyOk(state, new EndTurn(0)).State;

        Assert.Equal(Stats(armies: 4), StatsOf(closed, 0)); // 2 + 2
        Assert.Equal(ParticipantStats.Zero, StatsOf(closed, 1));
        Assert.All(HeldBy(closed, 0), card => Assert.True(card.BonusClaimed)); // each premium is paid once, so no counter can grow twice
    }

    // ---- conquest and elimination ---------------------------------------------------------------------------------------------

    [Fact]
    public void SC2_AConquest_CountsOneCountryConquered_ForTheAttackerOnly()
    {
        var conquered = Conquer(Arena(6, 1), "a", "c");

        Assert.Equal(Stats(conquered: 1), StatsOf(conquered, 0));
        Assert.Equal(ParticipantStats.Zero, StatsOf(conquered, 1));
    }

    [Fact]
    public void SC2_TheOccupationAfterAConquest_AndARegroup_AreNotPlacements()
    {
        var conquered = Conquer(Arena(6, 1), "a", "c");

        var occupied = ApplyOk(conquered, new MoveAfterConquest(0, 3), TinyBoard.Map).State;
        Assert.Equal(Stats(conquered: 1), StatsOf(occupied, 0)); // moving armies in changes no counter

        var regrouping = TinyInRegroup(("a", 5), ("b", 3));
        var regrouped = Moved(regrouping, TinyBoard.Map, Move("a", "b", 2));
        Assert.Equal(3 + 2, ArmiesIn(regrouped, "b")); // the move happened...
        Assert.Equal(ParticipantStats.Zero, StatsOf(regrouped, 0)); // ...and counted nothing
    }

    [Fact]
    public void SC2_ConqueringTheLastCountryOfARival_CountsTheConquestAndTheElimination_AndNoInheritedCardIsEarned()
    {
        var before = WithHand(WithHand(ThreeSeats(6, 1), 0, "a"), 1, "d", "e", "f");

        var conquered = Conquer(before, "a", "c");

        Assert.True(conquered.Participants[1].Eliminated);
        Assert.Equal(4, conquered.Participants[0].Cards.Count); // the hand of the eliminated rival came over...
        Assert.Equal(Stats(conquered: 1, eliminations: 1), StatsOf(conquered, 0)); // ...and is not a card earned
        Assert.Equal(ParticipantStats.Zero, StatsOf(conquered, 1));
        Assert.Equal(ParticipantStats.Zero, StatsOf(conquered, 2));
    }

    [Fact]
    public void SC2_TheConquestThatEndsTheGame_StillCountsInTheStatsOfTheWinner()
    {
        var won = Conquer(LastStand(6, 1), "a", "c");

        Assert.Equal(GamePhase.Finished, won.Phase);
        Assert.Equal(Stats(conquered: 1, eliminations: 1), StatsOf(won, 0));
    }

    [Fact]
    public void SCb_AConquestThatEliminatesARivalAndAwardsACard_RaisesConqueredEliminationsAndCards()
    {
        var state = WithDeck(ThreeSeats(6, 1), ["d"]); // card d belongs to seat 2: no premium for seat 0

        var conquered = Conquer(state, "a", "c");
        var occupied = ApplyOk(conquered, new MoveAfterConquest(0, 2), TinyBoard.Map).State;
        var closed = ApplyOk(occupied, new EndTurn(0), TinyBoard.Map).State;

        Assert.Equal(Stats(conquered: 1, eliminations: 1, cards: 1), StatsOf(closed, 0));
        Assert.Equal(["d"], HandIds(closed, 0));
    }
}
