using Teg.Application.Bots;
using Teg.Domain;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.Rng;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>Hand-made tables the matrix and the resume tests share: states reached with the real engine and then shaped (through the repository) to put a rule one step away.</summary>
internal static class Scenarios
{
    /// <summary>The first seed whose deal satisfies <paramref name="accept"/>.</summary>
    public static long SeedWhere(Func<GameState, bool> accept, params ParticipantKind[] kinds)
    {
        for (var seed = 1L; ; seed++)
        {
            if (accept(Deal(seed, kinds)))
            {
                return seed;
            }
        }
    }

    /// <summary>
    /// A 1-human + 1-bot game one conquest away from the end, in Ataque of <paramref name="winner"/> (who has the turn and opens the
    /// round): the last country of the other (one army) is next to a stack of 30 of the winner, and everything else is the winner's.
    /// </summary>
    public static GameState OneConquestAway(int winner)
    {
        var seed = SeedWhere(state => state.FirstSeat == winner, H, B);
        var dealt = FinishInitialPlacement(Deal(seed, H, B));
        var loser = 1 - winner;
        var x = Map.Territories[0].Id;
        var y = Map.Neighbors(x).First();

        return dealt with
        {
            Territories = dealt.Territories.Select(t => t.Id == x ? t with { Owner = loser, Armies = 1 }
                : t.Id == y ? t with { Owner = winner, Armies = 30 }
                : t with { Owner = winner }).ToValueArray(),
        };
    }

    /// <summary>The country the hero of <see cref="MissionOneConquestShort"/> strikes from.</summary>
    public const string MissionOrigin = "china";

    /// <summary>The country the hero of <see cref="MissionOneConquestShort"/> conquers: the one that fulfils their mission.</summary>
    public const string MissionPrey = "mongolia";

    /// <summary>
    /// A 2-human game in Ataque of round 1 where the active seat (the hero) is ONE conquest short of their secret mission (objective 3:
    /// the whole of Asia and two countries of South America): they hold all of Asia but <see cref="MissionPrey"/> (one army of the
    /// other seat) and two countries of South America, striking from <see cref="MissionOrigin"/> with 6 armies. The other seat holds the
    /// rest of the board, so the conquest neither eliminates them nor comes near the common objective.
    /// </summary>
    public static GameState MissionOneConquestShort(long seed = 5)
    {
        var dealt = FinishInitialPlacement(DealHumans(seed, 2));
        var hero = dealt.ActiveSeat;
        var other = 1 - hero;
        var asia = Map.Continents.Single(c => c.Id == "asia").TerritoryIds.Where(id => id != MissionPrey);
        var southAmerica = Map.Continents.Single(c => c.Id == "america-del-sur").TerritoryIds.Take(2);
        var held = asia.Concat(southAmerica).ToHashSet();

        return dealt with
        {
            Participants = dealt.Participants.Select(p => p.Seat == hero ? p with { Objective = new Objective.Occupation(3) } : p).ToValueArray(),
            Territories = dealt.Territories
                .Select(t => held.Contains(t.Id)
                    ? t with { Owner = hero, Armies = t.Id == MissionOrigin ? 6 : 3 }
                    : t with { Owner = other, Armies = 1 })
                .ToValueArray(),
        };
    }

    /// <summary>
    /// <see cref="MissionOneConquestShort"/> with a BOT as the hero (the other seat stays human) and a seed under which its strike takes
    /// <see cref="MissionPrey"/>: the strike from <see cref="MissionOrigin"/> is the ONLY attack the bot can make (every other country it
    /// holds has one army), so the policy finds it and the conquest fulfils the mission.
    /// </summary>
    public static GameState BotOneConquestShort()
    {
        var oneShort = MissionOneConquestShort();
        var hero = oneShort.ActiveSeat;
        var shaped = oneShort with
        {
            Participants = oneShort.Participants.Select(p => p.Seat == hero ? p with { Kind = ParticipantKind.Bot } : p).ToValueArray(),
            Territories = oneShort.Territories.Select(t => t.Owner == hero && t.Id != MissionOrigin ? t with { Armies = 1 } : t).ToValueArray(),
        };

        for (var seed = 1L; seed <= 500; seed++)
        {
            var candidate = shaped with { Rng = new RngState(seed, 0) };
            var attacked = GameEngine.Apply(candidate, new Attack(hero, MissionOrigin, MissionPrey), Map);
            if (attacked.IsSuccess && attacked.Value.Events.OfType<TerritoryConquered>().Any())
            {
                return candidate;
            }
        }

        throw new InvalidOperationException("No seed conquers.");
    }

