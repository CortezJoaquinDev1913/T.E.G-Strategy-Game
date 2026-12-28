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
/// MD3, MD4, R§8: the decision a human faces once their mission is fulfilled (and the occupation of the conquered country is
/// settled). While it is pending EVERY other command is refused and the state is left untouched; the answer is refused when there is
/// nothing to answer, from another seat, or for a bot. "Sí, quiero" (<c>KeepPlaying</c>) clears the pending decision and the game goes
/// on in the same phase; "No, paso" closes the game by the mission and the score picks the winner.
/// </summary>
public sealed class MissionDecisionTests
{
    /// <summary>One command of every kind but the answer, for <paramref name="seat"/>: all of them must wait for the decision.</summary>
    private static GameCommand[] EveryOtherCommand(int seat) =>
    [
        Place(seat, ("alaska", 1)),
        Reinforcing(seat, ("alaska", 1)),
        Trading(seat, "alaska", "china", "brasil"),
        new StartRegroup(seat),
        new Attack(seat, Origin, SecondPrey),
        new MoveAfterConquest(seat, 1),
        new Regroup(seat, Origin, SecondPrey, 1),
        new EndTurn(seat),
    ];

    public static TheoryData<int> EveryOtherCommandIndex()
    {
        var data = new TheoryData<int>();
        for (var index = 0; index < EveryOtherCommand(0).Length; index++)
        {
            data.Add(index);
        }

        return data;
    }

    [Fact]
    public void TheCommandsTheoryCoversEveryCommandTypeButTheAnswer()
    {
        var concrete = typeof(GameCommand).Assembly.GetTypes()
            .Where(t => t.IsSubclassOf(typeof(GameCommand)) && !t.IsAbstract && t != typeof(DecideAfterMission))
            .ToHashSet();

        Assert.Equal(concrete, EveryOtherCommand(0).Select(c => c.GetType()).ToHashSet());
    }

    // ---- while it is pending, nothing else goes (MD3, MD-b) ------------------------------------------------------------------------

    [Theory]
    [MemberData(nameof(EveryOtherCommandIndex))]
    public void MD3_WhileTheDecisionIsPending_EveryOtherCommandIsRefused_AndTheStateIsUntouched(int command)
    {
        AssertRejected(RuleViolations.MissionDecisionPending, () => Deciding(), _ => EveryOtherCommand(0)[command]);
    }

    [Fact]
    public void MD3_TheDecisionComesAfterTheOccupation_NotBefore()
    {
        AssertRejected(
            RuleViolations.ConquestPending,
            () => JustFulfilled(OneConquestShort()),
            _ => new DecideAfterMission(0, true));
    }

    // ---- who can answer, and when (MD4, MD-c) ---------------------------------------------------------------------------------------

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void MD4_AnAnswerWithNothingPending_IsRefused(bool keepPlaying)
    {
        AssertRejected(
            RuleViolations.NoMissionDecisionPending,
            () => OneConquestShort(),
            _ => new DecideAfterMission(0, keepPlaying));
    }

    [Fact]
    public void MD4_AnAnswerFromAnotherSeat_IsRefused()
    {
        AssertRejected(RuleViolations.NotActiveParticipant, () => Deciding(), _ => new DecideAfterMission(1, true));
    }

    [Fact]
    public void MD4_ABotNeverAnswers_EvenIfADecisionWereSomehowPending()
    {
        AssertRejected(
            RuleViolations.NoMissionDecisionPending,
            () =>
            {
                var state = AsBot(Deciding(), 0);

                return state with { Turn = state.Turn with { MissionDecisionPending = true } };
            },
            _ => new DecideAfterMission(0, true));
    }

    [Fact]
    public void MD4_AFinishedGameRefusesTheAnswer()
    {
        AssertRejected(
            RuleViolations.GameFinished,
            () => Deciding() with { Phase = GamePhase.Finished, Winner = 0, WinReason = WinReason.SecretObjective },
            _ => new DecideAfterMission(0, true));
    }

    // ---- "Sí, quiero" (MD-d) ----------------------------------------------------------------------------------------------------------

    [Fact]
    public void MDd_KeepPlaying_ClearsThePendingDecision_RecordsTheAnswer_AndTheGameGoesOnInTheSamePhase()
    {
        var before = Deciding();

        var transition = ApplyOk(before, new DecideAfterMission(0, KeepPlaying: true));
        var state = transition.State;

        Assert.False(state.Turn.MissionDecisionPending);
        Assert.Equal([new MissionDecisionMade(0, KeepPlaying: true)], transition.Events.ToArray());
        Assert.Equal(GamePhase.Attack, state.Phase);
        Assert.Equal(before.ActiveSeat, state.ActiveSeat);
        Assert.Null(state.Winner);
        Assert.Equal(before.Version + 1, state.Version);
        Assert.Equal(before.Participants[0].MissionFulfilledRound, state.Participants[0].MissionFulfilledRound); // the latch is untouched
        Assert.Equal(before.Territories, state.Territories);
        Assert.Equal(before.Rng, state.Rng);
    }

    [Fact]
    public void MDd_AfterKeepingOnPlaying_TheParticipantPlaysOn()
    {
        var kept = ApplyOk(Deciding(), new DecideAfterMission(0, true)).State;

        var moves = LegalMoves.For(kept, RealMap);
        Assert.True(moves.CanEndTurn);
        Assert.True(moves.Attacks.Count > 0);

        var ended = ApplyOk(kept, new EndTurn(0)).State;
        Assert.Equal(1, ended.ActiveSeat);
        Assert.False(ended.Turn.MissionDecisionPending);
    }

