using Teg.Domain.Rules;
using Teg.Domain.State;

namespace Teg.Application.Views;

/// <summary>Whether a game is still being played.</summary>
public enum GameStatus
{
    Active,
    Finished,
}

/// <summary>One participant as the whole table sees them: their cards are only counted (R§2).</summary>
public sealed record ParticipantView(
    int Seat,
    string Name,
    ParticipantKind Kind,
    PlayerColor Color,
    bool Eliminated,
    int CardCount,
    int TradesDone,
    int TerritoryCount);

public sealed record TerritoryView(string Id, int Owner, int Armies);

public sealed record ContinentPoolView(string ContinentId, int Armies);

public sealed record PendingConquestView(string From, string To);

/// <summary>What belongs to the current turn: the armies still to place, the conquests so far, the occupation pending, the bot actions so far.</summary>
public sealed record TurnView(
    int FreeArmies,
    IReadOnlyList<ContinentPoolView> ContinentPools,
    int ConquestsThisTurn,
    PendingConquestView? PendingConquest,
    int BotActions);

public enum ObjectiveKind
{
    None,
    Common,
    Occupation,
    Destruction,
}

/// <summary>
/// A secret objective (R§8) as the active participant is shown it: <paramref name="Number"/> is the objective of the table of R§8
/// (occupation 1-9, destruction 10-15; null for none and common) and <paramref name="Target"/> the colour to destroy.
/// </summary>
public sealed record ObjectiveView(ObjectiveKind Kind, int? Number, PlayerColor? Target)
{
    internal static ObjectiveView Of(Objective objective) => objective switch
    {
        Objective.Occupation occupation => new ObjectiveView(ObjectiveKind.Occupation, occupation.Number, null),
        Objective.Destruction destruction => new ObjectiveView(ObjectiveKind.Destruction, destruction.Number, destruction.Target),
        Objective.CommonObjective => new ObjectiveView(ObjectiveKind.Common, null, null),
        Objective.NoObjective => new ObjectiveView(ObjectiveKind.None, null, null),
        _ => throw new ArgumentException($"Unknown objective {objective.GetType().Name}.", nameof(objective)),
    };
}

public sealed record CardView(string TerritoryId, bool BonusClaimed);

/// <summary>
/// What only the ACTIVE participant may see (the design's <c>activePrivate</c>): their objective, their cards and what became of that
/// objective. Hiding is cosmetic (R§2, the screen is shared), and the UI shows it after "Empezar turno"; what this view guarantees is
/// that it holds nobody else's.
/// </summary>
/// <param name="MissionFulfilled">Whether the participant has fulfilled their objective (for good, whatever they own afterwards).</param>
/// <param name="MissionDecisionPending">
/// Whether they are to answer "Sí, quiero" or "No, paso" now: the objective was fulfilled, the occupation of the conquest that fulfilled
/// it is decided, and the answer is the only thing the engine takes. A bot is never asked.
/// </param>
public sealed record ActivePrivateView(
    int Seat,
    ObjectiveView Objective,
    IReadOnlyList<CardView> Cards,
    bool MissionFulfilled,
    bool MissionDecisionPending);

/// <summary>How a participant ended: the winner, one who was eliminated along the game, or one who is still alive and did not win.</summary>
public enum StandingStatus
{
    Alive,
    Eliminated,
    Winner,
}

/// <summary>What a participant did along the game: the counters of the score (the countries at the end are read from the board).</summary>
public sealed record StatsView(int CountriesConquered, int Eliminations, int ArmiesPlaced, int CardsEarned);

/// <summary>What each thing is worth in the final score (<c>ScoreWeights</c>), sent with the standings so that the screen never repeats the numbers.</summary>
public sealed record ScoreWeightsView(
    decimal CountriesAtEnd,
    decimal CountriesConquered,
    decimal Eliminations,
    decimal ArmiesPlaced,
    decimal CardsEarned);

