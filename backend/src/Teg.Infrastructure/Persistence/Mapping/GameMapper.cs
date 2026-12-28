using Teg.Application.Views;
using Teg.Domain.Collections;
using Teg.Domain.Rng;
using Teg.Domain.State;
using Teg.Infrastructure.Persistence.Entities;

namespace Teg.Infrastructure.Persistence.Mapping;

/// <summary>
/// A <see cref="GameState"/> to the rows of its tables and back. PURE (no database, no clock: the time comes in as a parameter), so it
/// is tested on its own: what goes in comes out EQUAL. <see cref="Apply"/> brings rows that already exist (maybe tracked by EF) up to
/// a new state touching only what differs, so EF writes only what changed; the rows of the board and of the hands are keyed
/// (country id, seat, card id) and carry their position, so the state never depends on the order rows come back in.
/// </summary>
internal static class GameMapper
{
    /// <summary>The rows of a game that has just been created.</summary>
    public static GameEntity NewEntity(Guid id, GameState state, DateTimeOffset now)
    {
        var entity = new GameEntity { Id = id, CreatedAt = now };
        Apply(entity, state, now);

        return entity;
    }

    /// <summary>Brings the rows up to <paramref name="state"/>. The participants and the board of a saved game cannot change.</summary>
    public static void Apply(GameEntity entity, GameState state, DateTimeOffset now)
    {
        entity.Version = state.Version;
        entity.Status = state.Phase == GamePhase.Finished ? GameStatus.Finished : GameStatus.Active;
        entity.Phase = state.Phase;
        entity.RngSeed = state.Rng.Seed;
        entity.RngDraws = state.Rng.Draws;
        entity.PlacementRound = state.PlacementRound;
        entity.Round = state.Round;
        entity.FirstSeat = state.FirstSeat;
        entity.ActiveSeat = state.ActiveSeat;
        entity.Ranking = state.Ranking.ToArray();
        entity.WinnerSeat = state.Winner;
        entity.WinReason = state.WinReason;
        entity.ClosedBy = state.ClosedBy;
        entity.TurnContext = TurnDocument.Write(state.Turn);
        entity.UpdatedAt = now;

        ApplyParticipants(entity, state);
        ApplyTerritories(entity, state);
        ApplyCards(entity, state);
    }

    /// <summary>The state the rows hold.</summary>
    public static GameState ToState(GameEntity entity)
    {
        var hands = entity.Cards
            .Where(card => card.Location == CardLocation.Hand)
            .ToLookup(card => card.HolderSeat!.Value);

        return new GameState(
            entity.Version,
            new RngState(entity.RngSeed, entity.RngDraws),
            entity.Phase,
            entity.PlacementRound,
            entity.Round,
            entity.FirstSeat,
            entity.ActiveSeat,
            entity.Ranking.ToValueArray(),
            entity.Participants
                .OrderBy(row => row.Seat)
                .Select(row => ToParticipant(row, hands[row.Seat]))
                .ToValueArray(),
            entity.Territories
                .OrderBy(row => row.Position)
                .Select(row => new TerritoryState(row.TerritoryId, row.OwnerSeat, row.Armies))
                .ToValueArray())
        {
            Turn = TurnDocument.Read(entity.TurnContext),
            Deck = new Deck(Pile(entity, CardLocation.Draw), Pile(entity, CardLocation.Discard)),
            Winner = entity.WinnerSeat,
            WinReason = entity.WinReason,
            ClosedBy = entity.ClosedBy,
        };
    }

    private static Participant ToParticipant(ParticipantEntity row, IEnumerable<CardEntity> hand) =>
        new(row.Seat, row.Name, row.Kind, row.Color, row.Eliminated)
        {
            TradesDone = row.TradesDone,
            Objective = ToObjective(row),
            Stats = new ParticipantStats(row.CountriesConquered, row.Eliminations, row.ArmiesPlaced, row.CardsEarned),
            MissionFulfilledRound = row.MissionFulfilledRound,
            Cards = hand.OrderBy(card => card.Position).Select(card => new HeldCard(card.TerritoryId, card.BonusClaimed)).ToValueArray(),
        };

    private static ValueArray<string> Pile(GameEntity entity, CardLocation location) =>
        entity.Cards
            .Where(card => card.Location == location)
            .OrderBy(card => card.Position)
            .Select(card => card.TerritoryId)
            .ToValueArray();

    private static Objective ToObjective(ParticipantEntity row) => row.ObjectiveType switch
    {
        ObjectiveType.None => Objective.None,
        ObjectiveType.Common => Objective.Common,
        ObjectiveType.Occupation => new Objective.Occupation(row.ObjectiveNumber!.Value),
        ObjectiveType.Destruction => new Objective.Destruction(row.ObjectiveNumber!.Value, row.ObjectiveTargetColor!.Value),
        _ => throw new InvalidOperationException($"Unknown objective type {row.ObjectiveType}."),
    };

