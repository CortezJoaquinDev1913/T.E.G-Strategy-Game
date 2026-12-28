using System.Security.Cryptography;
using System.Text;
using Teg.Domain.Map;
using Teg.Domain.Rng;
using Teg.Domain.Rules;
using Teg.Domain.Setup;
using Teg.Domain.State;
using static Teg.Domain.Tests.Support.GameFixtures;

namespace Teg.Domain.Tests.ObjectiveRules;

/// <summary>
/// E9 / R§3, R§8: the secret objectives are drawn when a game is created, one each, without repeats, AFTER every draw the
/// creation already takes (ranking, deal, deck shuffle), so the ranking, the ownership and the deck of a seed stay exactly
/// what they were. The draw is one Fisher-Yates shuffle of the pool of the table (<see cref="Objectives.PoolFor"/>), handed out
/// in seat order. With FOUR participants the shuffle uses the game's seeded RNG (its state afterwards is the state of the game:
/// the deal of the four-participant seeds is pinned by goldens captured before two and three got objectives). With TWO or
/// THREE it uses a generator of its own, <c>seed ^ ObjectiveSalt</c>, so the game's RNG ends right after the deck shuffle, as it
/// always did. A drawn objective that the participant's dealt countries already fulfil is skipped (R§8: "se sortea otro"). The
/// drawing logic is the pure function <see cref="Objectives.Assign"/>, so these tests can force any draw sequence and any holdings.
/// </summary>
public sealed class ObjectiveAssignmentTests
{
    private static readonly MapDefinition Map = RealMap;

    private static readonly PlayerColor[] Table = [PlayerColor.Azul, PlayerColor.Rojo, PlayerColor.Negro, PlayerColor.Amarillo];

    // ---- helpers --------------------------------------------------------------------------------------

    private static int NumberOf(Objective objective) => objective switch
    {
        Objective.Occupation occupation => occupation.Number,
        Objective.Destruction destruction => destruction.Number,
        _ => throw new InvalidOperationException($"{objective} has no number."),
    };

    private static IReadOnlySet<string>[] Nobody(int seats = 4) =>
        Enumerable.Range(0, seats).Select(_ => (IReadOnlySet<string>)new HashSet<string>()).ToArray();

    private static HashSet<string> EveryCountry() => Map.Territories.Select(t => t.Id).ToHashSet();

    /// <summary>The countries of the first clauses of objective 1: Africa, 5 of North America and 4 of Europe (R§8).</summary>
    private static HashSet<string> HoldingsOfObjective1() =>
        Map.Continents.Single(c => c.Id == "africa").TerritoryIds
            .Concat(Map.Continents.Single(c => c.Id == "america-del-norte").TerritoryIds.Take(5))
            .Concat(Map.Continents.Single(c => c.Id == "europa").TerritoryIds.Take(4))
            .ToHashSet();

    private static int[] Numbers(IReadOnlyList<Objective> objectives) => objectives.Select(NumberOf).ToArray();

    private static IReadOnlySet<string>[] OwnedBySeat(GameState state) =>
        state.Participants
            .Select(p => (IReadOnlySet<string>)state.Territories.Where(t => t.Owner == p.Seat).Select(t => t.Id).ToHashSet())
            .ToArray();

    /// <summary>
    /// What creation did BEFORE the objectives existed, replayed from the seed the way R§3 states it: one die per participant
    /// (ties re-rolled), the shuffled countries dealt in rank order, then the shuffled deck. The generator ends where the
    /// objective draw has to start.
    /// </summary>
    private sealed record ReplayedCreation(int[] Ranking, Dictionary<string, int> Owners, string[] Deck, SeededRng Rng);

