using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Teg.Application.Ports;
using Teg.Application.Views;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.State;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>
/// The store of games in memory, for the tests of the HTTP contract that need no database (a small copy of the fake of the Application
/// tests: a test project does not reference another). It obeys the contract of <see cref="IGameRepository"/>: the command id is judged
/// first, then the version, and nothing changes unless it answers <see cref="SaveOutcome.Saved"/>.
/// </summary>
internal sealed class InMemoryGames : IGameRepository
{
    private sealed class Entry(GameState state)
    {
        public GameState State { get; set; } = state;

        public List<StoredEvent> Events { get; } = [];

        public HashSet<Guid> Commands { get; } = [];
    }

    private readonly Dictionary<Guid, Entry> _games = [];

    public GameState State(Guid id) => _games[id].State;

    public IReadOnlyList<StoredEvent> Stored(Guid id) => _games[id].Events;

    /// <summary>
    /// A game as the store may hold it at some moment: this state, and when <paramref name="history"/> is given, those events already
    /// saved as the history of ONE command (which moves the version one up, as every saved command does).
    /// </summary>
    public async Task<Guid> SeedAsync(GameState state, params GameEvent[] history)
    {
        var id = await AddAsync(state);
        if (history.Length > 0)
        {
            var saved = await SaveAsync(id, new GameChange(state.Version, state with { Version = state.Version + 1 }, history, Guid.NewGuid(), state.ActiveSeat));
            Assert.Equal(SaveOutcome.Saved, saved);
        }

        return id;
    }

    public Task<Guid> AddAsync(GameState initial, CancellationToken ct = default)
    {
        var id = Guid.NewGuid();
        _games[id] = new Entry(initial);

        return Task.FromResult(id);
    }

    public Task<GameState?> FindAsync(Guid id, CancellationToken ct = default) =>
        Task.FromResult(_games.TryGetValue(id, out var entry) ? entry.State : null);

    public Task<bool> CommandAppliedAsync(Guid gameId, Guid commandId, CancellationToken ct = default) =>
        Task.FromResult(_games.TryGetValue(gameId, out var entry) && entry.Commands.Contains(commandId));

    public Task<SaveOutcome> SaveAsync(Guid gameId, GameChange change, CancellationToken ct = default)
    {
        var entry = _games[gameId];
        if (entry.Commands.Contains(change.CommandId))
        {
            return Task.FromResult(SaveOutcome.AlreadyApplied);
        }

        if (entry.State.Version != change.ExpectedVersion)
        {
            return Task.FromResult(SaveOutcome.VersionConflict);
        }

        entry.State = change.NewState;
        foreach (var @event in change.Events)
        {
            entry.Events.Add(new StoredEvent(entry.Events.Count + 1, change.NewState.Version, change.CommandId, change.ActorSeat, @event));
        }

        entry.Commands.Add(change.CommandId);

        return Task.FromResult(SaveOutcome.Saved);
    }

    public Task<IReadOnlyList<GameSummary>> ListAsync(GameStatus? status, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<GameSummary>>(_games
            .Select(pair => GameSummary.From(pair.Key, pair.Value.State))
            .Where(summary => status is null || summary.Status == status)
            .ToArray());

    public Task<IReadOnlyList<StoredEvent>> EventsAsync(Guid gameId, int afterSeq, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<StoredEvent>>(_games[gameId].Events.Where(e => e.Seq > afterSeq).ToArray());
}

/// <summary>
/// The REAL host (the real <c>Program</c>: endpoints, JSON contract, OpenAPI, error handling) over a store in memory, so the contract
/// can be tested with no database and no Docker. What these tests cannot say is what PostgreSQL does: that is the job of the tests
/// that derive from <see cref="ApiTest"/>.
/// </summary>
internal sealed class OfflineApi : IDisposable
{
    private readonly WebApplicationFactory<Program> _factory;
    private readonly HttpClient _client;

    public OfflineApi()
    {
        Games = new InMemoryGames();
        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureAppConfiguration((_, configuration) =>
                configuration.AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:Teg"] = "Host=localhost;Database=never_opened" }));
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IGameRepository>();
                services.AddSingleton<IGameRepository>(Games);
            });
        });
        _client = _factory.CreateClient();
    }

    public InMemoryGames Games { get; }

    public void Dispose()
    {
        _client.Dispose();
        _factory.Dispose();
    }

    public async Task<Reply> GetAsync(string url)
    {
        using var response = await _client.GetAsync(url);

        return await ReplyOf(response);
    }

    public async Task<Reply> PostAsync(string url, object body)
    {
        using var content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        using var response = await _client.PostAsync(url, content);

        return await ReplyOf(response);
    }

    private static async Task<Reply> ReplyOf(HttpResponseMessage response) =>
        new(response.StatusCode, await response.Content.ReadAsStringAsync(), response.Content.Headers.ContentType?.MediaType, response.Headers.Location);

    // ---- the vocabulary of the game ------------------------------------------------------------------------------------------------

    public static string GameUrl(Guid id, string tail = "") => $"/api/games/{id}{tail}";

    /// <summary>Submits a command against the version the game has now (or the one given).</summary>
    public async Task<Reply> SubmitAsync(Guid id, GameCommand command, int? expectedVersion = null, Guid? commandId = null)
    {
        var version = expectedVersion ?? Games.State(id).Version;

        return await PostAsync(
            GameUrl(id, "/actions"),
            new { expectedVersion = version, commandId = commandId ?? Guid.NewGuid(), command = (object)ApiTest.Wire(command) });
    }

    /// <summary>The names of the events an answer or a history carries, in order.</summary>
    public static string[] EventTypes(JsonNode events) =>
        [.. events.AsArray().Select(e => (e!["type"] ?? e["event"]!["type"])!.GetValue<string>())];
}
