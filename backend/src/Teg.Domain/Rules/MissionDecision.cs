using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.State;

namespace Teg.Domain.Rules;

/// <summary>
/// The answer of a human to the mission decision (R§8): the conquest that fulfilled their secret objective latched it and, once
/// the occupation was decided, left <see cref="TurnContext.MissionDecisionPending"/> set. <see cref="Decide"/> clears it and
/// records the answer in a private <see cref="MissionDecisionMade"/>. A participant who keeps playing ("Sí, quiero") goes on in the
/// very phase they were in; one who does not ("No, paso") closes the game by their mission, and the score picks the winner
/// (<see cref="Victory.Close"/>). A bot never answers: it has no decision to make.
/// </summary>
internal static class MissionDecision
{
    private static readonly GamePhase[] AnyPhaseInPlay =
        [GamePhase.InitialPlacement, GamePhase.Reinforcement, GamePhase.Attack, GamePhase.Regroup, GamePhase.Card];

    internal static Result<Transition, RuleViolation> Decide(GameState state, DecideAfterMission command)
    {
        var violation = CommandGuards.Check(state, command, AnyPhaseInPlay);
        if (violation is not null)
        {
            return Result<Transition, RuleViolation>.Fail(violation);
        }

        if (!state.Turn.MissionDecisionPending || state.Participants[command.Seat].Kind == ParticipantKind.Bot)
        {
            return Result<Transition, RuleViolation>.Fail(new RuleViolation(
                RuleViolations.NoMissionDecisionPending,
                "There is no mission decision to answer."));
        }

        var answered = new Transition(
            state with { Turn = state.Turn with { MissionDecisionPending = false } },
            new GameEvent[] { new MissionDecisionMade(command.Seat, command.KeepPlaying) }.ToValueArray());

        // "No, paso": the participant gives the game up on their mission, and the score says who wins it.
        return Result<Transition, RuleViolation>.Ok(
            command.KeepPlaying ? answered : Victory.Close(answered, command.Seat, WinReason.SecretObjective));
    }
}
