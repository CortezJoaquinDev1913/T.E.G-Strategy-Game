using Teg.Api.Contracts;
using Teg.Application.Views;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.Map;
using Teg.Domain.Rules;
using Teg.Domain.Setup;
using Teg.Domain.State;

namespace Teg.Api.Mapping;

/// <summary>
/// The ONE place where the wire contract (<c>Teg.Api.Contracts</c>) and the rules engine's types meet. Nothing here decides anything:
/// each member is a field-by-field copy, so a new command or event that is not listed fails loudly instead of being half-mapped.
/// </summary>
internal static class ApiMapping
{
    // ---- requests -> domain ------------------------------------------------------------------------------------------------------

    public static IReadOnlyList<ParticipantSetup> ToDomain(this IReadOnlyList<ParticipantBody> participants) =>
        participants.Select(p => new ParticipantSetup(p.Name, p.Kind, p.Color)).ToArray();

    public static GameCommand ToDomain(this ApiCommand command) => command switch
    {
        PlaceInitialArmiesCommand c => new PlaceInitialArmies(c.Seat, c.Placements.ToDomain()),
        PlaceReinforcementsCommand c => new PlaceReinforcements(c.Seat, c.Placements.ToDomain()),
        TradeCardsCommand c => new TradeCards(c.Seat, c.Cards.ToValueArray()),
        StartRegroupCommand c => new StartRegroup(c.Seat),
        AttackCommand c => new Attack(c.Seat, c.From, c.To),
        RegroupCommand c => new Regroup(c.Seat, c.From, c.To, c.Armies),
        MoveAfterConquestCommand c => new MoveAfterConquest(c.Seat, c.Armies),
        DecideAfterMissionCommand c => new DecideAfterMission(c.Seat, c.KeepPlaying),
        EndTurnCommand c => new EndTurn(c.Seat),
        _ => throw new ArgumentException($"Unknown command {command.GetType().Name}.", nameof(command)),
    };

    private static ValueArray<ArmyPlacement> ToDomain(this IReadOnlyList<Placement> placements) =>
        placements.Select(p => new ArmyPlacement(p.TerritoryId, p.Armies)).ToValueArray();

    // ---- domain -> responses -----------------------------------------------------------------------------------------------------

    public static ApiCommand ToApi(this GameCommand command) => command switch
    {
        PlaceInitialArmies c => new PlaceInitialArmiesCommand(c.Seat, c.Placements.ToApi()),
        PlaceReinforcements c => new PlaceReinforcementsCommand(c.Seat, c.Placements.ToApi()),
        TradeCards c => new TradeCardsCommand(c.Seat, [.. c.Cards]),
        StartRegroup c => new StartRegroupCommand(c.Seat),
        Attack c => new AttackCommand(c.Seat, c.From, c.To),
        Regroup c => new RegroupCommand(c.Seat, c.From, c.To, c.Armies),
        MoveAfterConquest c => new MoveAfterConquestCommand(c.Seat, c.Armies),
        DecideAfterMission c => new DecideAfterMissionCommand(c.Seat, c.KeepPlaying),
        EndTurn c => new EndTurnCommand(c.Seat),
        _ => throw new ArgumentException($"Unknown command {command.GetType().Name}.", nameof(command)),
    };

    private static Placement[] ToApi(this IEnumerable<ArmyPlacement> placements) =>
        [.. placements.Select(p => new Placement(p.TerritoryId, p.Armies))];

