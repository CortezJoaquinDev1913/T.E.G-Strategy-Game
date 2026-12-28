using Teg.Domain.Rng;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Domain.Tests.Support.GameFixtures;

namespace Teg.Domain.Tests.ObjectiveRules;

/// <summary>
/// OD1-OD4 / R§3, R§8: the secret missions are dealt in EVERY game, from a pool that depends on the number of participants:
/// two play with the occupation missions only (1 to 9 without #6, the one that is a trap with two players: 8 missions),
/// three with the fifteen minus #6 (14), four with the fifteen as always. The pool is shuffled with a seeded generator into a
/// draw sequence (<see cref="Objectives.DrawSequence"/>): the same Fisher-Yates shuffle the four-participant game has always
/// done, so its deal does not move. With two or three participants the shuffle uses its OWN generator, derived from the seed
/// (<see cref="Objectives.ObjectiveSalt"/>), so the dice and the deck of a seed stay what they were.
/// </summary>
public sealed class ObjectivePoolTests
{
    private static readonly PlayerColor[] Table = [PlayerColor.Azul, PlayerColor.Rojo, PlayerColor.Negro, PlayerColor.Amarillo];

    private static int NumberOf(Objective objective) => objective switch
    {
        Objective.Occupation occupation => occupation.Number,
        Objective.Destruction destruction => destruction.Number,
        _ => throw new InvalidOperationException($"{objective} has no number."),
    };

    // ---- the pools --------------------------------------------------------------------------------------------------

    [Fact]
    public void OD2_TheTwoParticipantsPool_IsTheOccupationMissionsWithoutTheSixth()
    {
        Assert.Equal([1, 2, 3, 4, 5, 7, 8, 9], Objectives.PoolFor(2));
    }

    [Fact]
    public void OD2_TheThreeParticipantsPool_IsTheFifteenWithoutTheSixth()
    {
        Assert.Equal([1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15], Objectives.PoolFor(3));
        Assert.Equal(14, Objectives.PoolFor(3).Count);
    }