    private static ReplayedCreation ReplayDealAndDeck(int participants, long seed)
    {
        var rng = new SeededRng(seed);
        var ranking = InitialRanking.Determine(participants, rng.RollDie).ToArray();
        var shuffled = Map.Territories.Select(t => t.Id).ToArray();
        rng.Shuffle(shuffled);
        var owners = shuffled
            .Select((id, position) => (Id: id, Owner: ranking[position % ranking.Length]))
            .ToDictionary(deal => deal.Id, deal => deal.Owner);
        var deck = Map.Territories.Select(t => t.Id).ToArray();
        rng.Shuffle(deck);

        return new ReplayedCreation(ranking, owners, deck, rng);
    }

    // ---- the pure function: the next drawn objective goes to each seat --------------------------------------

    [Theory]
    [InlineData(3, 8, 5, 1)]
    [InlineData(9, 2, 7, 4)]
    [InlineData(6, 1, 2, 3)]
    public void R8_Assign_GivesEachSeatTheNextDrawnObjective_InSeatOrder(int first, int second, int third, int fourth)
    {
        var assigned = Objectives.Assign(Table, Nobody(), [first, second, third, fourth, 15, 14], Map);

        Assert.Equal([first, second, third, fourth], Numbers(assigned));
        Assert.All(assigned, objective => Assert.IsType<Objective.Occupation>(objective));
    }

    [Fact]
    public void R8_Assign_ReturnsOneObjectivePerSeat_TheOnesOfTheCatalogue()
    {
        // The destruction objectives drawn here name a colour that is played and is not the participant's own, so they
        // stay as drawn (what happens otherwise is the business of the destruction tests).
        var assigned = Objectives.Assign(Table, Nobody(), [11, 3, 10, 7], Map);

        Assert.Equal(4, assigned.Count);
        Assert.Equal(new Objective.Destruction(11, PlayerColor.Rojo), assigned[0]); // seat 0 is azul, rojo is seat 1
        Assert.Equal(new Objective.Occupation(3), assigned[1]);
        Assert.Equal(new Objective.Destruction(10, PlayerColor.Azul), assigned[2]); // seat 2 is negro, azul is seat 0
        Assert.Equal(new Objective.Occupation(7), assigned[3]);
    }

    // ---- redraw: an objective already fulfilled at the deal is skipped ----------------------------------------

    [Fact]
    public void R8_Assign_AnObjectiveAlreadyFulfilledByTheSeatsCountries_IsRedrawn_TheNextCandidateIsTaken()
    {
        IReadOnlySet<string>[] owned = [HoldingsOfObjective1(), new HashSet<string>(), new HashSet<string>(), new HashSet<string>()];

        var assigned = Objectives.Assign(Table, owned, [1, 5, 9, 3, 7], Map);

        // Seat 0 would have drawn objective 1, which its own countries fulfil: it takes the next candidate (5), and
        // nobody gets 1 (the rejected objective is out of the draw).
        Assert.Equal([5, 9, 3, 7], Numbers(assigned));
    }

    [Fact]
    public void R8_Assign_EachSeatIsJudgedByItsOwnCountries_NotByAnotherSeatsHoldings()
    {
        IReadOnlySet<string>[] objective1OnSeat2 = [new HashSet<string>(), new HashSet<string>(), HoldingsOfObjective1(), new HashSet<string>()];
        IReadOnlySet<string>[] objective1OnSeat3 = [new HashSet<string>(), new HashSet<string>(), new HashSet<string>(), HoldingsOfObjective1()];
        int[] draws = [4, 6, 1, 3, 7];

        // Seat 2 holds objective 1's countries and draws 1 third: redrawn, it takes 3, and seat 3 gets 7.
        Assert.Equal([4, 6, 3, 7], Numbers(Objectives.Assign(Table, objective1OnSeat2, draws, Map)));

        // Seat 3 holds them instead: seat 2 draws 1 and keeps it (its own countries do not fulfil it); seat 3 draws 3.
        Assert.Equal([4, 6, 1, 3], Numbers(Objectives.Assign(Table, objective1OnSeat3, draws, Map)));
    }

