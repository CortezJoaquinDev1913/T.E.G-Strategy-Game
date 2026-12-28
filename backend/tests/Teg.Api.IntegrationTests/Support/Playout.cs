using Teg.Domain;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Rng;
using Teg.Domain.Rules;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>
/// Whole games played by a seeded random policy that picks ONLY from <see cref="LegalMoves.For"/> (a small copy of the driver of the
/// Domain tests): the persistence tests save every step of them. Every command goes through <see cref="GameEngine.Apply"/> and must
/// be accepted.
/// </summary>
internal static class Playout
{
    /// <summary>One accepted command: the state it started from, the command, and what the engine made of it.</summary>
    internal sealed record Step(int Index, GameState Before, GameCommand Command, Transition After);

    /// <summary>
    /// Plays from <paramref name="start"/> until somebody wins or <paramref name="maxCommands"/> were played. Lazy: the caller saves
    /// after every step. A <paramref name="conqueror"/> seat plays to win, so that whole games end in victory.
    /// </summary>
    public static IEnumerable<Step> Run(GameState start, long choiceSeed, int maxCommands, int? conqueror = null, bool keepPlaying = true)
    {
        var player = new RandomPlayer(choiceSeed, conqueror, keepPlaying);
        var state = start;

        for (var index = 0; index < maxCommands && state.Phase != GamePhase.Finished; index++)
        {
            var moves = LegalMoves.For(state, Map);
            Assert.True(moves.HasMoves, $"Stuck at step {index} (version {state.Version}, {state.Phase}, seat {state.ActiveSeat}).");

            var command = player.Next(state, moves);
            var after = ApplyOk(state, command);

            yield return new Step(index, state, command, after);
            state = after.State;
        }
    }
}

/// <summary>
/// The random policy: trades when it must (and now and then when it may), places on random countries (mostly on the frontier), attacks
/// four times out of five, occupies with a random legal count, regroups a random legal count. The <paramref name="conqueror"/> seat plays
/// to win: it trades whenever it can, puts every pool on its strongest frontier country, attacks only with an advantage of two armies,
/// occupies with as many as it may, and regroups its biggest interior stack to the frontier. Every seat answers
/// <paramref name="keepPlaying"/> when a fulfilled mission asks (always "Sí, quiero" unless a test wants the game to end by a "No, paso"),
/// and it only gets to answer once the occupation of the conquest that fulfilled it is decided.
/// </summary>
internal sealed class RandomPlayer(long choiceSeed, int? conqueror = null, bool keepPlaying = true)
{
    private readonly SeededRng _choices = new(choiceSeed);

    public GameCommand Next(GameState state, LegalMoveSet moves) =>
        moves.MissionDecision ? new DecideAfterMission(moves.Seat, keepPlaying)
        : state.ActiveSeat == conqueror ? Conquer(state, moves) : state.Phase switch
        {
            GamePhase.InitialPlacement => PlaceInitially(state, moves),
            GamePhase.Reinforcement => Reinforce(state, moves),
            GamePhase.Attack => AttackOrDecide(state, moves),
            GamePhase.Regroup => RegroupOrEnd(moves),
            _ => throw new InvalidOperationException($"Nothing to play in {state.Phase}."),
        };

    private GameCommand Conquer(GameState state, LegalMoveSet moves)
    {
        var seat = moves.Seat;
        int ArmiesIn(string id) => state.FindTerritory(id)!.Armies;

        switch (state.Phase)
        {
            case GamePhase.InitialPlacement or GamePhase.Reinforcement:
                return moves.Trades.Count > 0
                    ? new TradeCards(seat, moves.Trades[0].Cards)
                    : moves.Place(moves.Pools.Select(pool => new ArmyPlacement(Strongest(state, pool.TerritoryIds), pool.Armies)));

            case GamePhase.Attack when moves.Occupation is { } range:
                return new MoveAfterConquest(seat, range.Max);

            case GamePhase.Attack:
                var best = moves.Attacks
                    .Where(option => ArmiesIn(option.From) >= ArmiesIn(option.To) + 2)
                    .MaxBy(option => ArmiesIn(option.From) - ArmiesIn(option.To));

                if (best is not null)
                {
                    return new Attack(seat, best.From, best.To);
                }

                return moves.CanStartRegroup ? new StartRegroup(seat) : new EndTurn(seat);

            default:
                var march = moves.Regroups
                    .Where(option => IsFrontier(state, option.To) && !IsFrontier(state, option.From))
                    .MaxBy(option => option.MaxArmies);

                return march is null ? new EndTurn(seat) : new Regroup(seat, march.From, march.To, march.MaxArmies);
        }
    }