    [Fact]
    public void MDd_ADecisionAnsweredCannotBeAnsweredTwice()
    {
        var kept = ApplyOk(Deciding(), new DecideAfterMission(0, true)).State;

        var again = GameEngine.Apply(kept, new DecideAfterMission(0, true), RealMap);

        Assert.False(again.IsSuccess);
        Assert.Equal(RuleViolations.NoMissionDecisionPending, again.Error.Code);
    }

    // ---- "No, paso": the game closes (VC3, VC-c) -------------------------------------------------------------------------------------------

    /// <summary>The same decision with seat <paramref name="seat"/> latched and far ahead on points (an extra candidate that beats everybody).</summary>
    private static GameState WithAnotherLatched(GameState state, int seat, bool far) =>
        state with
        {
            Participants = state.Participants
                .Select(p => p.Seat == seat
                    ? p with
                    {
                        MissionFulfilledRound = 1,
                        Stats = far ? new ParticipantStats(CountriesConquered: 30, Eliminations: 2, ArmiesPlaced: 200, CardsEarned: 10) : ParticipantStats.Zero,
                    }
                    : p)
                .ToValueArray(),
        };

    [Fact]
    public void MD4_TheOtherAnswer_ClosesTheGame_ByTheSecretObjective_AndRecordsItselfBeforeTheWin()
    {
        var before = Deciding();

        var transition = ApplyOk(before, new DecideAfterMission(0, KeepPlaying: false));
        var state = transition.State;

        Assert.Equal(
            [typeof(MissionDecisionMade), typeof(GameWon)],
            transition.Events.Select(e => e.GetType()).ToArray());
        Assert.Equal(new MissionDecisionMade(0, KeepPlaying: false), transition.Events[0]);
        Assert.Equal(GamePhase.Finished, state.Phase);
        Assert.Equal((int?)0, state.Winner);
        Assert.Equal((int?)0, state.ClosedBy);
        Assert.Equal((WinReason?)WinReason.SecretObjective, state.WinReason);
        Assert.Equal(new GameWon(0, WinReason.SecretObjective, ClosedBy: 0, ByScore: false), transition.Events[^1]); // the only candidate
        Assert.False(state.Turn.MissionDecisionPending);
        Assert.Null(state.Turn.PendingConquest);
        Assert.Equal(before.Version + 1, state.Version);
        Assert.Equal(before.Territories, state.Territories); // closing changes nothing on the board
    }

    [Fact]
    public void VCc_WhenAnotherLatchedParticipantScoresHigher_TheyWin_AndTheCloserStaysTheCloser()
    {
        var before = WithAnotherLatched(Deciding(), seat: 1, far: true);

        var transition = ApplyOk(before, new DecideAfterMission(0, KeepPlaying: false));
        var state = transition.State;

        Assert.Equal((int?)1, state.Winner);
        Assert.Equal((int?)0, state.ClosedBy);
        Assert.Equal((WinReason?)WinReason.SecretObjective, state.WinReason);
        Assert.Equal(new GameWon(1, WinReason.SecretObjective, ClosedBy: 0, ByScore: true), transition.Events[^1]);
    }

    [Fact]
    public void VC3_WhenTheOtherLatchedParticipantScoresLess_TheCloserWinsByScore()
    {
        var before = WithAnotherLatched(Deciding(), seat: 1, far: false);

        var transition = ApplyOk(before, new DecideAfterMission(0, KeepPlaying: false));

        Assert.Equal(new GameWon(0, WinReason.SecretObjective, ClosedBy: 0, ByScore: true), transition.Events[^1]);
    }

    [Fact]
    public void VC3_AnEliminatedLatchedParticipant_DoesNotCompete_WhenTheGameIsClosed()
    {
        var before = WithAnotherLatched(Deciding(), seat: 3, far: true);
        before = before with
        {
            Participants = before.Participants.Select(p => p.Seat == 3 ? p with { Eliminated = true } : p).ToValueArray(),
        };

        var transition = ApplyOk(before, new DecideAfterMission(0, KeepPlaying: false));

        Assert.Equal(new GameWon(0, WinReason.SecretObjective, ClosedBy: 0, ByScore: false), transition.Events[^1]);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    public void VC5_AfterNoPaso_TheGameIsFinished_AndEveryCommandIsRefused(int seat)
    {
        var closed = ApplyOk(Deciding(), new DecideAfterMission(0, false)).State;

        foreach (var command in new GameCommand[] { new EndTurn(seat), new Attack(seat, Origin, SecondPrey), new DecideAfterMission(seat, true), new DecideAfterMission(seat, false) })
        {
            var result = GameEngine.Apply(closed, command, RealMap);

            Assert.False(result.IsSuccess);
            Assert.Equal(RuleViolations.GameFinished, result.Error.Code);
        }
    }

    [Fact]
    public void R10_TheSameGameAndNoPaso_GiveTheSameWinnerAndTheSameEvents()
    {
        var first = ApplyOk(WithAnotherLatched(Deciding(), 2, far: true), new DecideAfterMission(0, false));
        var second = ApplyOk(WithAnotherLatched(Deciding(), 2, far: true), new DecideAfterMission(0, false));

        Assert.Equal(first.State, second.State);
        Assert.Equal(first.Events.ToArray(), second.Events.ToArray());
        Assert.Equal((int?)2, second.State.Winner);
    }

    // ---- determinism ------------------------------------------------------------------------------------------------------------------

    [Fact]
    public void R10_TheSameGameAndTheSameAnswer_GiveTheSameState()
    {
        var first = ApplyOk(Deciding(), new DecideAfterMission(0, true));
        var second = ApplyOk(Deciding(), new DecideAfterMission(0, true));

        Assert.Equal(first.State, second.State);
        Assert.Equal(first.Events.ToArray(), second.Events.ToArray());
    }
}
