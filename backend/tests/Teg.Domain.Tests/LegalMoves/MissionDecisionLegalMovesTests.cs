using Teg.Domain.Commands;
using Teg.Domain.Rules;
using Teg.Domain.State;
using Teg.Domain.Tests.Support;
using static Teg.Domain.Tests.Support.GameFixtures;
using static Teg.Domain.Tests.Support.MissionFixtures;

// The namespace is NOT named LegalMoves: a namespace of that name would hide the class under test in this whole assembly.
namespace Teg.Domain.Tests.LegalMovesRules;

/// <summary>
/// MD3: while a mission decision is pending the legal moves list ONLY the two answers (<c>KeepPlaying</c> true and false) and
/// nothing else; before the occupation of the conquered country is decided only the occupation is listed; once it is answered the
/// ordinary moves come back. Every state is also held to the engine by <see cref="LegalMovesOracle.AssertAgrees"/>.
/// </summary>
public sealed class MissionDecisionLegalMovesTests
{
    [Fact]
    public void MD3_WhileTheDecisionIsPending_OnlyTheTwoAnswersAreOffered()
    {
        var deciding = Deciding();

        var moves = LegalMoves.For(deciding, RealMap);

        Assert.True(moves.MissionDecision);
        Assert.True(moves.HasMoves);
        Assert.False(moves.CanEndTurn);
        Assert.False(moves.CanStartRegroup);
        Assert.False(moves.CanPlace);
        Assert.Empty(moves.Attacks);
        Assert.Empty(moves.Regroups);
        Assert.Empty(moves.Trades);
        Assert.Empty(moves.Pools);
        Assert.Null(moves.Occupation);
        Assert.Equal(
            [new DecideAfterMission(0, true), new DecideAfterMission(0, false)],
            moves.ToCommands().ToArray());
        LegalMovesOracle.AssertAgrees(deciding, RealMap, "decision pending");
    }

    [Fact]
    public void MD3_BeforeTheOccupationIsDecided_OnlyTheOccupationIsOffered()
    {
        var fulfilled = JustFulfilled(OneConquestShort());

        var moves = LegalMoves.For(fulfilled, RealMap);

        Assert.NotNull(moves.Occupation);
        Assert.False(moves.MissionDecision);
        Assert.DoesNotContain(moves.ToCommands(), command => command is DecideAfterMission);
        LegalMovesOracle.AssertAgrees(fulfilled, RealMap, "decision pending behind the occupation");
    }

    [Fact]
    public void MD3_OnceAnswered_TheOrdinaryMovesComeBack()
    {
        var kept = ApplyOk(Deciding(), new DecideAfterMission(0, true)).State;

        var moves = LegalMoves.For(kept, RealMap);

        Assert.False(moves.MissionDecision);
        Assert.True(moves.CanEndTurn);
        Assert.True(moves.CanStartRegroup);
        Assert.NotEmpty(moves.Attacks);
        LegalMovesOracle.AssertAgrees(kept, RealMap, "decision answered");
    }

    [Fact]
    public void MD3_ANormalAttackStateOffersNoDecision()
    {
        var moves = LegalMoves.For(OneConquestShort(), RealMap);

        Assert.False(moves.MissionDecision);
        Assert.DoesNotContain(moves.ToCommands(), command => command is DecideAfterMission);
    }

    [Fact]
    public void MD3_ABotIsNeverOfferedADecision()
    {
        var bot = Capture(AsBot(OneConquestShort(), 0));

        Assert.False(LegalMoves.For(bot, RealMap).MissionDecision);
    }

    /// <summary>The state a bot's conquest of its mission leaves.</summary>
    private static GameState Capture(GameState before) =>
        VictoryFixtures.Capture(before, VictoryFixtures.Origin, VictoryFixtures.Prey).State;
}
