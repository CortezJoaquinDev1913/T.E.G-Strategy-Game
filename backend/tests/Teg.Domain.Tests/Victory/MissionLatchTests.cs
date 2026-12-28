using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Domain.Tests.Support.GameFixtures;
using static Teg.Domain.Tests.Support.MissionFixtures;
using static Teg.Domain.Tests.Support.VictoryFixtures;

namespace Teg.Domain.Tests.VictoryRules;

/// <summary>
/// MD1-MD9, R§8: fulfilling the secret objective LATCHES it. The conquest that completes it records the round in the participant
/// (silently: a private event, no announcement), never ends the game by itself, and a human gets a decision to answer once the
/// occupation of the conquered country is settled. The latch is for good: it is never asked again and it survives losing countries.
/// </summary>
public sealed class MissionLatchTests
{
    // ---- the latch (MD-a) ------------------------------------------------------------------------------------------------------------

    [Fact]
    public void MDa_AHumanWhoCompletesTheirMission_IsLatchedWithTheRound_AndTheGameGoesOn()
    {
        var before = OneConquestShort();
        Assert.False(Objectives.IsFulfilled(Mission, Owned(before, 0), RealMap));
        Assert.False(before.Participants[0].MissionFulfilled);

        var transition = Capture(before, Origin, Prey);
        var state = transition.State;

        Assert.True(Objectives.IsFulfilled(Mission, Owned(state, 0), RealMap));
        Assert.Equal((int?)before.Round, state.Participants[0].MissionFulfilledRound);
        Assert.True(state.Participants[0].MissionFulfilled);
        Assert.Equal(new MissionFulfilled(0, before.Round), transition.Events.OfType<MissionFulfilled>().Single());
        Assert.True(state.Turn.MissionDecisionPending);
        Assert.Equal(GamePhase.Attack, state.Phase);
        Assert.Null(state.Winner);
        Assert.Null(state.WinReason);
        Assert.DoesNotContain(transition.Events, e => e is GameWon);
    }

    [Fact]
    public void MDa_TheLatchIsTheOnlyTraceInTheEvents_ItComesAfterTheConquest()
    {
        var transition = Capture(OneConquestShort(), Origin, Prey);

        Assert.Equal(
            [typeof(AttackResolved), typeof(TerritoryConquered), typeof(MissionFulfilled)],
            transition.Events.Select(e => e.GetType()).ToArray());
    }