    /// <summary>
    /// A table of <paramref name="participants"/> humans in Ataque of the first round where the active seat (the hero) is ONE conquest short
    /// of their mission (as in <see cref="MissionOneConquestShort"/>) and holds <paramref name="heroCountries"/> countries (eight armies each,
    /// ten in <see cref="MissionOrigin"/>); the first other seat holds the prey, the rest of the board is shared by the others (the second
    /// other seat first), one army each.
    /// </summary>
    public static GameState MissionTable(int participants, int heroCountries)
    {
        var dealt = FinishInitialPlacement(DealHumans(5, participants));
        var hero = dealt.ActiveSeat;
        var others = dealt.TableOrder.Where(seat => seat != hero).ToArray();
        var asia = Map.Continents.Single(c => c.Id == "asia").TerritoryIds.Where(id => id != MissionPrey);
        var southAmerica = Map.Continents.Single(c => c.Id == "america-del-sur").TerritoryIds.Take(2);
        var mine = asia.Concat(southAmerica).Concat(Map.Territories.Select(t => t.Id).Where(id => id != MissionPrey)).Distinct().Take(heroCountries).ToHashSet();
        var rest = Map.Territories.Select(t => t.Id).Where(id => !mine.Contains(id) && id != MissionPrey).ToList();

        return dealt with
        {
            Participants = dealt.Participants.Select(p => p.Seat == hero ? p with { Objective = new Objective.Occupation(3) } : p).ToValueArray(),
            Territories = dealt.Territories
                .Select(t => mine.Contains(t.Id) ? t with { Owner = hero, Armies = t.Id == MissionOrigin ? 10 : 8 }
                    : t.Id == MissionPrey ? t with { Owner = others[0], Armies = 1 }
                    : t with { Owner = others[(1 + rest.IndexOf(t.Id)) % others.Length], Armies = 1 })
                .ToValueArray(),
        };
    }

    /// <summary>The state right after the conquest that fulfils the mission (the attacks are repeated until the dice give the country): the occupation and the decision are both pending.</summary>
    public static GameState JustFulfilled(GameState oneConquestShort)
    {
        var state = oneConquestShort;
        var hero = state.ActiveSeat;
        for (var attacks = 0; state.Turn.PendingConquest is null; attacks++)
        {
            Assert.True(attacks < 20, "The dice never gave the country.");
            state = Advance(state, new Attack(hero, MissionOrigin, MissionPrey));
        }

        return state;
    }

    /// <summary>The state with the occupation decided: only the mission decision is pending.</summary>
    public static GameState Deciding(GameState oneConquestShort)
    {
        var fulfilled = JustFulfilled(oneConquestShort);

        return Advance(fulfilled, new MoveAfterConquest(fulfilled.ActiveSeat, 3));
    }

    /// <summary>The countries of <see cref="OneConquestAway"/>: the origin (the stack of 30) and the target (the last country of the loser).</summary>
    public static (string Y, string X) FrontOf(GameState oneConquestAway, int winner) =>
        (oneConquestAway.Territories.Single(t => t.Armies == 30).Id, oneConquestAway.Territories.Single(t => t.Armies == 1 && t.Owner != winner).Id);

    /// <summary>How many steps the bot of this state takes before its turn ends (a bot that holds the turn at the start of Ataque of the first round).</summary>
    public static int BotTurnLength(GameState state)
    {
        var policy = new HeuristicBotPolicy(Map);
        var bot = state.ActiveSeat;
        var steps = 0;

        while (state.ActiveSeat == bot && state.Phase != GamePhase.Finished && steps < 200)
        {
            (state, _) = HttpGame.ApplyMirrored(state, policy.Next(state, LegalMoves.For(state, Map)));
            steps++;
        }

        return steps;
    }
}
