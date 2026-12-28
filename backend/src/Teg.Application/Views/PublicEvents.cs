using Teg.Application.Ports;
using Teg.Domain.Collections;
using Teg.Domain.Events;

namespace Teg.Application.Views;

/// <summary>
/// The events as the whole table may read them (R§2, R§8). The store keeps the full record (a replay needs it); what is shown hides
/// which card was drawn or inherited and drops what would reveal a secret: the announcement that a destruction objective became the
/// common one, and the two private events of the missions (the latch of a fulfilled one and the answer to the decision it opened),
/// which nobody may see until the game is over.
/// </summary>
public static class PublicEvents
{
    /// <summary>What replaces the id of a card the table may not see.</summary>
    public const string HiddenCard = "";

    /// <summary>The public form of an event, or <c>null</c> when the table must not see it at all.</summary>
    public static GameEvent? Of(GameEvent gameEvent) => gameEvent switch
    {
        ObjectiveFellBackToCommon or MissionFulfilled or MissionDecisionMade => null,
        CardAwarded awarded => awarded with { Card = HiddenCard },
        ParticipantEliminated eliminated => eliminated with
        {
            InheritedCards = eliminated.InheritedCards.Select(_ => HiddenCard).ToValueArray(),
        },
        _ => gameEvent,
    };

    /// <summary>The public form of every event that is shown, in order.</summary>
    public static IReadOnlyList<GameEvent> OfAll(IEnumerable<GameEvent> events) =>
        events.Select(Of).OfType<GameEvent>().ToArray();

    /// <summary>
    /// The history the table reads, built from the WHOLE stored history of a game (the numbering starts at its first event): the events
    /// that are shown, in their public form, numbered again without holes.
    /// <para>
    /// The store numbers every event, the hidden ones too, and every action raises the version of the game. Showing those numbers
    /// would leak what is hidden: a hole right after a conquest says that a mission was fulfilled, and a version that no event of the
    /// history has says that its action (the answer "Sí, quiero") showed nothing. So <c>Seq</c> is the position among the events
    /// that are shown, and <c>Version</c> is the version minus the actions BEFORE it that showed nothing. A game with nothing hidden
    /// keeps the numbers of the store, so an event never changes its numbers when the game goes on (a cursor a client kept stays valid).
    /// </para>
    /// </summary>
    public static IReadOnlyList<StoredEvent> OfStored(IEnumerable<StoredEvent> events)
    {
        var history = events.ToArray();
        var showsNothing = history
            .GroupBy(stored => stored.Version)
            .Where(action => action.All(stored => Of(stored.Event) is null))
            .Select(action => action.Key)
            .ToArray();

        return history
            .Select(stored => Of(stored.Event) is { } shown ? stored with { Event = shown } : null)
            .OfType<StoredEvent>()
            .Select((stored, position) => stored with
            {
                Seq = position + 1,
                Version = stored.Version - showsNothing.Count(version => version < stored.Version),
            })
            .ToArray();
    }
}
