using System.Reflection;
using System.Text.Json;
using System.Text.RegularExpressions;
using Teg.Application.Ports;
using Teg.Application.Tests.Support;
using Teg.Application.Views;
using Teg.Domain.Collections;
using Teg.Domain.Events;
using Teg.Domain.State;
using static Teg.Application.Tests.Support.Games;

namespace Teg.Application.Tests.Views;

/// <summary>
/// What a view shows about a fulfilled mission (PV1, PV2): only the ACTIVE participant is told that they fulfilled it and that an answer
/// is due, in <see cref="ActivePrivateView"/>; every public view and the public history are the same whether somebody latched or not.
/// </summary>
public partial class GameViewPrivacyTests
{
    private static readonly Guid CommandId = new("018f3b0e-7c4a-7c4a-8c4a-0123456789ab");

    private static GameState Dealt() => FinishInitialPlacement(Deal(5, H, H));

    /// <summary>The same game with <paramref name="seat"/> having fulfilled their mission in round 2, and the decision pending.</summary>
    private static GameState Latched(GameState state, int seat, bool decisionPending = true) =>
        state with
        {
            Participants = state.Participants.Select(p => p.Seat == seat ? p with { MissionFulfilledRound = 2 } : p).ToValueArray(),
            Turn = state.Turn with { MissionDecisionPending = decisionPending },
        };

    private static ActivePrivateView PrivateOf(GameState state) => GameView.From(Guid.Empty, state).ActivePrivate!;

    private static string Json(GameView view) => JsonSerializer.Serialize(view);

    // ---- PV2, PV-b: only the active participant is told -------------------------------------------------------------------------

    [Fact]
    public void PV2_TheActiveParticipantThatFulfilledTheirMission_IsToldSo_AndThatAnAnswerIsDue()
    {
        var state = Dealt();

        var shown = PrivateOf(Latched(state, state.ActiveSeat));

        Assert.Equal(state.ActiveSeat, shown.Seat);
        Assert.True(shown.MissionFulfilled);
        Assert.True(shown.MissionDecisionPending);
    }

    [Fact]
    public void PV2_AnAnswerThatIsLatched_ButNotDueYet_IsNotAsked()
    {
        // The occupation of the conquest that fulfilled the mission comes first: the engine takes no answer before it, so the view does not ask.
        var state = Dealt();
        var occupying = Latched(state, state.ActiveSeat) with
        {
            Turn = state.Turn with { PendingConquest = new PendingConquest("china", "mongolia"), MissionDecisionPending = true },
        };

        var shown = PrivateOf(occupying);

        Assert.True(shown.MissionFulfilled);
        Assert.False(shown.MissionDecisionPending);
    }

    [Fact]
    public void PV2_AParticipantThatLatchedAndContinued_StaysFulfilled_WithNoAnswerDue()
    {
        var state = Dealt();

        var shown = PrivateOf(Latched(state, state.ActiveSeat, decisionPending: false));

        Assert.True(shown.MissionFulfilled);
        Assert.False(shown.MissionDecisionPending);
    }

    [Fact]
    public void PV2_AnActiveParticipantWithoutTheMissionFulfilled_IsToldNothing()
    {
        var shown = PrivateOf(Dealt());

        Assert.False(shown.MissionFulfilled);
        Assert.False(shown.MissionDecisionPending);
    }

    [Fact]
    public void PVb_WhenSomebodyElseHasTheTurn_NothingOfTheOthersLatchOrDecisionIsInTheView()
    {
        var state = Dealt();
        var latched = state.ActiveSeat;
        var other = 1 - latched;
        var theirTurn = Latched(state, latched, decisionPending: false) with { ActiveSeat = other };

        var shown = PrivateOf(theirTurn);

        Assert.Equal(other, shown.Seat);
        Assert.False(shown.MissionFulfilled);
        Assert.False(shown.MissionDecisionPending);
        Assert.Equal(MissionScenarios.ObjectiveShown(state.Participants[other].Objective), shown.Objective); // their own mission, not the other's
    }

    [Fact]
    public void PV2_AFinishedGame_HasNoActivePrivate()
    {
        var state = Latched(Dealt(), 0) with { Phase = GamePhase.Finished, Winner = 0, WinReason = WinReason.SecretObjective, ClosedBy = 0 };

        Assert.Null(GameView.From(Guid.Empty, state).ActivePrivate);
    }

    // ---- PV-a: the public views do not change --------------------------------------------------------------------------------------

    [Fact]
    public void PVa_TwoStatesThatDifferOnlyInTheLatchAndTheDecision_ShowTheSamePublicView()
    {
        var plain = Dealt();
        var latched = Latched(plain, plain.ActiveSeat);

        var publicPlain = GameView.From(Guid.Empty, plain) with { ActivePrivate = null };
        var publicLatched = GameView.From(Guid.Empty, latched) with { ActivePrivate = null };

        Assert.Equal(Json(publicPlain), Json(publicLatched));
        Assert.Equal(publicPlain.Turn, publicLatched.Turn);
        Assert.Equal(publicPlain.Participants, publicLatched.Participants);
    }

