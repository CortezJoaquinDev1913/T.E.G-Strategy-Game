using System.Text.Json;
using Teg.Domain.Collections;
using Teg.Domain.State;

namespace Teg.Infrastructure.Persistence.Mapping;

internal sealed record ContinentPoolDocument(string ContinentId, int Armies);

internal sealed record PendingConquestDocument(string From, string To);

internal sealed record RegroupQuotaDocument(string TerritoryId, int Movable);

/// <summary>
/// The <c>turn_context</c> column: what belongs to the current turn, as a document of its own (not the domain's record, so the stored
/// format can stay stable while the domain evolves). A property that is missing from an older document reads as its default.
/// </summary>
internal sealed record TurnDocument(
    int FreeArmies,
    List<ContinentPoolDocument> ContinentPools,
    int ConquestsThisTurn,
    PendingConquestDocument? PendingConquest,
    List<RegroupQuotaDocument> RegroupQuotas,
    int BotActions,
    bool MissionDecisionPending = false)
{
    public static string Write(TurnContext turn) =>
        JsonSerializer.Serialize(
            new TurnDocument(
                turn.FreeArmies,
                turn.ContinentPools.Select(pool => new ContinentPoolDocument(pool.ContinentId, pool.Armies)).ToList(),
                turn.ConquestsThisTurn,
                turn.PendingConquest is { } pending ? new PendingConquestDocument(pending.From, pending.To) : null,
                turn.RegroupQuotas.Select(quota => new RegroupQuotaDocument(quota.TerritoryId, quota.Movable)).ToList(),
                turn.BotActions,
                turn.MissionDecisionPending),
            PersistenceJson.Options);

    public static TurnContext Read(string json)
    {
        var document = JsonSerializer.Deserialize<TurnDocument>(json, PersistenceJson.Options)
            ?? throw new InvalidOperationException("The turn document of a game is empty.");

        return new TurnContext(
            document.FreeArmies,
            (document.ContinentPools ?? []).Select(pool => new ContinentPool(pool.ContinentId, pool.Armies)).ToValueArray())
        {
            ConquestsThisTurn = document.ConquestsThisTurn,
            PendingConquest = document.PendingConquest is { } pending ? new PendingConquest(pending.From, pending.To) : null,
            RegroupQuotas = (document.RegroupQuotas ?? []).Select(quota => new RegroupQuota(quota.TerritoryId, quota.Movable)).ToValueArray(),
            BotActions = document.BotActions,
            MissionDecisionPending = document.MissionDecisionPending,
        };
    }
}