    [Fact]
    public void R8_Assign_SeveralFulfilledObjectivesInARow_AreAllSkipped()
    {
        // Seat 0 owns every country: it fulfils each occupation objective, so it skips 1, 2 and 3 and takes the first
        // destruction objective that follows (negro is played by seat 2, so the target stays as drawn).
        IReadOnlySet<string>[] owned = [EveryCountry(), new HashSet<string>(), new HashSet<string>(), new HashSet<string>()];

        var assigned = Objectives.Assign(Table, owned, [1, 2, 3, 12, 5, 6, 7, 8], Map);

        Assert.Equal([12, 5, 6, 7], Numbers(assigned));
        Assert.IsType<Objective.Destruction>(assigned[0]);
    }

    [Fact]
    public void R8_Assign_ADestructionObjectiveIsNeverJudgedFulfilledByTheCountries()
    {
        IReadOnlySet<string>[] owned = [EveryCountry(), EveryCountry(), EveryCountry(), EveryCountry()];

        var assigned = Objectives.Assign(Table, owned, [10, 11, 12, 13], Map);

        Assert.Equal([10, 11, 12, 13], Numbers(assigned)); // nothing was skipped
    }

    // ---- never repeated, and the draw can run out ----------------------------------------------------------------

    [Fact]
    public void R8_Assign_NeverRepeatsAnObjective_ANumberDrawnTwiceIsSkipped()
    {
        var assigned = Objectives.Assign(Table, Nobody(), [3, 3, 5, 3, 8, 8, 1, 2], Map);

        Assert.Equal([3, 5, 8, 1], Numbers(assigned));
    }

    [Fact]
    public void R8_Assign_WithTooFewCandidates_ForTheSeats_IsAnError()
    {
        Assert.Throws<InvalidOperationException>(() => Objectives.Assign(Table, Nobody(), [1, 2, 3], Map));
        Assert.Throws<InvalidOperationException>(() => Objectives.Assign(Table, Nobody(), [1, 2, 2, 1], Map));
    }

    // ---- the draw: one shuffle of the fifteen numbers --------------------------------------------------------------

    [Fact]
    public void R8_TheDrawSequence_IsAPermutationOfOneToFifteen()
    {
        var sequence = Objectives.DrawSequence(new SeededRng(7), Objectives.PoolFor(4));

        Assert.Equal(Enumerable.Range(1, 15), sequence.Order());
        Assert.Equal(15, sequence.Distinct().Count());
    }

    [Theory]
    [InlineData(1L)]
    [InlineData(42L)]
    [InlineData(-9L)]
    public void R8_TheDrawSequence_IsTheFisherYatesShuffleOfTheFifteenNumbers_AndConsumesExactlyThoseDraws(long seed)
    {
        var oracle = new SeededRng(seed);
        var expected = Enumerable.Range(1, 15).ToArray();
        oracle.Shuffle(expected);

        var rng = new SeededRng(seed);
        var sequence = Objectives.DrawSequence(rng, Objectives.PoolFor(4));

        Assert.Equal(expected, sequence);
        Assert.Equal(oracle.State, rng.State);
        Assert.True(rng.Draws >= 14, $"A shuffle of 15 takes 14 draws at least, took {rng.Draws}.");
    }

    [Fact]
    public void R8_TheDrawSequence_DependsOnTheSeed_AndEveryObjectiveCanComeFirst()
    {
        var pool = Objectives.PoolFor(4);
        var first = Enumerable.Range(0, 600).Select(seed => Objectives.DrawSequence(new SeededRng(seed), pool)[0]).ToArray();

        Assert.Equal(Enumerable.Range(1, 15), first.Distinct().Order()); // all fifteen led a draw at some seed
        Assert.NotEqual(
            Objectives.DrawSequence(new SeededRng(1), pool),
            Objectives.DrawSequence(new SeededRng(2), pool));
        Assert.Equal(
            Objectives.DrawSequence(new SeededRng(5), pool),
            Objectives.DrawSequence(new SeededRng(5), pool));
    }

