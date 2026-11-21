using Teg.Api.Contracts;
using Teg.Api.Errors;
using Teg.Api.Mapping;
using Teg.Application;
using Teg.Application.Bots;
using Teg.Application.UseCases;
using Teg.Application.Views;
using Teg.Domain.Map;

namespace Teg.Api.Endpoints;

/// <summary>
/// The HTTP face of the game, under <c>/api</c>. Every endpoint is thin: it turns the request into the Application's request, runs
/// ONE use case and turns the outcome into a response; refusals go through <see cref="Problems"/>. There is no game logic here.
/// </summary>
internal static class GamesEndpoints
{
    private const string Json = "application/json";
    private const string ProblemJson = Problems.ContentType;

    public static IEndpointRouteBuilder MapTegApi(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api");

        api.MapPost("/games", CreateAsync)
            .WithName("createGame").WithSummary("Creates a game (2 to 4 participants, at least one human).").WithTags("Games")
            .Accepts<CreateGameBody>(Json)
            .Produces<GameView>(StatusCodes.Status201Created, Json)
            .Produces<ApiProblem>(StatusCodes.Status400BadRequest, ProblemJson);

        api.MapGet("/games", ListAsync)
            .WithName("listGames").WithSummary("The games, the most recently changed first (active ones by default).").WithTags("Games")
            .Produces<IReadOnlyList<GameSummary>>(StatusCodes.Status200OK, Json)
            .Produces<ApiProblem>(StatusCodes.Status400BadRequest, ProblemJson);

        api.MapGet("/games/{id:guid}", GetAsync)
            .WithName("getGame").WithSummary("A game: its public state and the private part of the active participant.").WithTags("Games")
            .Produces<GameView>(StatusCodes.Status200OK, Json)
            .Produces<ApiProblem>(StatusCodes.Status404NotFound, ProblemJson);

        api.MapGet("/games/{id:guid}/legal-moves", LegalMovesAsync)
            .WithName("getLegalMoves").WithSummary("What the active participant can do now.").WithTags("Games")
            .Produces<LegalMovesView>(StatusCodes.Status200OK, Json)
            .Produces<ApiProblem>(StatusCodes.Status404NotFound, ProblemJson);

        api.MapPost("/games/{id:guid}/actions", SubmitAsync)
            .WithName("submitAction").WithSummary("Makes ONE action: a command against an expected version of the game.").WithTags("Games")
            .Accepts<SubmitActionBody>(Json)
            .Produces<ActionResponse>(StatusCodes.Status200OK, Json)
            .Produces<ApiProblem>(StatusCodes.Status400BadRequest, ProblemJson)
            .Produces<ApiProblem>(StatusCodes.Status404NotFound, ProblemJson)
            .Produces<ApiProblem>(StatusCodes.Status409Conflict, ProblemJson)
            .Produces<ApiProblem>(StatusCodes.Status422UnprocessableEntity, ProblemJson);

        api.MapPost("/games/{id:guid}/bot-turn", BotTurnAsync)
            .WithName("botTurn").WithSummary("Plays ONE step of the active bot (the body is optional).").WithTags("Games")
            .Accepts<BotTurnBody>(isOptional: true, Json)
            .Produces<BotTurnResponse>(StatusCodes.Status200OK, Json)
            .Produces<ApiProblem>(StatusCodes.Status400BadRequest, ProblemJson)
            .Produces<ApiProblem>(StatusCodes.Status404NotFound, ProblemJson)
            .Produces<ApiProblem>(StatusCodes.Status409Conflict, ProblemJson)
            .Produces<ApiProblem>(StatusCodes.Status422UnprocessableEntity, ProblemJson);

        api.MapGet("/games/{id:guid}/events", EventsAsync)
            .WithName("getEvents").WithSummary("The public history of a game, after a sequence number.").WithTags("Games")
            .Produces<IReadOnlyList<HistoryEntry>>(StatusCodes.Status200OK, Json)
            .Produces<ApiProblem>(StatusCodes.Status400BadRequest, ProblemJson)
            .Produces<ApiProblem>(StatusCodes.Status404NotFound, ProblemJson);

        api.MapGet("/map", (MapDefinition map) => TypedResults.Ok(map.ToApi()))
            .WithName("getMap").WithSummary("The board: continents, countries and borders.").WithTags("Map")
            .Produces<MapView>(StatusCodes.Status200OK, Json);

        return app;
    }