/// <summary>The points of a participant, thing by thing (quantity times weight), and their sum.</summary>
public sealed record ScorePointsView(
    decimal CountriesAtEnd,
    decimal CountriesConquered,
    decimal Eliminations,
    decimal ArmiesPlaced,
    decimal CardsEarned,
    decimal Total);

/// <summary>One participant in the final standings, with their objective revealed.</summary>
/// <param name="Rank">1 for the best score, in the order the rows are listed (the winner is not always the first: only candidates win).</param>
/// <param name="Candidate">Whether they competed for the win: alive, and with their mission fulfilled or the one who closed the game.</param>
/// <param name="Mission">Their secret objective; "none" for a game saved before objectives were dealt to every table.</param>
/// <param name="MissionFulfilledRound">The round in which they fulfilled it, or <c>null</c>.</param>
/// <param name="CommonObjectiveMet">Whether they own the countries of the common objective on the board.</param>
public sealed record StandingView(
    int Seat,
    int Rank,
    StandingStatus Status,
    bool Candidate,
    ObjectiveView Mission,
    int? MissionFulfilledRound,
    bool CommonObjectiveMet,
    int CountriesAtEnd,
    StatsView Stats,
    ScorePointsView Points);

/// <summary>The result of a finished game: every participant, best score first, and the weights the points were computed with.</summary>
/// <param name="ByScore">Whether more than one candidate competed, so the score decided the winner.</param>
public sealed record FinalStandingsView(bool ByScore, ScoreWeightsView Weights, IReadOnlyList<StandingView> Rows);

