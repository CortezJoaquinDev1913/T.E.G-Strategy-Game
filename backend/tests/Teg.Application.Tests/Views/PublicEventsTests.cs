using Teg.Application.Ports;
using Teg.Application.Views;
using Teg.Domain.Collections;
using Teg.Domain.Events;
using Teg.Domain.State;

namespace Teg.Application.Tests.Views;

/// <summary>
/// What the table may read of the history (PV1): the latch of a fulfilled mission and the answer to the decision it opened are PRIVATE
/// for as long as the game is on, so neither the events of an action nor the stored history show them to anybody.
/// </summary>
public class PublicEventsTests
{
    private static readonly Guid CommandId = new("018f3b0e-7c4a-7c4a-8c4a-0123456789ab");

    [Theory]
    [InlineData(0, 1)]
    [InlineData(2, 9)]
    public void PV1_TheLatchOfAMission_IsNotAPublicEvent(int seat, int round)
    {
        Assert.Null(PublicEvents.Of(new MissionFulfilled(seat, round)));
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(0, false)]
    [InlineData(3, true)]
    public void PV1_TheAnswerToTheDecision_IsNotAPublicEvent_WhateverTheAnswer(int seat, bool keepPlaying)
    {
        Assert.Null(PublicEvents.Of(new MissionDecisionMade(seat, keepPlaying)));
    }

    [Fact]
    public void PV1_TheEventsOfAnAction_LoseOnlyThePrivateOnes_AndKeepTheirOrder()
    {
        GameEvent[] events =
        [
            new AttackResolved(1, "china", "mongolia", new[] { 6, 5 }.ToValueArray(), new[] { 4 }.ToValueArray(), 0, 1),
            new TerritoryConquered(1, "china", "mongolia", 0),
            new MissionFulfilled(1, 2),
            new MissionDecisionMade(1, KeepPlaying: false),
            new GameWon(1, WinReason.SecretObjective, ClosedBy: 1),
        ];

        var shown = PublicEvents.OfAll(events);

        Assert.Equal(
            [typeof(AttackResolved), typeof(TerritoryConquered), typeof(GameWon)],
            shown.Select(e => e.GetType()));
    }

    /// <summary>A conquest that fulfils a mission (so it stores the latch next to it), the answer "Sí, quiero" (a command of its own that shows nothing) and the end of the turn.</summary>
    private static StoredEvent[] ALatchedConquestAndItsAnswer() =>
    [
        new(1, 5, CommandId, 1, new TerritoryConquered(1, "china", "mongolia", 0)),
        new(2, 5, CommandId, 1, new MissionFulfilled(1, 2)),
        new(3, 6, Guid.Parse("018f3b0e-7c4a-7c4a-8c4a-0123456789ac"), 1, new MissionDecisionMade(1, KeepPlaying: true)),
        new(4, 7, Guid.Parse("018f3b0e-7c4a-7c4a-8c4a-0123456789ad"), 1, new TurnEnded(1)),
    ];

    [Fact]
    public void PV1_TheStoredHistory_ShowsNeitherPrivateEvent()
    {
        var shown = PublicEvents.OfStored(ALatchedConquestAndItsAnswer());

        Assert.IsType<TerritoryConquered>(shown[0].Event);
        Assert.IsType<TurnEnded>(shown[1].Event);
        Assert.Equal(2, shown.Count);
    }

    [Fact]
    public void PV1_TheStoredHistory_IsNumberedWithoutGaps_SoTheHoleOfAHiddenEventTellsNothing()
    {
        var shown = PublicEvents.OfStored(ALatchedConquestAndItsAnswer());

        Assert.Equal([1, 2], shown.Select(e => e.Seq)); // the latch (seq 2 of the store) and the answer (seq 3) leave no hole
    }

    [Fact]
    public void PV1_TheStoredHistory_ClosesTheHoleOfAnActionThatShowsNothing_InItsVersionToo()
    {
        var shown = PublicEvents.OfStored(ALatchedConquestAndItsAnswer());

        // "Sí, quiero" was version 6 and showed nothing: the turn that ended after it reads as the very next action (6), not as a jump to 7.
        Assert.Equal([5, 6], shown.Select(e => e.Version));
    }

    [Fact]
    public void PV1_TheNumbering_IsTheSameForAGameWhereNobodyLatched()
    {
        StoredEvent[] plain =
        [
            new(1, 5, CommandId, 1, new TerritoryConquered(1, "china", "mongolia", 0)),
            new(2, 6, Guid.Parse("018f3b0e-7c4a-7c4a-8c4a-0123456789ad"), 1, new TurnEnded(1)),
        ];

        Assert.Equal(PublicEvents.OfStored(plain), PublicEvents.OfStored(ALatchedConquestAndItsAnswer())); // whole entries: seq, version, command, actor, event
    }

    [Fact]
    public void PV1_AnUnhiddenHistory_KeepsItsNumbersAsTheStoreGaveThem_IncludingAStartingVersionThatIsNotOne()
    {
        StoredEvent[] stored =
        [
            new(1, 7, CommandId, 0, new TurnEnded(0)),
            new(2, 8, Guid.NewGuid(), 1, new TurnEnded(1)),
        ];

        var shown = PublicEvents.OfStored(stored);

        Assert.Equal(stored, shown);
    }

    [Fact]
    public void PV1_TheFallbackOfAnObjective_LeavesNoHoleEither()
    {
        StoredEvent[] stored =
        [
            new(1, 3, CommandId, 0, new ParticipantEliminated(1, 0, new ValueArray<string>([]))),
            new(2, 3, CommandId, 0, new ObjectiveFellBackToCommon(2)),
            new(3, 3, CommandId, 0, new TurnEnded(0)),
        ];

        Assert.Equal([1, 2], PublicEvents.OfStored(stored).Select(e => e.Seq));
    }

    [Fact]
    public void PV1_TheEndOfTheGame_IsShownWhole_WithItsCloserAndWhetherTheScoreDecidedIt()
    {
        var won = new GameWon(0, WinReason.SecretObjective, ClosedBy: 1, ByScore: true);

        Assert.Equal(won, PublicEvents.Of(won));
    }

    [Fact]
    public void PV1_TheRestOfTheEvents_AreStillShown_SoNothingElseWasHiddenByTheNewRule()
    {
        // The objective that fell back to common stays hidden (as before) and every other kind is shown.
        Assert.Null(PublicEvents.Of(new ObjectiveFellBackToCommon(2)));
        Assert.Equal(new TurnEnded(1), PublicEvents.Of(new TurnEnded(1)));
        Assert.Equal(new RoundAdvanced(3), PublicEvents.Of(new RoundAdvanced(3)));
    }
}