    private static (ObjectiveType Type, int? Number, PlayerColor? Target) Split(Objective objective) => objective switch
    {
        Objective.NoObjective => (ObjectiveType.None, null, null),
        Objective.CommonObjective => (ObjectiveType.Common, null, null),
        Objective.Occupation occupation => (ObjectiveType.Occupation, occupation.Number, null),
        Objective.Destruction destruction => (ObjectiveType.Destruction, destruction.Number, destruction.Target),
        _ => throw new InvalidOperationException($"Unknown objective {objective.GetType().Name}."),
    };

    private static void ApplyParticipants(GameEntity entity, GameState state)
    {
        var rows = entity.Participants.ToDictionary(row => row.Seat);
        RequireSameKeys(rows.Keys, state.Participants.Select(p => p.Seat), "participants");

        foreach (var participant in state.Participants)
        {
            if (!rows.TryGetValue(participant.Seat, out var row))
            {
                row = new ParticipantEntity { GameId = entity.Id, Seat = participant.Seat };
                entity.Participants.Add(row);
            }

            var (type, number, target) = Split(participant.Objective);
            row.Name = participant.Name;
            row.Kind = participant.Kind;
            row.Color = participant.Color;
            row.Eliminated = participant.Eliminated;
            row.TradesDone = participant.TradesDone;
            row.ObjectiveType = type;
            row.ObjectiveNumber = number;
            row.ObjectiveTargetColor = target;
            row.MissionFulfilledRound = participant.MissionFulfilledRound;
            row.CountriesConquered = participant.Stats.CountriesConquered;
            row.Eliminations = participant.Stats.Eliminations;
            row.ArmiesPlaced = participant.Stats.ArmiesPlaced;
            row.CardsEarned = participant.Stats.CardsEarned;
        }
    }

    private static void ApplyTerritories(GameEntity entity, GameState state)
    {
        var rows = entity.Territories.ToDictionary(row => row.TerritoryId);
        RequireSameKeys(rows.Keys, state.Territories.Select(t => t.Id), "countries");

        for (var position = 0; position < state.Territories.Count; position++)
        {
            var territory = state.Territories[position];
            if (!rows.TryGetValue(territory.Id, out var row))
            {
                row = new TerritoryEntity { GameId = entity.Id, TerritoryId = territory.Id };
                entity.Territories.Add(row);
            }

            row.Position = position;
            row.OwnerSeat = territory.Owner;
            row.Armies = territory.Armies;
        }
    }

    private static void ApplyCards(GameEntity entity, GameState state)
    {
        var wanted = new Dictionary<string, (CardLocation Location, int Position, int? Holder, bool Claimed)>();

        void Place(string card, CardLocation location, int position, int? holder = null, bool claimed = false)
        {
            if (!wanted.TryAdd(card, (location, position, holder, claimed)))
            {
                throw new InvalidOperationException($"The card {card} is in two places at once.");
            }
        }

        for (var position = 0; position < state.Deck.Draw.Count; position++)
        {
            Place(state.Deck.Draw[position], CardLocation.Draw, position);
        }

        for (var position = 0; position < state.Deck.Discard.Count; position++)
        {
            Place(state.Deck.Discard[position], CardLocation.Discard, position);
        }

        foreach (var participant in state.Participants)
        {
            for (var position = 0; position < participant.Cards.Count; position++)
            {
                var held = participant.Cards[position];
                Place(held.TerritoryId, CardLocation.Hand, position, participant.Seat, held.BonusClaimed);
            }
        }

        var rows = entity.Cards.ToDictionary(row => row.TerritoryId);
        foreach (var gone in rows.Where(pair => !wanted.ContainsKey(pair.Key)).Select(pair => pair.Value))
        {
            entity.Cards.Remove(gone);
        }

        foreach (var (card, place) in wanted)
        {
            if (!rows.TryGetValue(card, out var row))
            {
                row = new CardEntity { GameId = entity.Id, TerritoryId = card };
                entity.Cards.Add(row);
            }

            row.Location = place.Location;
            row.Position = place.Position;
            row.HolderSeat = place.Holder;
            row.BonusClaimed = place.Claimed;
        }
    }

    /// <summary>The rows of a game that already has some must be exactly those of the state: who plays and what the board is never change.</summary>
    private static void RequireSameKeys<TKey>(IEnumerable<TKey> saved, IEnumerable<TKey> incoming, string what)
        where TKey : notnull
    {
        var savedKeys = saved.ToHashSet();
        if (savedKeys.Count > 0 && !savedKeys.SetEquals(incoming))
        {
            throw new InvalidOperationException($"The {what} of a saved game cannot change.");
        }
    }
}
