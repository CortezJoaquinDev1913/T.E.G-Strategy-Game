using System.Diagnostics;
using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Options;
using Teg.Api.Contracts;
using Teg.Application;
using Teg.Application.Views;

namespace Teg.Api.Errors;

/// <summary>
/// Every error the API answers is an RFC 9457 ProblemDetails (<c>application/problem+json</c>, <see cref="ApiProblem"/>) written HERE:
/// the use cases' refusals (<see cref="ErrorKind"/> mapped to a status in ONE place), the requests that are not what the contract
/// asks for (400), the routes and methods that do not exist, and the failures nobody expected (500, with nothing of the failure in
/// the body: the exception is logged, the client gets a trace id).
/// </summary>
internal static class Problems
{
    public const string ContentType = "application/problem+json";

    public const string InternalError = "INTERNAL_ERROR";
    public const string MalformedRequest = "VALIDATION";

    /// <summary>The HTTP status of a refusal: the ONE place where <see cref="ErrorKind"/> meets HTTP.</summary>
    public static int StatusOf(ErrorKind kind) => kind switch
    {
        ErrorKind.NotFound => StatusCodes.Status404NotFound,
        ErrorKind.Validation => StatusCodes.Status400BadRequest,
        ErrorKind.VersionConflict or ErrorKind.AlreadyApplied => StatusCodes.Status409Conflict,
        ErrorKind.RuleViolation or ErrorKind.NotBotTurn => StatusCodes.Status422UnprocessableEntity,
        _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown error kind."),
    };

    private static string TitleOf(ErrorKind kind) => kind switch
    {
        ErrorKind.NotFound => "The game does not exist",
        ErrorKind.Validation => "The request is not valid",
        ErrorKind.VersionConflict => "The game has moved on",
        ErrorKind.AlreadyApplied => "The action was already applied",
        ErrorKind.RuleViolation => "The rules do not allow that",
        ErrorKind.NotBotTurn => "It is not a bot's turn",
        _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown error kind."),
    };

    /// <summary>A use case's refusal as a response. <paramref name="current"/> is the game as it is now (only for <c>ALREADY_APPLIED</c>).</summary>
    public static IResult Of(UseCaseError error, GameView? current = null) =>
        new ProblemResult(StatusOf(error.Kind), TitleOf(error.Kind), error.Message, error.Code, error.Type, current);

    /// <summary>A request that is not what the contract asks for (a body that is not JSON of the right shape, a query value that does not parse).</summary>
    public static IResult Malformed(string detail) =>
        new ProblemResult(StatusCodes.Status400BadRequest, "The request is not valid", detail, MalformedRequest, ErrorCodes.Validation, null);

    /// <summary>The kind (family of codes) of a status that no use case produced: a missing route, a verb that is not allowed, a media type...</summary>
    private static (string Code, string Kind, string Title) OfStatus(int status) => status switch
    {
        StatusCodes.Status400BadRequest => (MalformedRequest, ErrorCodes.Validation, "The request is not valid"),
        StatusCodes.Status404NotFound => (ErrorCodes.NotFound, ErrorCodes.NotFound, "There is nothing here"),
        StatusCodes.Status405MethodNotAllowed => ("METHOD_NOT_ALLOWED", "METHOD_NOT_ALLOWED", "That method is not allowed here"),
        StatusCodes.Status413PayloadTooLarge => ("PAYLOAD_TOO_LARGE", "PAYLOAD_TOO_LARGE", "The request is too large"),
        StatusCodes.Status415UnsupportedMediaType => ("UNSUPPORTED_MEDIA_TYPE", "UNSUPPORTED_MEDIA_TYPE", "The request must be JSON"),
        >= 500 => (InternalError, InternalError, "Something went wrong"),
        _ => ($"HTTP_{status}", $"HTTP_{status}", "The request could not be served"),
    };

    /// <summary>The empty answers of the pipeline (404 of a route that does not exist, 405, 415...) get a body, too.</summary>
    public static Task WriteStatusAsync(HttpContext context)
    {
        var status = context.Response.StatusCode;
        var (code, kind, title) = OfStatus(status);
        var detail = status == StatusCodes.Status404NotFound ? $"There is nothing at {context.Request.Path}." : title;

        return new ProblemResult(status, title, detail, code, kind, null).ExecuteAsync(context);
    }

    /// <summary>Whatever escaped the endpoints: a bad request is a 400, everything else a 500 that says nothing about the failure.</summary>
    public static async Task WriteExceptionAsync(HttpContext context)
    {
        var failure = context.Features.Get<IExceptionHandlerFeature>()?.Error;
        IResult problem = failure switch
        {
            BadHttpRequestException { StatusCode: StatusCodes.Status400BadRequest } bad => Malformed(DescribeBadRequest(bad)),
            BadHttpRequestException bad => StatusProblem(bad.StatusCode),
            JsonException json => Malformed(DescribeJson(json)),
            _ => StatusProblem(StatusCodes.Status500InternalServerError, "An unexpected error occurred. It has been logged; quote the trace id if you report it."),
        };

        await problem.ExecuteAsync(context);
    }

    private static IResult StatusProblem(int status, string? detail = null)
    {
        var (code, kind, title) = OfStatus(status);

        return new ProblemResult(status, title, detail ?? title, code, kind, null);
    }

    // The messages of the framework name CLR types and parameters: what the client needs is only WHERE the request is wrong.
    private static string DescribeBadRequest(BadHttpRequestException bad) =>
        bad.InnerException is JsonException json
            ? DescribeJson(json)
            : "The request is not valid: a value of the query string, or the body, is missing or has the wrong shape.";

    private static string DescribeJson(JsonException json) =>
        json.Path is { Length: > 0 } path && path != "$"
            ? $"The request body is not valid JSON of the expected shape (at {path})."
            : "The request body is not valid JSON of the expected shape.";

    /// <summary>A problem as a response: written with the JSON options of the API, as <c>application/problem+json</c>.</summary>
    private sealed class ProblemResult(int status, string title, string detail, string code, string kind, GameView? game) : IResult
    {
        public Task ExecuteAsync(HttpContext httpContext)
        {
            var body = new ApiProblem(
                $"urn:teg:problem:{kind.ToLowerInvariant().Replace('_', '-')}",
                title,
                status,
                detail,
                code,
                kind,
                Activity.Current?.Id ?? httpContext.TraceIdentifier,
                game);
            var options = httpContext.RequestServices.GetRequiredService<IOptions<JsonOptions>>().Value.SerializerOptions;
            httpContext.Response.StatusCode = status;

            return httpContext.Response.WriteAsJsonAsync(body, options, ContentType);
        }
    }
}