    private static bool IsFrontier(GameState state, string id) =>
        Map.Neighbors(id).Any(neighbour => state.FindTerritory(neighbour)!.Owner != state.ActiveSeat);

    private static string Strongest(GameState state, ValueArray<string> ids)
    {
        var frontier = ids.Where(id => IsFrontier(state, id)).ToArray();

        return (frontier.Length > 0 ? frontier : ids.ToArray()).MaxBy(id => state.FindTerritory(id)!.Armies)!;
    }

    private GameCommand PlaceInitially(GameState state, LegalMoveSet moves)
    {
        var pool = moves.Pools.Single();

        return moves.Place(Spread(state, pool.Armies, pool.TerritoryIds));
    }

    private GameCommand Reinforce(GameState state, LegalMoveSet moves)
    {
        if (moves.Trades.Count > 0 && (moves.TradeMandatory || _choices.NextInt(3) == 0))
        {
            return new TradeCards(moves.Seat, moves.Trades[_choices.NextInt(moves.Trades.Count)].Cards);
        }

        Assert.True(moves.CanPlace, "Nothing to trade and nothing to place in Refuerzo.");

        if (_choices.NextInt(4) == 0)
        {
            var pool = moves.Pools[_choices.NextInt(moves.Pools.Count)]; // only a part of one pool: the rest waits
            return moves.Place(Spread(state, 1 + _choices.NextInt(pool.Armies), pool.TerritoryIds));
        }

        return moves.Place(moves.Pools.SelectMany(pool => Spread(state, pool.Armies, pool.TerritoryIds)));
    }

    private GameCommand AttackOrDecide(GameState state, LegalMoveSet moves)
    {
        if (moves.Occupation is { } range)
        {
            return new MoveAfterConquest(moves.Seat, range.Min + _choices.NextInt(range.Max - range.Min + 1));
        }

        if (moves.Attacks.Count > 0 && _choices.NextInt(5) != 0)
        {
            var attack = _choices.NextInt(4) == 0
                ? moves.Attacks[_choices.NextInt(moves.Attacks.Count)]
                : moves.Attacks.MinBy(option => state.FindTerritory(option.To)!.Armies)!;

            return new Attack(moves.Seat, attack.From, attack.To);
        }

        return moves.CanStartRegroup && _choices.NextInt(2) == 0 ? new StartRegroup(moves.Seat) : new EndTurn(moves.Seat);
    }

    private GameCommand RegroupOrEnd(LegalMoveSet moves)
    {
        if (moves.Regroups.Count > 0 && _choices.NextInt(3) != 0)
        {
            var option = moves.Regroups[_choices.NextInt(moves.Regroups.Count)];

            return new Regroup(moves.Seat, option.From, option.To, 1 + _choices.NextInt(option.MaxArmies));
        }

        return new EndTurn(moves.Seat);
    }

    private List<ArmyPlacement> Spread(GameState state, int armies, ValueArray<string> territories)
    {
        var all = territories.ToArray();
        var frontier = all.Where(id => IsFrontier(state, id)).ToArray();
        var placements = new List<ArmyPlacement>();

        for (var left = armies; left > 0;)
        {
            var candidates = frontier.Length > 0 && _choices.NextInt(4) != 0 ? frontier : all;
            var chunk = _choices.NextInt(2) == 0 ? left : 1 + _choices.NextInt(left);
            placements.Add(new ArmyPlacement(candidates[_choices.NextInt(candidates.Length)], chunk));
            left -= chunk;
        }

        return placements;
    }
}
