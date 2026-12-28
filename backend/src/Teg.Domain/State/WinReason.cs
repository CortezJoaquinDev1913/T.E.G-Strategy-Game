namespace Teg.Domain.State;

/// <summary>
/// How the game CLOSED (R§8), which is not always why the winner won: with a fulfilled mission in play the winner is the best
/// score among the candidates, and may not be who closed the game. When several conditions hold at once, the first of them in
/// this order is the reason.
/// </summary>
public enum WinReason
{
    /// <summary>Every other participant was eliminated: the winner is the last one with countries.</summary>
    Elimination,

    /// <summary>The common objective: 30 countries with four participants, all fifty with two or three.</summary>
    CommonObjective,

    /// <summary>
    /// A secret mission closed the game: a bot fulfilled its own, or a human who had fulfilled theirs answered "No, paso". Whether the
    /// closer was a bot or a human is in the <see cref="Participant.Kind"/> of <see cref="GameState.ClosedBy"/>.
    /// </summary>
    SecretObjective,
}
