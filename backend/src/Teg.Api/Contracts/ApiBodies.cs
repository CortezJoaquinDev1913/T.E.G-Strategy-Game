using System.Text.Json.Serialization;
using Teg.Application.Views;
using Teg.Domain.State;

namespace Teg.Api.Contracts;

// ---- requests -----------------------------------------------------------------------------------------------------------------

/// <summary>One row of "Nueva partida".</summary>
public sealed record ParticipantBody(string Name, ParticipantKind Kind, PlayerColor Color);

/// <summary>A new game: 2 to 4 participants in table order, at least one human, different colours. The seed is optional (the server draws one) and is never shown.</summary>
public sealed record CreateGameBody(IReadOnlyList<ParticipantBody> Participants, long? Seed = null);

/// <summary>An action: the command, made against <c>expectedVersion</c> of the game, with an id of its own (<c>commandId</c>) so that repeating it is harmless.</summary>
public sealed record SubmitActionBody(int ExpectedVersion, Guid CommandId, ApiCommand Command);

/// <summary>A bot step. The version is optional: when it is given and the game has moved on, nothing is played.</summary>
public sealed record BotTurnBody(int? ExpectedVersion = null);

/// <summary>Which games the list shows (the default is <c>Active</c>).</summary>
public enum GameStatusFilter
{
    Active,
    Finished,
    All,
}

/// <summary>The <c>status</c> of the query string: one of <see cref="GameStatusFilter"/>, in any case (<c>active</c>, <c>Finished</c>...).</summary>
public readonly record struct GameStatusQuery(GameStatusFilter Value)
{
    public static bool TryParse(string? text, IFormatProvider? provider, out GameStatusQuery query)
    {
        var parsed = Enum.TryParse<GameStatusFilter>(text, ignoreCase: true, out var value) && Enum.IsDefined(value)
            && !int.TryParse(text, out _); // a number is not a name
        query = new GameStatusQuery(parsed ? value : default);

        return parsed;
    }
}

// ---- responses ----------------------------------------------------------------------------------------------------------------

/// <summary>An accepted action: the game after it and its events (public form).</summary>
public sealed record ActionResponse(GameView Game, IReadOnlyList<ApiEvent> Events);

/// <summary>One bot step: the game after it, its events (public form) and the command the bot played.</summary>
public sealed record BotTurnResponse(GameView Game, IReadOnlyList<ApiEvent> Events, ApiCommand Command);

/// <summary>
/// An event of the history of a game, with its place in it. <c>seq</c> is the position among the events that ARE shown (1, 2, 3 ...,
/// never a hole: a hole would tell what is not shown), and <c>version</c> the version of the game after its action, minus the earlier
/// actions that showed nothing.
/// </summary>
public sealed record HistoryEntry(int Seq, int Version, Guid CommandId, int ActorSeat, ApiEvent Event);

/// <summary>
/// What an error looks like (RFC 9457 ProblemDetails, <c>application/problem+json</c>). <c>code</c> is the most specific stable code
/// (<c>VERSION_CONFLICT</c>, <c>WRONG_PHASE</c>, <c>NO_HUMAN_PARTICIPANT</c>, ...), <c>kind</c> the family of it (<c>VALIDATION</c>,
/// <c>NOT_FOUND</c>, <c>VERSION_CONFLICT</c>, <c>ALREADY_APPLIED</c>, <c>RULE_VIOLATION</c>, <c>NOT_BOT_TURN</c>, <c>INTERNAL_ERROR</c>).
/// <c>game</c> is only present for <c>ALREADY_APPLIED</c>: the game as it is now.
/// </summary>
public sealed record ApiProblem(
    string Type,
    string Title,
    int Status,
    string Detail,
    string Code,
    string Kind,
    string TraceId,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] GameView? Game = null);

// ---- legal moves --------------------------------------------------------------------------------------------------------------

public sealed record PlacementPoolView(string? ContinentId, int Armies, IReadOnlyList<string> TerritoryIds);

public sealed record TradeOptionView(IReadOnlyList<string> Cards, int Armies);

public sealed record AttackOptionView(string From, string To);

public sealed record OccupationRangeView(int Min, int Max);

public sealed record RegroupOptionView(string From, string To, int MaxArmies);

/// <summary>
/// What the ACTIVE participant can do now (descriptors, not every combination). <c>missionDecision</c> is set when they fulfilled their
/// secret mission and must answer (<c>DecideAfterMission</c>, either answer) before anything else: it is then the only thing they can do.
/// </summary>
public sealed record LegalMovesView(
    int Seat,
    GamePhase Phase,
    bool CanEndTurn,
    bool CanStartRegroup,
    bool CanPlace,
    bool MustPlaceAll,
    bool TradeMandatory,
    bool HasMoves,
    IReadOnlyList<PlacementPoolView> Pools,
    IReadOnlyList<TradeOptionView> Trades,
    IReadOnlyList<AttackOptionView> Attacks,
    OccupationRangeView? Occupation,
    bool MissionDecision,
    IReadOnlyList<RegroupOptionView> Regroups);

// ---- the map ------------------------------------------------------------------------------------------------------------------

/// <summary>The symbol of a country card (the strings of <c>docs/mapa.json</c>).</summary>
public enum MapCardSymbol
{
    [JsonStringEnumMemberName("galeon")]
    Galeon,

    [JsonStringEnumMemberName("globo")]
    Globo,

    [JsonStringEnumMemberName("canon")]
    Canon,
}

/// <summary>How two countries touch (the strings of <c>docs/mapa.json</c>): both count as adjacent for attacking and regrouping.</summary>
public enum MapBorderType
{
    [JsonStringEnumMemberName("land")]
    Land,

    [JsonStringEnumMemberName("bridge")]
    Bridge,
}

public sealed record MapContinentView(string Id, string Name, int Bonus, IReadOnlyList<string> Territories);

public sealed record MapTerritoryView(string Id, string Name, string Continent, MapCardSymbol Symbol);

public sealed record MapBorderView(string A, string B, MapBorderType Type);

/// <summary>The board, built from the same definition the rules engine plays on.</summary>
public sealed record MapView(
    IReadOnlyList<MapContinentView> Continents,
    IReadOnlyList<MapTerritoryView> Territories,
    IReadOnlyList<MapBorderView> Borders);
