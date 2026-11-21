using System.Text.Json;
using Teg.Domain.Events;

namespace Teg.Infrastructure.Persistence.Mapping;

/// <summary>
/// Events to and from their stored form: the NAME of the event record (the discriminator column) and its JSON payload. The kinds are
/// found by reflection over the domain's <see cref="GameEvent"/> subtypes, so a new event is stored without touching this class (a
/// test fails until the new kind has a sample, so it cannot be forgotten). The name is the stable contract of the stored history:
/// renaming an event record means migrating the rows.
/// </summary>
internal static class EventSerializer
{
    private static readonly IReadOnlyDictionary<string, Type> TypesByName = typeof(GameEvent).Assembly
        .GetTypes()
        .Where(type => type is { IsAbstract: false } && type.IsSubclassOf(typeof(GameEvent)))
        .ToDictionary(type => type.Name);

    public static IReadOnlyCollection<Type> KnownTypes => TypesByName.Values.ToArray();

    public static string TypeOf(GameEvent gameEvent) => gameEvent.GetType().Name;

    public static string Serialize(GameEvent gameEvent) =>
        JsonSerializer.Serialize(gameEvent, gameEvent.GetType(), PersistenceJson.Options);

    public static GameEvent Deserialize(string type, string payload)
    {
        if (!TypesByName.TryGetValue(type, out var eventType))
        {
            throw new InvalidOperationException($"The history holds an event of an unknown kind '{type}'.");
        }

        return (GameEvent)(JsonSerializer.Deserialize(payload, eventType, PersistenceJson.Options)
            ?? throw new InvalidOperationException($"The payload of an event '{type}' is empty."));
    }
}
