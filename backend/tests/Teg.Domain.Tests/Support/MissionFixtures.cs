using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.State;
using static Teg.Domain.Tests.Support.GameFixtures;
using static Teg.Domain.Tests.Support.VictoryFixtures;

namespace Teg.Domain.Tests.Support;

/// <summary>
/// Builders of the secret-mission tests (latch, decision, legal moves): games on the real board where seat 0 is ONE conquest away
/// from fulfilling their mission, with the attack that completes it always <see cref="VictoryFixtures.Origin"/> to
/// <see cref="VictoryFixtures.Prey"/>.
/// </summary>
internal static class MissionFixtures
{
    /// <summary>Objective 3 (R§8): the whole of Asia and two countries of South America.</summary>
    public static readonly Objective.Occupation Mission = new(3);

    /// <summary>The countries of a continent, in map order.</summary>
    public static string[] ContinentOf(string continentId) =>
        RealMap.Continents.Single(c => c.Id == continentId).TerritoryIds.ToArray();

    /// <summary>
    /// Ataque of round 2: seat 0 (a human) holds all of Asia but <see cref="VictoryFixtures.Prey"/> (seat 1's) and two countries of
    /// South America, striking from <see cref="VictoryFixtures.Origin"/> with 6 armies, so conquering Prey completes
    /// <see cref="Mission"/> without coming near the common objective. The rest of the board goes round-robin to the other seats,
    /// who therefore keep countries after the conquest (nobody is eliminated). Every Asian country holds 3 armies, so the frontier
    /// of the continent can attack once the question is answered.
    /// </summary>
    public static GameState OneConquestShort(int participants = 4)
    {
        List<(string Id, int Owner, int Armies)> held = [Holds(1, Prey)];
        held.AddRange(ContinentOf("asia").Where(id => id != Prey).Select(id => Holds(0, id, id == Origin ? 6 : 3))); // strong enough to go on attacking
        held.AddRange(HoldsAll(0, ContinentOf("america-del-sur").Take(2)));

        return WithObjectives(Table(participants, 0, [.. Enumerable.Range(1, participants - 1)], held), (0, Mission));
    }

    /// <summary>The same game with <paramref name="seat"/> played by a bot.</summary>
    public static GameState AsBot(GameState state, int seat) =>
        state with
        {
            Participants = state.Participants.Select(p => p.Seat == seat ? p with { Kind = ParticipantKind.Bot } : p).ToValueArray(),
        };

    /// <summary>The state right after the conquest that fulfils the mission: the occupation and the decision are both pending.</summary>
    public static GameState JustFulfilled(GameState before) => Capture(before, Origin, Prey).State;

    /// <summary>The state with the occupation decided (<paramref name="armies"/> stay in the conquered country): only the decision is pending.</summary>
    public static GameState Occupied(GameState fulfilled, int armies = 3) =>
        ApplyOk(fulfilled, new MoveAfterConquest(fulfilled.ActiveSeat, armies)).State;

    /// <summary>The state with the mission decision pending and nothing else (the usual starting point of the decision tests).</summary>
    public static GameState Deciding(int participants = 4) => Occupied(JustFulfilled(OneConquestShort(participants)));
}
