using Teg.Application.Bots;
using Teg.Domain.Collections;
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
