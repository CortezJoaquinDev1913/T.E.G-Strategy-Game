using Teg.Application.Views;
using Teg.Domain;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.Rng;
using Teg.Domain.State;
using static Teg.Application.Tests.Support.Games;

namespace Teg.Application.Tests.Support;

/// <summary>Hand-shaped positions that put a secret mission one conquest away, reached with the real engine and then edited with <c>with</c>.</summary>
internal static class MissionScenarios
{
    /// <summary>The country the hero of <see cref="OneConquestShort"/> strikes from.</summary>
    public const string Origin = "china";

    /// <summary>The country the hero of <see cref="OneConquestShort"/> conquers: the one that fulfils their mission.</summary>
    public const string Prey = "mongolia";

    /// <summary>
    /// A two-participant game in Ataque of the hostilities round where the ACTIVE participant (the hero, of kind <paramref name="hero"/>) is
    /// ONE conquest short of their mission (objective 3: the whole of Asia and two countries of South America). They hold all of Asia
    /// but <see cref="Prey"/> (one army of the other seat) and two countries of South America, striking from <see cref="Origin"/> with
    /// 6 armies. The other seat holds the rest of the board, so the conquest neither eliminates them nor nears the common objective.
    /// </summary>
    public static GameState OneConquestShort(ParticipantKind hero, ParticipantKind other = ParticipantKind.Human, long seed = 5)
    {
        var dealt = FinishInitialPlacement(Deal(seed, H, H));
        var heroSeat = dealt.ActiveSeat;
        var asia = Map.Continents.Single(c => c.Id == "asia").TerritoryIds.Where(id => id != Prey);
        var southAmerica = Map.Continents.Single(c => c.Id == "america-del-sur").TerritoryIds.Take(2);
        var held = asia.Concat(southAmerica).ToHashSet();

        return dealt with
        {
            Participants = dealt.Participants
                .Select(p => p with { Kind = p.Seat == heroSeat ? hero : other, Objective = p.Seat == heroSeat ? new Objective.Occupation(3) : p.Objective })
                .ToValueArray(),
            Territories = dealt.Territories
                .Select(t => held.Contains(t.Id)
                    ? t with { Owner = heroSeat, Armies = t.Id == Origin ? 6 : 3 }
                    : t with { Owner = 1 - heroSeat, Armies = 1 })
                .ToValueArray(),
        };
    }

    /// <summary>The same position with a seed under which the hero's attack from <see cref="Origin"/> takes <see cref="Prey"/>.</summary>
    public static GameState WithConqueringDice(GameState oneConquestShort)
    {
        var attack = new Attack(oneConquestShort.ActiveSeat, Origin, Prey);
        for (var seed = 1L; seed <= 500; seed++)
        {
            var candidate = oneConquestShort with { Rng = new RngState(seed, 0) };
            var attacked = GameEngine.Apply(candidate, attack, Map);
            if (attacked.IsSuccess && attacked.Value.Events.OfType<TerritoryConquered>().Any()) // a bot that fulfils its mission has no occupation pending: the game is over
            {
                return candidate;
            }
        }

        throw new InvalidOperationException("No seed conquers.");
    }

    /// <summary>What a view must say of <paramref name="objective"/>, written out by hand (the view's own mapping is internal to the Application).</summary>
    public static ObjectiveView ObjectiveShown(Objective objective) => objective switch
    {
        Objective.Occupation occupation => new ObjectiveView(ObjectiveKind.Occupation, occupation.Number, null),
        Objective.Destruction destruction => new ObjectiveView(ObjectiveKind.Destruction, destruction.Number, destruction.Target),
        Objective.CommonObjective => new ObjectiveView(ObjectiveKind.Common, null, null),
        _ => new ObjectiveView(ObjectiveKind.None, null, null),
    };

    /// <summary>The state right after the hero fulfils the mission: the occupation and the decision are both pending.</summary>
    public static GameState JustFulfilled(GameState oneConquestShort) =>
        Advance(WithConqueringDice(oneConquestShort), new Attack(oneConquestShort.ActiveSeat, Origin, Prey));

    /// <summary>The state with the occupation decided: only the mission decision is pending.</summary>
    public static GameState Deciding(GameState oneConquestShort)
    {
        var fulfilled = JustFulfilled(oneConquestShort);

        return Advance(fulfilled, new MoveAfterConquest(fulfilled.ActiveSeat, 3));
    }
}