    [Fact]
    public void PVa_WhenTheOneThatLatchedIsNotTheActiveOne_WholeViewsAreEqual_ActivePrivateIncluded()
    {
        var plain = Dealt();
        var other = 1 - plain.ActiveSeat;
        var latchedElsewhere = Latched(plain, plain.ActiveSeat, decisionPending: false) with { ActiveSeat = other };
        var notLatched = plain with { ActiveSeat = other };

        Assert.Equal(Json(GameView.From(Guid.Empty, notLatched)), Json(GameView.From(Guid.Empty, latchedElsewhere)));
    }

    [Fact]
    public void PVa_TheSummaryOfTheGame_IsTheSameWhetherSomebodyLatchedOrNot()
    {
        var plain = Dealt();
        var latched = Latched(plain, plain.ActiveSeat);

        Assert.Equal(
            JsonSerializer.Serialize(GameSummary.From(Guid.Empty, plain)),
            JsonSerializer.Serialize(GameSummary.From(Guid.Empty, latched)));
    }

    [Fact]
    public void PVa_ThePublicHistory_IsTheSameWhetherSomebodyLatchedOrNot()
    {
        StoredEvent[] withoutLatch =
        [
            new(1, 5, CommandId, 0, new TerritoryConquered(0, "china", "mongolia", 0)),
            new(2, 6, Guid.NewGuid(), 0, new TurnEnded(0)),
        ];
        StoredEvent[] withLatch =
        [
            new(1, 5, CommandId, 0, new TerritoryConquered(0, "china", "mongolia", 0)),
            new(2, 5, CommandId, 0, new MissionFulfilled(0, 2)),
            new(3, 6, Guid.NewGuid(), 0, new MissionDecisionMade(0, KeepPlaying: true)),
            new(4, 7, Guid.NewGuid(), 0, new TurnEnded(0)),
        ];

        var shownPlain = PublicEvents.OfStored(withoutLatch).Select(e => e.Event).ToArray();
        var shownLatched = PublicEvents.OfStored(withLatch).Select(e => e.Event).ToArray();

        Assert.Equal(shownPlain, shownLatched);
    }

    // ---- the public types cannot say it ---------------------------------------------------------------------------------------------

    [GeneratedRegex("Mission|Latch|Decision|Fulfil", RegexOptions.IgnoreCase)]
    private static partial Regex PrivateWords();

    /// <summary>The types a view of <paramref name="root"/> is made of, without following the properties named in <paramref name="skipping"/>.</summary>
    private static IReadOnlyCollection<Type> TypesOf(Type root, params string[] skipping)
    {
        var found = new HashSet<Type>();
        var pending = new Queue<Type>([root]);

        while (pending.TryDequeue(out var type))
        {
            if (!found.Add(type))
            {
                continue;
            }

            foreach (var property in type.GetProperties(BindingFlags.Public | BindingFlags.Instance).Where(p => !skipping.Contains(p.Name)))
            {
                var member = Underlying(property.PropertyType);
                if (member.Namespace?.StartsWith("Teg.", StringComparison.Ordinal) == true && !member.IsEnum)
                {
                    pending.Enqueue(member);
                }
            }
        }

        return found;
    }

    private static Type Underlying(Type type) =>
        Nullable.GetUnderlyingType(type) ?? (type.IsGenericType ? Underlying(type.GetGenericArguments()[0]) : type);

    [Fact]
    public void PV1_NoPublicViewType_HasAMissionLatchOrDecisionMember()
    {
        // Everything the game view shows to the whole table, apart from what is private to the active participant and the end-of-game standings.
        var publicTypes = TypesOf(typeof(GameView), nameof(GameView.ActivePrivate), nameof(GameView.Standings))
            .Concat(TypesOf(typeof(GameSummary)))
            .Distinct()
            .ToArray();

        Assert.Contains(typeof(TurnView), publicTypes);
        Assert.Contains(typeof(ParticipantView), publicTypes);

        foreach (var type in publicTypes)
        {
            Assert.DoesNotMatch(PrivateWords(), type.Name);
            Assert.All(type.GetProperties(), property => Assert.DoesNotMatch(PrivateWords(), property.Name));
        }
    }

    [Fact]
    public void PV1_NoPublicEvent_HasAMissionLatchOrDecisionMember()
    {
        var hidden = new[] { typeof(MissionFulfilled), typeof(MissionDecisionMade) };
        var publicEvents = typeof(GameEvent).Assembly.GetTypes()
            .Where(type => type.IsSubclassOf(typeof(GameEvent)) && !hidden.Contains(type))
            .ToArray();

        Assert.True(publicEvents.Length >= 15);
        foreach (var type in publicEvents)
        {
            Assert.DoesNotMatch(PrivateWords(), type.Name);
            Assert.All(type.GetProperties(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly), property => Assert.DoesNotMatch(PrivateWords(), property.Name));
        }
    }

    [Fact]
    public void PV2_TheReflectionCheck_IsNotVacuous_TheActivePrivateViewDoesCarryTheseWords()
    {
        var names = typeof(ActivePrivateView).GetProperties().Select(p => p.Name).ToArray();

        Assert.Contains(nameof(ActivePrivateView.MissionFulfilled), names);
        Assert.Contains(nameof(ActivePrivateView.MissionDecisionPending), names);
        Assert.Matches(PrivateWords(), nameof(ActivePrivateView.MissionFulfilled));
    }
}
