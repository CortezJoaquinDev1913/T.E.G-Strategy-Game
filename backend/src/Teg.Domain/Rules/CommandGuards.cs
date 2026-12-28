using Teg.Domain.Commands;
using Teg.Domain.State;

namespace Teg.Domain.Rules;

/// <summary>
/// The checks every command shares, in this order: the game is running, the actor is the active participant, no conquest
/// is waiting for its occupation (only <c>MoveAfterConquest</c> passes then), no fulfilled mission is waiting for its answer
/// (only <c>DecideAfterMission</c> passes then), the phase fits.
/// </summary>
internal static class CommandGuards
{
    /// <summary>Returns the first violated guard, or <c>null</c> when the command may go on to its own validation.</summary>
    internal static RuleViolation? Check(GameState state, GameCommand command, params GamePhase[] allowedPhases)
    {
        if (state.Phase == GamePhase.Finished)
        {
            return new RuleViolation(RuleViolations.GameFinished, "The game is over: no more moves are accepted.");
        }

        if (command.Seat != state.ActiveSeat)
        {
            return new RuleViolation(
                RuleViolations.NotActiveParticipant,
                $"Seat {command.Seat} cannot act: the active participant is seat {state.ActiveSeat}.");
        }

        // A conquest waits for its occupation: nothing else may happen before the attacker decides (R§6).
        if (state.Turn.PendingConquest is not null && command is not MoveAfterConquest)
        {
            return new RuleViolation(
                RuleViolations.ConquestPending,
                $"{command.GetType().Name} is not allowed: decide how many armies move into the conquered country first.");
        }

        // A fulfilled mission waits for its answer, and only after the occupation above: nothing else may happen before it (R§8).
        if (state.Turn.PendingConquest is null && state.Turn.MissionDecisionPending && command is not DecideAfterMission)
        {
            return new RuleViolation(
                RuleViolations.MissionDecisionPending,
                $"{command.GetType().Name} is not allowed: answer whether to keep playing after the fulfilled objective first.");
        }

        if (!allowedPhases.Contains(state.Phase))
        {
            return new RuleViolation(
                RuleViolations.WrongPhase,
                $"{command.GetType().Name} is not allowed in the {state.Phase} phase.");
        }

        return null;
    }
}
