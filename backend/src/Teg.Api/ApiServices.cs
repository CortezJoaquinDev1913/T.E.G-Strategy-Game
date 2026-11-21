using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http.Json;
using Teg.Application.Bots;
using Teg.Application.UseCases;
using Teg.Domain.Map;

namespace Teg.Api;

/// <summary>What the API itself registers: the rules' map, the use cases, the bot, the JSON contract and the OpenAPI document.</summary>
public static class ApiServices
{
    /// <summary>The name of the OpenAPI document: it is served at <c>/openapi/v1.json</c>.</summary>
    public const string OpenApiDocument = "v1";

    public static IServiceCollection AddTegApi(this IServiceCollection services)
    {
        // The board is immutable: ONE definition for the whole process, the one the rules engine plays on.
        services.AddSingleton(MapDefinition.LoadEmbedded());
        services.AddSingleton<IBotPolicy>(provider =>
            new HeuristicBotPolicy(provider.GetRequiredService<MapDefinition>(), HeuristicBotPolicy.DefaultMaxActionsPerTurn));

        // Use cases are scoped: they share the request's repository (and so its database context).
        services.AddScoped<CreateGame>();
        services.AddScoped<SubmitAction>();
        services.AddScoped<GetGame>();
        services.AddScoped<GetLegalMoves>();
        services.AddScoped<ListGames>();
        services.AddScoped<GetHistory>();
        services.AddScoped<BotTurn>();

        services.ConfigureHttpJsonOptions(options => ConfigureJson(options.SerializerOptions));

        // A request that does not bind is an exception (BadHttpRequestException) in EVERY environment, so that it is answered by the
        // same ProblemDetails handler everywhere, not only in Development.
        services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = true);

        services.AddOpenApi(OpenApiDocument, OpenApiSetup.Configure);

        return services;
    }

    /// <summary>
    /// The JSON contract: camelCase names, enums as their names (a number is refused), strict numbers, the <c>type</c> of a command may
    /// come anywhere in its object, and what the types say is enforced (a missing property or a <c>null</c> where none is allowed is a
    /// 400, not a default value).
    /// </summary>
    internal static void ConfigureJson(JsonSerializerOptions options)
    {
        options.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
        options.Converters.Add(new JsonStringEnumConverter(allowIntegerValues: false));
        options.NumberHandling = JsonNumberHandling.Strict;
        options.AllowOutOfOrderMetadataProperties = true;
        options.RespectNullableAnnotations = true;
        options.RespectRequiredConstructorParameters = true;
    }
}