    // ---- creation of a game ----------------------------------------------------------------------------------------

    [Fact]
    public void R8_Create_WithFourParticipants_GivesEachOneADistinctSecretObjective()
    {
        var state = Deal(4, seed: 11);

        var numbers = state.Participants.Select(p => NumberOf(p.Objective)).ToArray();

        Assert.All(state.Participants, p => Assert.NotEqual(Objective.None, p.Objective));
        Assert.Equal(4, numbers.Distinct().Count());
        Assert.All(numbers, number => Assert.InRange(number, 1, 15));
    }

    [Fact]
    public void R8_Create_TheObjectivesAreTheFirstFourOfTheSeededDraw_AfterTheDealAndTheDeck()
    {
        for (var seed = 1L; seed <= 60; seed++)
        {
            var replay = ReplayDealAndDeck(4, seed);
            var sequence = Enumerable.Range(1, 15).ToArray();
            replay.Rng.Shuffle(sequence); // the very next draws of the generator after the deal and the deck

            var state = Deal(4, seed);

            var expected = Objectives.Assign(Table, OwnedBySeat(state), sequence, Map);
            Assert.Equal(expected, state.Participants.Select(p => p.Objective).ToArray());
            Assert.Equal(sequence.Take(4), state.Participants.Select(p => NumberOf(p.Objective))); // nobody needed a redraw
            Assert.Equal(replay.Rng.State, state.Rng); // the state carries the generator AFTER the objective draw
        }
    }

    [Fact]
    public void R8_Create_TheRankingOwnershipAndDeckOfASeed_AreIdenticalToBeforeTheObjectivesExisted()
    {
        for (var seed = 1L; seed <= 60; seed++)
        {
            var replay = ReplayDealAndDeck(4, seed);

            var state = Deal(4, seed);

            Assert.Equal(replay.Ranking, state.Ranking.ToArray());
            Assert.Equal(
                Map.Territories.Select(t => (t.Id, Owner: replay.Owners[t.Id])).ToArray(),
                state.Territories.Select(t => (t.Id, t.Owner)).ToArray());
            Assert.Equal(replay.Deck, state.Deck.Draw.ToArray());
        }
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    public void OD1_Create_WithTwoOrThreeParticipants_EverybodyHasASecretObjective_AndTheGamesRngTakesNoExtraDraw(int participants)
    {
        for (var seed = 1L; seed <= 40; seed++)
        {
            var replay = ReplayDealAndDeck(participants, seed);

            var state = Deal(participants, seed);

            Assert.Equal(participants, state.Participants.Count);
            Assert.All(state.Participants, p => Assert.NotEqual(Objective.None, p.Objective));
            Assert.Equal(replay.Rng.State, state.Rng); // the generator ends right after the deck shuffle
        }
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    public void OD3_Create_WithTwoOrThreeParticipants_TheObjectivesAreTheFirstOfTheShuffleOfThePool_DrawnWithTheDerivedGenerator(int participants)
    {
        var redraws = 0;

        for (var seed = 1L; seed <= 300; seed++)
        {
            var state = Deal(participants, seed);
            var sequence = Objectives.DrawSequence(new SeededRng(seed ^ Objectives.ObjectiveSalt), Objectives.PoolFor(participants));

            var expected = Objectives.Assign(Table[..participants], OwnedBySeat(state), sequence, Map);

            Assert.Equal(expected, state.Participants.Select(p => p.Objective).ToArray());
            redraws += sequence.Take(participants).SequenceEqual(state.Participants.Select(p => NumberOf(p.Objective))) ? 0 : 1;
        }

        // OD-e is exercised: with two participants (25 countries each) some seed redraws an objective already fulfilled at the deal.
        // With three (about 17 each) it practically never happens, so only the equality above is asserted.
        Assert.True(participants == 3 || redraws > 0, "Some seed must have redrawn an objective that the dealt countries already fulfil.");
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    public void ODe_Create_WithTwoOrThreeParticipants_NoObjectiveIsFulfilledAtTheDeal_AndTheSkippedOnesAreDealtToNobody(int participants)
    {
        for (var seed = 0L; seed < 300; seed++)
        {
            var state = Deal(participants, seed);
            var owned = OwnedBySeat(state);
            var numbers = state.Participants.Select(p => NumberOf(p.Objective)).ToArray();

            Assert.Equal(participants, numbers.Distinct().Count());
            foreach (var participant in state.Participants)
            {
                Assert.False(
                    Objectives.IsFulfilled(participant.Objective, owned[participant.Seat], Map),
                    $"{participants}p seed {seed}: seat {participant.Seat} was dealt {participant.Objective}, which its countries already fulfil.");
            }
        }
    }

    [Fact]
    public void OD4_Create_WithThreeParticipants_ADestructionObjectiveOfAnUnplayedColour_AimsAtThePlayerToTheRight()
    {
        // Table: azul (seat 0), rojo (seat 1), negro (seat 2). Objectives 13 to 15 name amarillo, verde and magenta: nobody plays them.
        var aimedAtTheRight = 0;

        for (var seed = 0L; seed < 300; seed++)
        {
            var state = Deal(3, seed);

            foreach (var participant in state.Participants.Where(p => p.Objective is Objective.Destruction { Number: >= 13 }))
            {
                var right = state.Participants[(participant.Seat + 2) % 3];

                Assert.Equal(right.Color, ((Objective.Destruction)participant.Objective).Target);
                aimedAtTheRight++;
            }
        }

        Assert.True(aimedAtTheRight > 0, "No unplayed destruction objective was dealt over 300 seeds.");
    }

    // ---- goldens: captured from the code BEFORE two and three participants got objectives -----------------------------------

    private static string DeckFingerprint(GameState state) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join(",", state.Deck.Draw)))).Substring(0, 16);

