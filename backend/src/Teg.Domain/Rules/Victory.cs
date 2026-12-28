using Teg.Domain.Collections;
using Teg.Domain.Events;
using Teg.Domain.Map;
using Teg.Domain.State;

namespace Teg.Domain.Rules;

/// <summary>
/// Victory and what leads to it (R§8). Pure: everything is decided from the state the conquest left and the events of the
/// action.
/// <list type="bullet">
/// <item><see cref="FallBack"/>: when a participant is eliminated, every OTHER living participant whose destruction objective
/// aims at that colour sees it pass to the common one, without announcement. The one who eliminated the colour is not touched:
/// that was their own kill.</item>
/// <item><see cref="Evaluate"/>: right after a conquest (the only action that changes who owns a country) the ACTIVE
/// participant CLOSES the game if every other participant is eliminated, or they own the countries of the common objective, in
/// that order of priority. A secret objective does not close the game by itself: it is LATCHED (the round goes into the
/// participant, for good) and a human is asked whether to go on, once the occupation of the conquered country is decided; a bot
/// closes the game.</item>
/// <item><see cref="Close"/>: ends the game. Who closed it and who WINS are different questions: the winner comes from
/// <see cref="Scoring.ResolveWinner"/>, among the living participants who fulfilled their mission and the closer.</item>
/// </list>
/// </summary>
internal static class Victory
{
    /// <summary>
    /// Decides what the conquest in <paramref name="conquest"/>, made by <paramref name="actor"/> (the active participant),
    /// leads to, in this order of priority: the last survivor closes the game, the common objective closes it, and a secret
    /// objective met for the first time is latched (<see cref="MissionFulfilled"/>) and, for a human, opens the mission
    /// decision, while a bot closes the game. A mission already latched is never evaluated again. Without any of them the
    /// transition is returned untouched.
    /// <para>
    /// A closed game is left <see cref="GamePhase.Finished"/> (see <see cref="Close"/>) and the occupation the conquest left
    /// pending is cleared: the game is over, and the board is already valid because the conquering army is already on the
    /// country. The pending occupation of a human who latched is kept: it is decided first.
    /// </para>
    /// </summary>
    internal static Transition Evaluate(Transition conquest, int actor, MapDefinition map)
    {
        var state = conquest.State;
        var owned = state.Territories.Where(t => t.Owner == actor).Select(t => t.Id).ToHashSet();

        if (ClosingReason(state, actor, owned) is { } reason)
        {
            return Close(conquest, actor, reason);
        }

        var participant = state.Participants[actor];
        if (participant.MissionFulfilled || !SecretObjectiveIsMet(state, actor, owned, conquest.Events, map))
        {
            return conquest;
        }

        var latched = Latch(conquest, actor);

        return participant.Kind == ParticipantKind.Bot
            ? Close(latched, actor, WinReason.SecretObjective)
            : new Transition(latched.State with { Turn = latched.State.Turn with { MissionDecisionPending = true } }, latched.Events);
    }

    /// <summary>Why the game closes for <paramref name="actor"/>, who owns <paramref name="owned"/>, in the order of priority of R§8; <c>null</c> when it does not.</summary>
    private static WinReason? ClosingReason(GameState state, int actor, IReadOnlySet<string> owned)
    {
        if (state.Participants.All(p => p.Seat == actor || p.Eliminated))
        {
            return WinReason.Elimination;
        }

        return owned.Count >= Objectives.CommonObjectiveCountries(state) ? WinReason.CommonObjective : null;
    }

    /// <summary>
    /// Closes the game: <paramref name="closedBy"/> (the active participant) ended it for <paramref name="reason"/>, and
    /// <see cref="Scoring.ResolveWinner"/> says who wins it, which is not always the closer. The game is left
    /// <see cref="GamePhase.Finished"/>, nothing is pending any longer, and <see cref="GameWon"/> is the last event. Shared by the
    /// conquest that ends the game and by the answer that gives it up.
    /// </summary>
    internal static Transition Close(Transition transition, int closedBy, WinReason reason)
    {
        var resolution = Scoring.ResolveWinner(transition.State, closedBy);

        return new Transition(
            transition.State with
            {
                Phase = GamePhase.Finished,
                Winner = resolution.Winner,
                WinReason = reason,
                ClosedBy = closedBy,
                Turn = transition.State.Turn with { PendingConquest = null, MissionDecisionPending = false },
            },
            transition.Events.Append(new GameWon(resolution.Winner, reason, closedBy, resolution.ByScore)).ToValueArray());
    }

    /// <summary>Records in <paramref name="actor"/> the round of the conquest that fulfilled their objective, and the private event. For good.</summary>
    private static Transition Latch(Transition transition, int actor)
    {
        var state = transition.State;

        return new Transition(
            state with
            {
                Participants = state.Participants
                    .Select(p => p.Seat == actor ? p with { MissionFulfilledRound = state.Round } : p)
                    .ToValueArray(),
            },
            transition.Events.Append(new MissionFulfilled(actor, state.Round)).ToValueArray());
    }

    /// <summary>
    /// An occupation objective is met by the countries owned; a destruction objective by the kill of its target in THIS action
    /// (a target eliminated by someone else turned the objective into the common one). <see cref="Objective.None"/> and
    /// <see cref="Objective.Common"/> have nothing of their own to meet: the common objective is the thirty countries of a
    /// four-participant game, which every participant plays for and which was already looked at.
    /// </summary>
    private static bool SecretObjectiveIsMet(
        GameState state,
        int actor,
        IReadOnlySet<string> owned,
        IEnumerable<GameEvent> events,
        MapDefinition map) =>
        state.Participants[actor].Objective switch
        {
            Objective.Destruction destruction => events
                .OfType<ParticipantEliminated>()
                .Any(kill => kill.By == actor && state.Participants[kill.Eliminated].Color == destruction.Target),
            var objective => Objectives.IsFulfilled(objective, owned, map),
        };

    /// <summary>
    /// <paramref name="eliminated"/> has just been eliminated by <paramref name="by"/>. A living participant other than
    /// <paramref name="by"/> whose objective is to destroy that colour (the FINAL colour of the objective, fixed at the deal)
    /// gets <see cref="Objective.Common"/> instead, and an <see cref="ObjectiveFellBackToCommon"/> goes to the history, in seat
    /// order. Objectives of eliminated participants, of latched ones (their mission is fulfilled for good), of other colours, and
    /// the common or occupation ones are left alone.
    /// </summary>
    internal static GameState FallBack(GameState state, int by, int eliminated, List<GameEvent> events)
    {
        var colour = state.Participants[eliminated].Color;
        var fallen = state.Participants
            .Where(p => p.Seat != by && !p.Eliminated && !p.MissionFulfilled && p.Objective is Objective.Destruction destruction && destruction.Target == colour)
            .Select(p => p.Seat)
            .ToArray();

        events.AddRange(fallen.Select(seat => new ObjectiveFellBackToCommon(seat)));

        return state with
        {
            Participants = state.Participants
                .Select(p => fallen.Contains(p.Seat) ? p with { Objective = Objective.Common } : p)
                .ToValueArray(),
        };
    }
}