    private static async Task<IResult> CreateAsync(HttpRequest request, CreateGame createGame, CancellationToken ct)
    {
        var body = await request.ReadRequiredAsync<CreateGameBody>(ct);
        var created = await createGame.ExecuteAsync(new CreateGameRequest(body.Participants.ToDomain(), body.Seed), ct);

        return created.IsSuccess
            ? TypedResults.Created($"/api/games/{created.Value.Id}", created.Value)
            : Problems.Of(created.Error);
    }

    private static async Task<IResult> ListAsync(ListGames listGames, CancellationToken ct, GameStatusQuery? status = null)
    {
        GameStatus? only = (status?.Value ?? GameStatusFilter.Active) switch
        {
            GameStatusFilter.Active => GameStatus.Active,
            GameStatusFilter.Finished => GameStatus.Finished,
            _ => null,
        };

        return TypedResults.Ok(await listGames.ExecuteAsync(only, ct));
    }

    private static async Task<IResult> GetAsync(Guid id, GetGame getGame, CancellationToken ct)
    {
        var game = await getGame.ExecuteAsync(id, ct);

        return game.IsSuccess ? TypedResults.Ok(game.Value) : Problems.Of(game.Error);
    }

    private static async Task<IResult> LegalMovesAsync(Guid id, GetLegalMoves getLegalMoves, CancellationToken ct)
    {
        var moves = await getLegalMoves.ExecuteAsync(id, ct);

        return moves.IsSuccess ? TypedResults.Ok(moves.Value.ToApi()) : Problems.Of(moves.Error);
    }

    private static async Task<IResult> SubmitAsync(Guid id, HttpRequest request, SubmitAction submitAction, GetGame getGame, CancellationToken ct)
    {
        var body = await request.ReadRequiredAsync<SubmitActionBody>(ct);
        var submitted = await submitAction.ExecuteAsync(new SubmitActionRequest(id, body.ExpectedVersion, body.CommandId, body.Command.ToDomain()), ct);

        return submitted.IsSuccess
            ? TypedResults.Ok(new ActionResponse(submitted.Value.Game, submitted.Value.Events.ToApi()))
            : await RefusalAsync(submitted.Error, id, getGame, ct);
    }

    private static async Task<IResult> BotTurnAsync(Guid id, HttpRequest request, BotTurn botTurn, GetGame getGame, CancellationToken ct)
    {
        var body = await request.ReadOptionalAsync<BotTurnBody>(ct);
        var step = await botTurn.ExecuteAsync(new BotTurnRequest(id, body?.ExpectedVersion), ct);

        return step.IsSuccess
            ? TypedResults.Ok(new BotTurnResponse(step.Value.Game, step.Value.Events.ToApi(), step.Value.Command.ToApi()))
            : await RefusalAsync(step.Error, id, getGame, ct);
    }

    private static async Task<IResult> EventsAsync(Guid id, GetHistory getHistory, CancellationToken ct, int afterSeq = 0)
    {
        var history = await getHistory.ExecuteAsync(id, afterSeq, ct);

        return history.IsSuccess
            ? TypedResults.Ok(history.Value.Select(entry => entry.ToApi()).ToArray())
            : Problems.Of(history.Error);
    }

    /// <summary>
    /// A refusal of an action. A repeat (<c>ALREADY_APPLIED</c>) carries the game as it is NOW, so that the client that lost the answer
    /// of the first attempt can carry on from it without a second request.
    /// </summary>
    private static async Task<IResult> RefusalAsync(UseCaseError error, Guid id, GetGame getGame, CancellationToken ct)
    {
        if (error.Kind != ErrorKind.AlreadyApplied)
        {
            return Problems.Of(error);
        }

        var current = await getGame.ExecuteAsync(id, ct);

        return Problems.Of(error, current.IsSuccess ? current.Value : null);
    }
}
