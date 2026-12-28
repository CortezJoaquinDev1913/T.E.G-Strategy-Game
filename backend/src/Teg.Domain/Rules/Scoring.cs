using Teg.Domain.Collections;
using Teg.Domain.State;

namespace Teg.Domain.Rules;

/// <summary>What each thing a participant did is worth, in points (<see cref="ScoreWeights"/> times the quantity).</summary>
public sealed record ScoreBreakdown(
    decimal CountriesAtEnd,
    decimal CountriesConquered,
    decimal Eliminations,
    decimal ArmiesPlaced,
    decimal CardsEarned)
{
    /// <summary>The score: the sum of every part.</summary>
    public decimal Total => CountriesAtEnd + CountriesConquered + Eliminations + ArmiesPlaced + CardsEarned;
}

/// <summary>One row of <see cref="FinalStandings"/>: a participant, what they did and what it is worth.</summary>
/// <param name="Rank">1 for the best score, in the order the standings are listed.</param>
/// <param name="Candidate">Whether they competed for the win: alive, and with their mission fulfilled or the one who closed the game.</param>
/// <param name="CommonObjectiveMet">Whether they own the countries of the common objective on the board.</param>
public sealed record Standing(
    int Seat,
    int Rank,
    bool Candidate,
    Objective Objective,
    int? MissionFulfilledRound,
    bool CommonObjectiveMet,
    int CountriesAtEnd,
    ParticipantStats Stats,
    ScoreBreakdown Score);

/// <summary>Every participant with their score, best first.</summary>
public sealed record FinalStandings(ValueArray<Standing> Rows);

/// <summary>The winner of a closed game, and whether the score had to decide it (there was more than one candidate).</summary>
public sealed record WinnerResolution(int Winner, bool ByScore);

/// <summary>
/// The final score and the winner of a game that closes (R§8). Pure: the countries at the end are read from the board, the rest
/// from the counters of the participants, so the same state always gives the same answer.
/// <para>
/// The candidates to win are the LIVING participants who fulfilled their mission plus the one who closed the game. One candidate
/// wins; several are compared by score, and a tie goes to more countries at the end, then to the one who closed the game, then to
/// the table order. An eliminated participant never competes, whatever their mission or their points. When the last survivor closes
/// the game they are the only one alive, hence the only candidate.
/// </para>
/// </summary>
public static class Scoring
{
    /// <summary>The points of <paramref name="seat"/>: each quantity times its <see cref="ScoreWeights"/>, the countries at the end read from the board.</summary>
    public static ScoreBreakdown Score(GameState state, int seat) =>
        Breakdown(state.Participants[seat].Stats, state.Territories.Count(t => t.Owner == seat));

    /// <summary>
    /// Everybody's row, best first. The game is taken as closed by <see cref="GameState.ClosedBy"/>, or by the active participant
    /// while it is still being played (what the standings would be if they closed it now).
    /// </summary>
    public static FinalStandings Standings(GameState state)
    {
        var closer = state.ClosedBy ?? state.ActiveSeat;
        var countries = CountriesBySeat(state);
        var commonObjective = Objectives.CommonObjectiveCountries(state);

        var rows = Order(state, closer, countries, state.Participants.Select(p => p.Seat))
            .Select((seat, index) =>
            {
                var participant = state.Participants[seat];

                return new Standing(
                    seat,
                    Rank: index + 1,
                    Candidate: IsCandidate(participant, closer),
                    participant.Objective,
                    participant.MissionFulfilledRound,
                    CommonObjectiveMet: countries[seat] >= commonObjective,
                    countries[seat],
                    participant.Stats,
                    Breakdown(participant.Stats, countries[seat]));
            })
            .ToValueArray();

        return new FinalStandings(rows);
    }

    /// <summary>Who wins the game that <paramref name="closedBy"/> closes in <paramref name="state"/>, and whether the score decided it.</summary>
    public static WinnerResolution ResolveWinner(GameState state, int closedBy)
    {
        var candidates = state.Participants.Where(p => IsCandidate(p, closedBy)).Select(p => p.Seat).ToArray();

        return new WinnerResolution(
            Order(state, closedBy, CountriesBySeat(state), candidates).First(),
            ByScore: candidates.Length > 1);
    }

    private static bool IsCandidate(Participant participant, int closedBy) =>
        !participant.Eliminated && (participant.MissionFulfilled || participant.Seat == closedBy);

    private static int[] CountriesBySeat(GameState state)
    {
        var countries = new int[state.Participants.Count];
        foreach (var territory in state.Territories)
        {
            countries[territory.Owner]++;
        }

        return countries;
    }

    private static ScoreBreakdown Breakdown(ParticipantStats stats, int countriesAtEnd) =>
        new(
            CountriesAtEnd: countriesAtEnd * ScoreWeights.CountriesAtEnd,
            CountriesConquered: stats.CountriesConquered * ScoreWeights.CountriesConquered,
            Eliminations: stats.Eliminations * ScoreWeights.Eliminations,
            ArmiesPlaced: stats.ArmiesPlaced * ScoreWeights.ArmiesPlaced,
            CardsEarned: stats.CardsEarned * ScoreWeights.CardsEarned);

    /// <summary>The seats, best first: score, then more countries at the end, then the closer, then the table order (which never ties).</summary>
    private static IEnumerable<int> Order(GameState state, int closer, int[] countries, IEnumerable<int> seats) =>
        seats
            .OrderByDescending(seat => Breakdown(state.Participants[seat].Stats, countries[seat]).Total)
            .ThenByDescending(seat => countries[seat])
            .ThenByDescending(seat => seat == closer)
            .ThenBy(state.TablePosition);
}