/// <summary>
/// The public state of a game (A4): what any participant at the table may see. It holds no seed, no order of the deck, nobody's
/// objective and nobody's hand but those of the active participant, in <paramref name="ActivePrivate"/>.
/// </summary>
/// <param name="ClosedBy">The seat that closed the game (the winner is not always the one who closed it); <c>null</c> while it is on.</param>
/// <param name="ActivePrivate">The objective and the cards of the active participant; <c>null</c> once the game is finished.</param>
/// <param name="Standings">The result of the game, every objective revealed; <c>null</c> until the game is finished.</param>
public sealed record GameView(
    Guid Id,
    int Version,
    GameStatus Status,
    GamePhase Phase,
    int PlacementRound,
    int Round,
    int FirstSeat,
    int ActiveSeat,
    IReadOnlyList<int> Ranking,
    IReadOnlyList<ParticipantView> Participants,
    IReadOnlyList<TerritoryView> Territories,
    TurnView Turn,
    int DrawPileCount,
    int DiscardPileCount,
    int? Winner,
    WinReason? WinReason,
    int? ClosedBy,
    ActivePrivateView? ActivePrivate,
    FinalStandingsView? Standings)
{
    /// <summary>The view of a saved state.</summary>
    public static GameView From(Guid id, GameState state) => new(
        id,
        state.Version,
        StatusOf(state),
        state.Phase,
        state.PlacementRound,
        state.Round,
        state.FirstSeat,
        state.ActiveSeat,
        state.Ranking.ToArray(),
        ParticipantsOf(state),
        state.Territories.Select(t => new TerritoryView(t.Id, t.Owner, t.Armies)).ToArray(),
        TurnOf(state.Turn),
        state.Deck.Draw.Count,
        state.Deck.Discard.Count,
        state.Winner,
        state.WinReason,
        ClosedByOf(state),
        ActivePrivateOf(state),
        StandingsOf(state));

    internal static GameStatus StatusOf(GameState state) =>
        state.Phase == GamePhase.Finished ? GameStatus.Finished : GameStatus.Active;

    internal static IReadOnlyList<ParticipantView> ParticipantsOf(GameState state)
    {
        var territories = state.Territories.ToLookup(t => t.Owner);

        return state.Participants
            .Select(p => new ParticipantView(
                p.Seat, p.Name, p.Kind, p.Color, p.Eliminated, p.Cards.Count, p.TradesDone, territories[p.Seat].Count()))
            .ToArray();
    }

    private static TurnView TurnOf(TurnContext turn) => new(
        turn.FreeArmies,
        turn.ContinentPools.Select(pool => new ContinentPoolView(pool.ContinentId, pool.Armies)).ToArray(),
        turn.ConquestsThisTurn,
        turn.PendingConquest is { } pending ? new PendingConquestView(pending.From, pending.To) : null,
        turn.BotActions);

    private static ActivePrivateView? ActivePrivateOf(GameState state)
    {
        if (state.Phase == GamePhase.Finished)
        {
            return null;
        }

        var active = state.Participants[state.ActiveSeat];

        return new ActivePrivateView(
            active.Seat,
            ObjectiveView.Of(active.Objective),
            active.Cards.Select(card => new CardView(card.TerritoryId, card.BonusClaimed)).ToArray(),
            active.MissionFulfilled,
            AnswerIsDue(state));
    }

    /// <summary>
    /// Whether the active participant is to answer the question of a fulfilled mission NOW: the engine takes the answer only after the
    /// occupation of the conquest that fulfilled it, and the UI blocks the board while it is asked, so the occupation must not be hidden by it.
    /// </summary>
    private static bool AnswerIsDue(GameState state) =>
        state.Turn.MissionDecisionPending && state.Turn.PendingConquest is null;

    /// <summary>Who closed a finished game: the recorded seat, or the winner for a game saved before it was recorded (who won was who closed).</summary>
    private static int? ClosedByOf(GameState state) =>
        state.Phase == GamePhase.Finished ? state.ClosedBy ?? state.Winner : null;

    private static FinalStandingsView? StandingsOf(GameState state)
    {
        if (ClosedByOf(state) is not { } closedBy)
        {
            return null;
        }

        var closed = state with { ClosedBy = closedBy };
        var winner = state.Winner;

        return new FinalStandingsView(
            Scoring.ResolveWinner(closed, closedBy).ByScore,
            new ScoreWeightsView(
                ScoreWeights.CountriesAtEnd,
                ScoreWeights.CountriesConquered,
                ScoreWeights.Eliminations,
                ScoreWeights.ArmiesPlaced,
                ScoreWeights.CardsEarned),
            Scoring.Standings(closed).Rows.Select(row => StandingOf(row, closed.Participants[row.Seat], winner)).ToArray());
    }

    private static StandingView StandingOf(Standing row, Participant participant, int? winner) => new(
        row.Seat,
        row.Rank,
        row.Seat == winner ? StandingStatus.Winner : participant.Eliminated ? StandingStatus.Eliminated : StandingStatus.Alive,
        row.Candidate,
        ObjectiveView.Of(row.Objective),
        row.MissionFulfilledRound,
        row.CommonObjectiveMet,
        row.CountriesAtEnd,
        new StatsView(row.Stats.CountriesConquered, row.Stats.Eliminations, row.Stats.ArmiesPlaced, row.Stats.CardsEarned),
        new ScorePointsView(
            row.Score.CountriesAtEnd,
            row.Score.CountriesConquered,
            row.Score.Eliminations,
            row.Score.ArmiesPlaced,
            row.Score.CardsEarned,
            row.Score.Total));
}

/// <summary>A game in the resume list: enough to recognise it and to know whose turn it is.</summary>
public sealed record GameSummary(
    Guid Id,
    GameStatus Status,
    int Version,
    GamePhase Phase,
    int Round,
    int ActiveSeat,
    IReadOnlyList<ParticipantView> Participants,
    int? Winner)
{
    /// <summary>The summary of a saved state (a repository that projects straight from its tables builds the same thing).</summary>
    public static GameSummary From(Guid id, GameState state) => new(
        id,
        GameView.StatusOf(state),
        state.Version,
        state.Phase,
        state.Round,
        state.ActiveSeat,
        GameView.ParticipantsOf(state),
        state.Winner);
}
