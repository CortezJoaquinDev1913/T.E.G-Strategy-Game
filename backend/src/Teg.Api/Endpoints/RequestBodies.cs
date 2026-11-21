using System.Text.Json;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Options;

namespace Teg.Api.Endpoints;

/// <summary>
/// Reads the JSON body of a request by hand, so that EVERY way a body can be wrong is a 400 ProblemDetails (a failure of the framework's
/// own binding is not always a <see cref="JsonException"/>: a command without its <c>type</c> is a <see cref="NotSupportedException"/> of the
/// serializer, and would be a 500). The endpoints declare their bodies to OpenAPI with <c>Accepts</c>.
/// </summary>
internal static class RequestBodies
{
    /// <summary>The body as a <typeparamref name="T"/>. A missing, empty, non-JSON or ill-shaped body is a <see cref="BadHttpRequestException"/> (400, or 415 for a media type that is not JSON).</summary>
    public static async Task<T> ReadRequiredAsync<T>(this HttpRequest request, CancellationToken ct)
        where T : class =>
        await request.ReadAsync<T>(ct) ?? throw new BadHttpRequestException("The request needs a JSON body.", StatusCodes.Status400BadRequest);

    /// <summary>The body as a <typeparamref name="T"/>, or <c>null</c> when the request has no body at all. A body that is there must be right.</summary>
    public static async Task<T?> ReadOptionalAsync<T>(this HttpRequest request, CancellationToken ct)
        where T : class =>
        request.ContentLength == 0 ? null : await request.ReadAsync<T>(ct);

    private static async Task<T?> ReadAsync<T>(this HttpRequest request, CancellationToken ct)
        where T : class
    {
        if (!request.HasJsonContentType())
        {
            throw new BadHttpRequestException("The request body must be application/json.", StatusCodes.Status415UnsupportedMediaType);
        }

        var options = request.HttpContext.RequestServices.GetRequiredService<IOptions<JsonOptions>>().Value.SerializerOptions;
        try
        {
            return await request.ReadFromJsonAsync<T>(options, ct);
        }
        catch (Exception failure) when (failure is JsonException or NotSupportedException)
        {
            throw new BadHttpRequestException("The request body does not have the expected shape.", StatusCodes.Status400BadRequest, failure);
        }
    }
}
