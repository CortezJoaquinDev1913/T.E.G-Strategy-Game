using Teg.Application.Ports;
using Teg.Domain;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Map;
using Teg.Domain.Rules;
using Teg.Domain.Setup;
using Teg.Domain.State;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>
/// Builders of the integration tests (a test project does not reference another, so this is a small copy of what the Application tests
/// use). Games are dealt by the real <c>GameSetup.Create</c>; later states are reached with real commands through the engine.
/// </summary>
internal static class Games
{
    public const ParticipantKind H = ParticipantKind.Human;

    public const ParticipantKind B = ParticipantKind.Bot;

    /// <summary>The real board (docs/mapa.json), loaded once.</summary>
    public static readonly MapDefinition Map = MapDefinition.LoadEmbedded();

    private static readonly PlayerColor[] TableColors =
        [PlayerColor.Azul, PlayerColor.Rojo, PlayerColor.Negro, PlayerColor.Amarillo, PlayerColor.Verde];

    public static IReadOnlyList<ParticipantSetup> Table(params ParticipantKind[] kinds) =>
        kinds.Select((kind, seat) => new ParticipantSetup($"Jugador {seat + 1}", kind, TableColors[seat])).ToArray();

    /// <summary>A freshly dealt game (initial placement, round 1) with these kinds around the table.</summary>
    public static GameState Deal(long seed, params ParticipantKind[] kinds)
    {
        var created = GameSetup.Create(new GameOptions(Table(kinds)), seed, Map);
        Assert.True(created.IsSuccess, created.IsSuccess ? null : created.Error.Message);

        return created.Value;
    }

    /// <summary>A freshly dealt game of <paramref name="participants"/> humans.</summary>
    public static GameState DealHumans(long seed, int participants) =>
        Deal(seed, Enumerable.Repeat(H, participants).ToArray());

    /// <summary>The command of the active participant that places the first pool whole on one of its countries (initial placement or Refuerzo).</summary>
    public static GameCommand WholePool(GameState state, int country = 0)
    {
        var moves = LegalMoves.For(state, Map);
        var pool = moves.Pools[0];

        return moves.Place([new ArmyPlacement(pool.TerritoryIds[country], pool.Armies)]);
    }

    public static Transition ApplyOk(GameState state, GameCommand command)
    {
        var applied = GameEngine.Apply(state, command, Map);
        Assert.True(applied.IsSuccess, applied.IsSuccess ? null : $"{applied.Error.Code}: {applied.Error.Message}");

        return applied.Value;
    }

    public static GameState Advance(GameState state, GameCommand command) => ApplyOk(state, command).State;

    /// <summary>What the Application would hand to the repository for this command: the new state, its events, a command id, the actor.</summary>
    public static GameChange ChangeFor(GameState before, GameCommand command, Guid? commandId = null)
    {
        var transition = ApplyOk(before, command);

        return new GameChange(before.Version, transition.State, transition.Events, commandId ?? Guid.NewGuid(), command.Seat);
    }

    /// <summary>Every participant places their two pools: the game is now in the hostilities round, in Ataque.</summary>
    public static GameState FinishInitialPlacement(GameState state)
    {
        while (state.Phase == GamePhase.InitialPlacement)
        {
            state = Advance(state, WholePool(state));
        }

        return state;
    }
}