    [Fact]
    public void MDa_TheOtherParticipantsAreNotLatched()
    {
        var state = Capture(OneConquestShort(), Origin, Prey).State;

        Assert.All(state.Participants.Where(p => p.Seat != 0), p => Assert.False(p.MissionFulfilled));
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    public void MDa_ItWorksAtEveryTableSize(int participants)
    {
        var state = Capture(OneConquestShort(participants), Origin, Prey).State;

        Assert.True(state.Participants[0].MissionFulfilled);
        Assert.True(state.Turn.MissionDecisionPending);
        Assert.Equal(GamePhase.Attack, state.Phase);
    }

    [Fact]
    public void MDa_AConquestThatDoesNotCompleteTheMission_LatchesNothing()
    {
        // One country short of the mission: seat 0 lacks a second South American country as well.
        var short2 = OneConquestShort();
        var missing = ContinentOf("america-del-sur").First();
        short2 = short2 with
        {
            Territories = short2.Territories.Select(t => t.Id == missing ? t with { Owner = 1 } : t).ToValueArray(),
        };

        var transition = Capture(short2, Origin, Prey);

        Assert.False(Objectives.IsFulfilled(Mission, Owned(transition.State, 0), RealMap));
        Assert.False(transition.State.Participants[0].MissionFulfilled);
        Assert.False(transition.State.Turn.MissionDecisionPending);
        Assert.DoesNotContain(transition.Events, e => e is MissionFulfilled);
    }

    // ---- the pending occupation comes first (MD-g, design order) --------------------------------------------------------------------

    [Fact]
    public void MDg_TheConquestLeavesBothPending_ButBeforeTheOccupationOnlyTheOccupationIsLegal()
    {
        var fulfilled = JustFulfilled(OneConquestShort());

        Assert.NotNull(fulfilled.Turn.PendingConquest);
        Assert.True(fulfilled.Turn.MissionDecisionPending);

        var moves = LegalMoves.For(fulfilled, RealMap);
        Assert.NotNull(moves.Occupation);
        Assert.False(moves.MissionDecision);

        foreach (var command in new GameCommand[]
                 {
                     new DecideAfterMission(0, true),
                     new DecideAfterMission(0, false),
                     new Attack(0, Origin, SecondPrey),
                     new EndTurn(0),
                     new StartRegroup(0),
                 })
        {
            var refused = GameEngine.Apply(fulfilled, command, RealMap);
            Assert.False(refused.IsSuccess, $"{command} was accepted with the occupation pending.");
            Assert.Equal(RuleViolations.ConquestPending, refused.Error.Code);
        }
    }

    [Fact]
    public void MDg_TheDecisionOpensOnlyAfterTheOccupation_WhichLeavesItPending()
    {
        var fulfilled = JustFulfilled(OneConquestShort());

        var occupied = ApplyOk(fulfilled, new MoveAfterConquest(0, 2));

        Assert.Null(occupied.State.Turn.PendingConquest);
        Assert.True(occupied.State.Turn.MissionDecisionPending);
        Assert.Equal(GamePhase.Attack, occupied.State.Phase);
        Assert.Equal([typeof(ArmiesMovedAfterConquest)], occupied.Events.Select(e => e.GetType()).ToArray());

        var moves = LegalMoves.For(occupied.State, RealMap);
        Assert.Null(moves.Occupation);
        Assert.True(moves.MissionDecision);
    }

    // ---- never asked twice (MD5, MD-e) ------------------------------------------------------------------------------------------------

    [Fact]
    public void MD5_AParticipantAlreadyLatched_IsNeverPromptedAgain_EvenWhenTheMissionIsStillTrue()
    {
        // Seat 0 was latched in round 1 and still owns what the mission asks: a new conquest that holds it true raises nothing.
        var before = OneConquestShort();
        before = before with
        {
            Participants = before.Participants
                .Select(p => p.Seat == 0 ? p with { MissionFulfilledRound = 1 } : p)
                .ToValueArray(),
        };

        var transition = Capture(before, Origin, Prey);

        Assert.True(Objectives.IsFulfilled(Mission, Owned(transition.State, 0), RealMap));
        Assert.Equal((int?)1, transition.State.Participants[0].MissionFulfilledRound); // the round of the FIRST time
        Assert.False(transition.State.Turn.MissionDecisionPending);
        Assert.DoesNotContain(transition.Events, e => e is MissionFulfilled);
        Assert.Null(transition.State.Winner);
    }

    [Fact]
    public void MDe_AfterKeepingOnPlaying_TheNextConquestDoesNotAskAgain()
    {
        var deciding = Deciding();
        var kept = ApplyOk(deciding, new DecideAfterMission(0, true)).State;
        var round = kept.Participants[0].MissionFulfilledRound;

        // Seat 0 conquers on: Prey is theirs now; take the next country of seat 1 that borders Origin.
        var next = kept with
        {
            Territories = kept.Territories.Select(t => t.Id == SecondPrey ? t with { Owner = 1, Armies = 1 } : t).ToValueArray(),
        };
        var again = Capture(next, Origin, SecondPrey);

        Assert.False(again.State.Turn.MissionDecisionPending);
        Assert.DoesNotContain(again.Events, e => e is MissionFulfilled);
        Assert.Equal(round, again.State.Participants[0].MissionFulfilledRound);
    }

    // ---- the latch survives (MD6, MD-f, MD-k) ----------------------------------------------------------------------------------------

    [Fact]
    public void MD6_TheLatchSurvivesLosingTheCountriesThatFulfilledIt()
    {
        // Seat 0 is latched; seat 1 (active) takes Prey, a country of the mission, from seat 0.
        List<(string Id, int Owner, int Armies)> held = [Holds(1, Origin, armies: 6), Holds(0, Prey)];
        held.AddRange(HoldsAll(0, ContinentOf("asia").Where(id => id != Origin && id != Prey)));
        held.AddRange(HoldsAll(0, ContinentOf("america-del-sur").Take(2)));
        var before = WithObjectives(Table(4, 1, [0, 2, 3], held), (0, Mission));
        before = before with
        {
            Participants = before.Participants
                .Select(p => p.Seat == 0 ? p with { MissionFulfilledRound = 1 } : p)
                .ToValueArray(),
        };

        var after = Capture(before, Origin, Prey).State;

        Assert.False(Objectives.IsFulfilled(Mission, Owned(after, 0), RealMap)); // no longer true...
        Assert.Equal((int?)1, after.Participants[0].MissionFulfilledRound); // ...and still latched
        Assert.Equal(Mission, after.Participants[0].Objective);
        Assert.False(after.Participants[0].Eliminated);
    }

    [Fact]
    public void MDk_ALatchedParticipantWhoIsEliminated_KeepsTheLatch()
    {
        // Seat 2 is latched and owns only Prey; seat 0 takes it.
        var before = Kill(0, 2, (2, Mission));
        before = before with
        {
            Participants = before.Participants
                .Select(p => p.Seat == 2 ? p with { MissionFulfilledRound = 1 } : p)
                .ToValueArray(),
        };

        var after = Capture(before, Origin, Prey).State;

        Assert.True(after.Participants[2].Eliminated);
        Assert.Equal((int?)1, after.Participants[2].MissionFulfilledRound);
        Assert.True(after.Participants[2].MissionFulfilled);
    }

    // ---- destruction missions (MD1, MD9, MD-i, MD8, MD-j) -----------------------------------------------------------------------------

    [Fact]
    public void MDi_AHumanWhoEliminatesTheirTarget_IsLatchedAndAsked()
    {
        var before = Kill(0, 2, (0, Destroy(PlayerColor.Negro)));

        var transition = Capture(before, Origin, Prey);
        var state = transition.State;

        Assert.True(state.Participants[2].Eliminated);
        Assert.Equal((int?)before.Round, state.Participants[0].MissionFulfilledRound);
        Assert.True(state.Turn.MissionDecisionPending);
        Assert.Null(state.Winner);
        Assert.Equal(new MissionFulfilled(0, before.Round), transition.Events.OfType<MissionFulfilled>().Single());
    }

    [Fact]
    public void MDi_AnotherParticipantEliminatingTheTarget_LatchesNobody_AndTheUnlatchedHolderFallsBackToTheCommonObjective()
    {
        var before = Kill(0, 2, (1, Destroy(PlayerColor.Negro))); // seat 0 kills Negro; seat 1 is the holder

        var transition = Capture(before, Origin, Prey);

        Assert.Equal(Objective.Common, transition.State.Participants[1].Objective);
        Assert.All(transition.State.Participants, p => Assert.False(p.MissionFulfilled));
        Assert.False(transition.State.Turn.MissionDecisionPending);
        Assert.DoesNotContain(transition.Events, e => e is MissionFulfilled);
    }

    [Fact]
    public void MD8_FallBackLeavesALatchedParticipantsObjectiveAlone()
    {
        // Seats 1 and 3 both aim at Negro. Seat 3 is latched (it had fulfilled it before... by whatever happened): seat 0 kills Negro.
        var before = Kill(0, 2, (1, Destroy(PlayerColor.Negro)), (3, Destroy(PlayerColor.Negro)));
        before = before with
        {
            Participants = before.Participants
                .Select(p => p.Seat == 3 ? p with { MissionFulfilledRound = 1 } : p)
                .ToValueArray(),
        };

        var transition = Capture(before, Origin, Prey);

        Assert.Equal(Objective.Common, transition.State.Participants[1].Objective); // unlatched: falls back
        Assert.Equal(Destroy(PlayerColor.Negro), transition.State.Participants[3].Objective); // latched: untouched
        Assert.Equal([new ObjectiveFellBackToCommon(1)], transition.Events.OfType<ObjectiveFellBackToCommon>().ToArray());
    }

    // ---- bots never decide: they close the game, and the score picks the winner (MD7, MD-h) -------------------------------------------

    [Fact]
    public void MD7_ABotThatCompletesTheirMission_IsLatched_AndNeverGetsADecision()
    {
        var before = AsBot(OneConquestShort(), 0);

        var transition = Capture(before, Origin, Prey);
        var state = transition.State;

        Assert.Equal((int?)before.Round, state.Participants[0].MissionFulfilledRound);
        Assert.False(state.Turn.MissionDecisionPending);
        Assert.Equal(new MissionFulfilled(0, before.Round), transition.Events.OfType<MissionFulfilled>().Single());
        Assert.Equal(GamePhase.Finished, state.Phase); // a bot's mission closes the game in the same action
        Assert.Equal(new GameWon(0, WinReason.SecretObjective, ClosedBy: 0, ByScore: false), transition.Events[^1]); // nobody else is a candidate
        Assert.Equal((int?)0, state.Winner);
        Assert.Equal((int?)0, state.ClosedBy);
        Assert.Null(state.Turn.PendingConquest);
    }

    [Fact]
    public void MDh_ABotThatClosesTheGame_LeavesTheWinToALatchedHumanWithAHigherScore()
    {
        var before = AsBot(OneConquestShort(), 0);
        before = before with
        {
            Participants = before.Participants
                .Select(p => p.Seat == 1
                    ? p with { MissionFulfilledRound = 1, Stats = new ParticipantStats(CountriesConquered: 30, Eliminations: 2, ArmiesPlaced: 200, CardsEarned: 10) }
                    : p)
                .ToValueArray(),
        };

        var transition = Capture(before, Origin, Prey);
        var state = transition.State;

        Assert.Equal(GamePhase.Finished, state.Phase); // in that very action
        Assert.Equal((int?)1, state.Winner);
        Assert.Equal((int?)0, state.ClosedBy);
        Assert.Equal((WinReason?)WinReason.SecretObjective, state.WinReason);
        Assert.Equal(new GameWon(1, WinReason.SecretObjective, ClosedBy: 0, ByScore: true), transition.Events[^1]);
        Assert.False(state.Turn.MissionDecisionPending); // nobody is asked anything
        Assert.False(LegalMoves.For(state, RealMap).HasMoves);
    }

    [Fact]
    public void MDh_ABotThatClosesTheGame_WithALatchedHumanWhoScoresLess_WinsItselfByScore()
    {
        var before = AsBot(OneConquestShort(), 0);
        before = before with
        {
            Participants = before.Participants.Select(p => p.Seat == 1 ? p with { MissionFulfilledRound = 1 } : p).ToValueArray(),
        };

        var transition = Capture(before, Origin, Prey);

        Assert.Equal(new GameWon(0, WinReason.SecretObjective, ClosedBy: 0, ByScore: true), transition.Events[^1]);
    }

    // ---- the priority of R§8: the last survivor and the common objective come before the mission ------------------------------------------

    [Fact]
    public void ThePriority_TheLastSurvivorWinsBeforeTheMissionIsEvenLatched()
    {
        // Seat 0 owns 49 countries and the destruction mission against seat 1, who owns only Prey: the kill is also the last survivor.
        var before = WithObjectives(
            Table(4, actor: 0, rest: [0], [Holds(0, Origin, armies: 6), Holds(1, Prey)]),
            (0, Destroy(PlayerColor.Rojo)));

        var transition = Capture(before, Origin, Prey);

        Assert.Equal(GamePhase.Finished, transition.State.Phase);
        Assert.Equal((WinReason?)WinReason.Elimination, transition.State.WinReason);
        Assert.False(transition.State.Turn.MissionDecisionPending);
        Assert.DoesNotContain(transition.Events, e => e is MissionFulfilled);
    }
}