    /// <summary>
    /// The events as the contract has them. They arrive in their PUBLIC form (<see cref="PublicEvents"/> has already masked the cards and
    /// dropped the objective fallback and the two private events of the missions); an event that must never be shown has no counterpart
    /// here, so it cannot slip through: it is refused loudly, as a second safety net behind the filter. A <c>GameWon</c> that carries no
    /// closer (a game that finished before the score existed) was closed by its winner.
    /// </summary>
    public static ApiEvent ToApi(this GameEvent gameEvent) => gameEvent switch
    {
        InitialArmiesPlaced e => new InitialArmiesPlacedEvent(e.Seat, e.PlacementRound, e.Placements.ToApi()),
        ReinforcementPoolComputed e => new ReinforcementPoolComputedEvent(
            e.Seat, e.CountryArmies, [.. e.ContinentBonuses.Select(pool => new ContinentPoolView(pool.ContinentId, pool.Armies))]),
        ReinforcementsPlaced e => new ReinforcementsPlacedEvent(e.Seat, e.Placements.ToApi()),
        CardsTraded e => new CardsTradedEvent(e.Seat, [.. e.Cards], e.Armies),
        CardAwarded e => new CardAwardedEvent(e.Seat, e.Card),
        BonusArmiesPlaced e => new BonusArmiesPlacedEvent(e.Seat, e.TerritoryId, e.Armies),
        AttackResolved e => new AttackResolvedEvent(e.Seat, e.From, e.To, [.. e.AttackerDice], [.. e.DefenderDice], e.AttackerLosses, e.DefenderLosses),
        TerritoryConquered e => new TerritoryConqueredEvent(e.Seat, e.From, e.To, e.PreviousOwner),
        ParticipantEliminated e => new ParticipantEliminatedEvent(e.Eliminated, e.By, [.. e.InheritedCards]),
        GameWon e => new GameWonEvent(e.Seat, e.Reason, e.ClosedBy ?? e.Seat, e.ByScore),
        ArmiesMovedAfterConquest e => new ArmiesMovedAfterConquestEvent(e.Seat, e.From, e.To, e.Armies),
        ArmiesRegrouped e => new ArmiesRegroupedEvent(e.Seat, e.From, e.To, e.Armies),
        PhaseChanged e => new PhaseChangedEvent(e.Seat, e.From, e.To),
        TurnStarted e => new TurnStartedEvent(e.Seat, e.Round, e.Phase),
        TurnEnded e => new TurnEndedEvent(e.Seat),
        RoundAdvanced e => new RoundAdvancedEvent(e.Round),
        _ => throw new ArgumentException($"The event {gameEvent.GetType().Name} is not part of the public contract.", nameof(gameEvent)),
    };

    public static IReadOnlyList<ApiEvent> ToApi(this IEnumerable<GameEvent> events) => [.. events.Select(e => e.ToApi())];

    public static LegalMovesView ToApi(this LegalMoveSet moves) => new(
        moves.Seat,
        moves.Phase,
        moves.CanEndTurn,
        moves.CanStartRegroup,
        moves.CanPlace,
        moves.MustPlaceAll,
        moves.TradeMandatory,
        moves.HasMoves,
        [.. moves.Pools.Select(pool => new PlacementPoolView(pool.ContinentId, pool.Armies, [.. pool.TerritoryIds]))],
        [.. moves.Trades.Select(trade => new TradeOptionView([.. trade.Cards], trade.Armies))],
        [.. moves.Attacks.Select(attack => new AttackOptionView(attack.From, attack.To))],
        moves.Occupation is { } range ? new OccupationRangeView(range.Min, range.Max) : null,
        moves.MissionDecision,
        [.. moves.Regroups.Select(regroup => new RegroupOptionView(regroup.From, regroup.To, regroup.MaxArmies))]);

    public static MapView ToApi(this MapDefinition map) => new(
        [.. map.Continents.Select(c => new MapContinentView(c.Id, c.Name, c.Bonus, [.. c.TerritoryIds]))],
        [.. map.Territories.Select(t => new MapTerritoryView(t.Id, t.Name, t.ContinentId, t.Symbol.ToApi()))],
        [.. map.Borders.Select(b => new MapBorderView(b.A, b.B, b.Kind.ToApi()))]);

    private static MapCardSymbol ToApi(this CardSymbol symbol) => symbol switch
    {
        CardSymbol.Galeon => MapCardSymbol.Galeon,
        CardSymbol.Globo => MapCardSymbol.Globo,
        CardSymbol.Canon => MapCardSymbol.Canon,
        _ => throw new ArgumentOutOfRangeException(nameof(symbol), symbol, "Unknown card symbol."),
    };

    private static MapBorderType ToApi(this BorderKind kind) => kind switch
    {
        BorderKind.Land => MapBorderType.Land,
        BorderKind.Bridge => MapBorderType.Bridge,
        _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown border kind."),
    };

    public static HistoryEntry ToApi(this Teg.Application.Ports.StoredEvent stored) =>
        new(stored.Seq, stored.Version, stored.CommandId, stored.ActorSeat, stored.Event.ToApi());
}