    private static string Describe(Objective objective) => objective switch
    {
        Objective.Occupation occupation => $"O{occupation.Number}",
        Objective.Destruction destruction => $"D{destruction.Number}:{destruction.Target}",
        _ => objective.ToString(),
    };

    private static void AssertTheDealOf(GameState state, string ranking, string owners, string deck)
    {
        Assert.Equal(ranking, string.Concat(state.Ranking));
        Assert.Equal(owners, string.Concat(state.Territories.Select(t => t.Owner)));
        Assert.Equal(deck, DeckFingerprint(state));
    }

    [Theory]
    [InlineData(2, 1L, "01", "10001010111011110010000011010110011100001011011001", "48AB65FA7D061D71", 100L)]
    [InlineData(2, 7L, "01", "11011000001001010010101100010010110101111101001101", "5F5AE33C825AA929", 100L)]
    [InlineData(2, 42L, "01", "00010101011010110110011001100011110001101010100101", "3492940856911E85", 104L)]
    [InlineData(2, 2026L, "10", "00100101101101101110011001001111010011001010001010", "6C31B3F67A5935DA", 100L)]
    [InlineData(2, 99991L, "10", "11101110110101000001010111001110111001000100010010", "77E3C8F87C80A541", 106L)]
    [InlineData(3, 1L, "012", "22100000211011012202001100221222212101122110020011", "065AC1FBF0C16767", 101L)]
    [InlineData(3, 7L, "021", "02202210001201111210221022121211020122210021000010", "0DACA44E64ABA04D", 103L)]
    [InlineData(3, 42L, "102", "21111120211102212200202022002020220100100011120111", "9581BB47B062BCFF", 103L)]
    [InlineData(3, 2026L, "120", "11101012212002100111020010212122022221000220211021", "9C502C4A625D4278", 101L)]
    [InlineData(3, 99991L, "201", "02100101011012201020010121102012022101212221002222", "1C6B4BDAA5139A5E", 103L)]
    public void OD3_Golden_TheRankingTheCountriesTheDeckAndTheRngOfTwoAndThreeParticipants_AreWhatTheyWereBeforeTheyHadObjectives(
        int participants,
        long seed,
        string ranking,
        string owners,
        string deck,
        long draws)
    {
        var state = Deal(participants, seed);

        AssertTheDealOf(state, ranking, owners, deck);
        Assert.Equal(new RngState(seed, draws), state.Rng); // no draw of the game's generator went to the objectives
    }