    [Fact]
    public void OD2_TheFourParticipantsPool_IsAllFifteen_InOrder()
    {
        Assert.Equal(Enumerable.Range(1, 15), Objectives.PoolFor(4));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(5)]
    public void OD2_AGameHasTwoToFourParticipants_ThePoolOfAnyOtherCountIsAnError(int participants)
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => Objectives.PoolFor(participants));
    }

    // ---- the draw sequence of a pool ----------------------------------------------------------------------------------

    [Theory]
    [InlineData(2, 5L)]
    [InlineData(3, 5L)]
    [InlineData(4, 5L)]
    [InlineData(2, -77L)]
    public void OD2_TheDrawSequence_IsAPermutationOfThePool_TheFisherYatesShuffleOfIt(int participants, long seed)
    {
        var pool = Objectives.PoolFor(participants);
        var oracle = new SeededRng(seed);
        var expected = pool.ToArray();
        oracle.Shuffle(expected);

        var rng = new SeededRng(seed);
        var sequence = Objectives.DrawSequence(rng, pool);

        Assert.Equal(expected, sequence);
        Assert.Equal(pool.Order(), sequence.Order());
        Assert.Equal(oracle.State, rng.State); // consumed exactly the draws of the shuffle
    }

    [Fact]
    public void OD2_TheDrawSequence_IsDeterministicBySeed_AndDoesNotTouchThePoolItWasGiven()
    {
        var pool = Objectives.PoolFor(3);
        var snapshot = pool.ToArray();

        var first = Objectives.DrawSequence(new SeededRng(11), pool);

        Assert.Equal(first, Objectives.DrawSequence(new SeededRng(11), pool));
        Assert.NotEqual(first, Objectives.DrawSequence(new SeededRng(12), pool));
        Assert.Equal(snapshot, pool);
        Assert.Equal(Objectives.PoolFor(3), pool); // the pool of the catalogue was not shuffled in place
    }

    [Fact]
    public void OD3_TheFourParticipantsSequence_IsTheShuffleOfOneToFifteenThatTheGameAlwaysDrew()
    {
        for (var seed = 0L; seed < 50; seed++)
        {
            var legacy = Enumerable.Range(1, 15).ToArray();
            new SeededRng(seed).Shuffle(legacy);

            Assert.Equal(legacy, Objectives.DrawSequence(new SeededRng(seed), Objectives.PoolFor(4)));
        }
    }

    // ---- the common objective (moved from the victory rules) -------------------------------------------------------------

    [Theory]
    [InlineData(2, 50)]
    [InlineData(3, 50)]
    [InlineData(4, 30)]
    public void E9_TheCommonObjective_IsThirtyCountriesWithFourParticipants_AndTheWholeBoardWithFewer(int participants, int countries)
    {
        var state = InPlay(participants, GamePhase.Attack, round: 2, activeSeat: 0);

        Assert.Equal(countries, Objectives.CommonObjectiveCountries(state));
    }

    [Fact]
    public void E9_TheCommonObjective_DependsOnTheTable_NotOnHowManyAreStillAlive()
    {
        var state = InPlay(3, GamePhase.Attack, round: 2, activeSeat: 0, eliminated: [2]);

        Assert.Equal(50, Objectives.CommonObjectiveCountries(state));
    }

    // ---- OD-a / OD-b: what a created game deals ----------------------------------------------------------------------------

    [Fact]
    public void ODa_TwoParticipants_EveryObjectiveIsAnOccupationMissionOfTheNine_NeverTheSixth_Distinct_OverTwoHundredSeeds()
    {
        var seen = new HashSet<int>();

        for (var seed = 0L; seed < 200; seed++)
        {
            var state = Deal(2, seed);

            var numbers = state.Participants.Select(p => NumberOf(p.Objective)).ToArray();
            Assert.All(state.Participants, p => Assert.IsType<Objective.Occupation>(p.Objective));
            Assert.All(numbers, number => Assert.Contains(number, Objectives.PoolFor(2)));
            Assert.DoesNotContain(6, numbers);
            Assert.Equal(2, numbers.Distinct().Count());
            seen.UnionWith(numbers);
        }

        Assert.Equal(Objectives.PoolFor(2).Order(), seen.Order()); // not vacuous: each of the eight is dealt at some seed
    }

    [Fact]
    public void ODb_ThreeParticipants_EveryObjectiveIsInThePool_NeverTheSixth_Distinct_AndADestructionTargetIsAPlayedColourThatIsNotOwn()
    {
        var seen = new HashSet<int>();
        var retargeted = 0;
        PlayerColor[] played = Table[..3];

        for (var seed = 0L; seed < 200; seed++)
        {
            var state = Deal(3, seed);

            var numbers = state.Participants.Select(p => NumberOf(p.Objective)).ToArray();
            Assert.All(numbers, number => Assert.Contains(number, Objectives.PoolFor(3)));
            Assert.DoesNotContain(6, numbers);
            Assert.Equal(3, numbers.Distinct().Count());
            seen.UnionWith(numbers);

            foreach (var participant in state.Participants.Where(p => p.Objective is Objective.Destruction))
            {
                var destruction = (Objective.Destruction)participant.Objective;
                Assert.Contains(destruction.Target, played);
                Assert.NotEqual(participant.Color, destruction.Target);
                retargeted += Objectives.Catalogue.OfType<Objective.Destruction>().Single(d => d.Number == destruction.Number).Target != destruction.Target ? 1 : 0;
            }
        }

        Assert.Equal(Objectives.PoolFor(3).Order(), seen.Order()); // every mission of the pool is dealt at some seed
        Assert.True(retargeted > 0, "Some destruction objective must have aimed at the player to the right."); // OD4 was exercised
    }
}