    [Theory]
    [InlineData(1L, "0312", "32330303110022111313020020201212101232330211033032", "9D6E4F088471ECF4", 118L, "D12:Negro;O6;O4;O3")]
    [InlineData(7L, "0312", "21210202321133033001033103200021301332231032120211", "5418B786E4FB4CB4", 120L, "O5;O7;D11:Rojo;D14:Negro")]
    [InlineData(42L, "0132", "32013102000301112131321310102203220323201021103233", "8B5289BE1518B9D5", 120L, "O4;O2;D10:Azul;O3")]
    [InlineData(2026L, "1203", "03033130110203120313223322112132210110032213001022", "FBFC0EAAF559F644", 116L, "D11:Rojo;D12:Negro;O9;O7")]
    [InlineData(99991L, "3210", "00103322300210111111232132200122203003233223131330", "27D945B3B7B3E52E", 122L, "D13:Amarillo;O6;O7;D11:Rojo")]
    public void OD3_ODc_Golden_FourParticipants_TheDealTheObjectivesAndTheRngStateAreWhatTheyAlwaysWere(
        long seed,
        string ranking,
        string owners,
        string deck,
        long draws,
        string objectives)
    {
        var state = Deal(4, seed);

        AssertTheDealOf(state, ranking, owners, deck);
        Assert.Equal(objectives, string.Join(";", state.Participants.Select(p => Describe(p.Objective))));
        Assert.Equal(new RngState(seed, draws), state.Rng);
    }

    [Fact]
    public void R8_AParticipantBuiltByHand_HasNoObjective_SoOlderFixturesKeepTheirMeaning()
    {
        var participant = new Participant(0, "Ana", ParticipantKind.Human, PlayerColor.Azul);

        Assert.Equal(Objective.None, participant.Objective);
        Assert.Equal(participant, participant with { Objective = Objective.None });
        Assert.NotEqual(participant, participant with { Objective = new Objective.Occupation(1) });
    }

    // ---- over many seeds ----------------------------------------------------------------------------------------------

    [Fact]
    public void R8_Create_OverManySeeds_ObjectivesAreDistinctPerGame_AndNoneIsFulfilledAtTheDeal()
    {
        var seen = new HashSet<int>();

        for (var seed = 0L; seed < 400; seed++)
        {
            var state = Deal(4, seed);
            var owned = OwnedBySeat(state);

            var numbers = state.Participants.Select(p => NumberOf(p.Objective)).ToArray();
            Assert.Equal(4, numbers.Distinct().Count());
            foreach (var participant in state.Participants)
            {
                Assert.False(
                    Objectives.IsFulfilled(participant.Objective, owned[participant.Seat], Map),
                    $"seed {seed}: seat {participant.Seat} was dealt {participant.Objective}, which its countries already fulfil.");
                seen.Add(NumberOf(participant.Objective));
            }
        }

        Assert.Equal(Enumerable.Range(1, 15), seen.Order()); // not vacuous: every objective is dealt at some seed
    }

    [Fact]
    public void E10_TheSameSeedGivesTheSameObjectives_ADifferentSeedCanGiveOthers()
    {
        var first = Deal(4, seed: 20260101).Participants.Select(p => p.Objective).ToArray();
        var again = Deal(4, seed: 20260101).Participants.Select(p => p.Objective).ToArray();
        var other = Deal(4, seed: 20260102).Participants.Select(p => p.Objective).ToArray();

        Assert.Equal(first, again);
        Assert.NotEqual(first, other);
    }
}
