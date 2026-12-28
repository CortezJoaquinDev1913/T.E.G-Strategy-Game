using System.Reflection;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;
using Teg.Api.Contracts;

namespace Teg.Api;

/// <summary>
/// The OpenAPI document (<c>/openapi/v1.json</c>): what phase 17 feeds to <c>openapi-typescript</c>. The built-in generator already
/// describes the commands and the events as a union with a <c>discriminator</c> (<c>type</c>, with a mapping) whose members carry a
/// one-value <c>type</c> enum. Four touches make it a union a generator can turn into a DISCRIMINATED UNION in TypeScript:
/// the members are named after their own type (not <c>ApiCommandAttackCommand</c>), the union is <c>oneOf</c> (the members are
/// exclusive), each member REQUIRES its <c>type</c> (a literal that is not optional is what narrows), and enumerations say they are
/// strings (and no <c>null</c> is one of their values: the nullability of a field is the field's).
/// </summary>
internal static class OpenApiSetup
{
    public static void Configure(OpenApiOptions options)
    {
        options.CreateSchemaReferenceId = typeInfo => IsMemberOfUnion(typeInfo.Type)
            ? typeInfo.Type.Name
            : OpenApiOptions.CreateDefaultSchemaReferenceId(typeInfo);

        options.AddDocumentTransformer((document, _, _) =>
        {
            document.Info.Title = "T.E.G. Strategy Game API";
            document.Info.Version = "v1";
            document.Info.Description = "Local hotseat game of T.E.G.: games, actions, bot steps and history.";

            // Every member of a union REQUIRES its discriminator: done here, on the finished components, because the generator hands the
            // member schemas to the schema transformers as the union itself.
            foreach (var name in UnionMembers().Select(member => member.Name))
            {
                if (document.Components?.Schemas?.TryGetValue(name, out var member) == true && member is OpenApiSchema schema)
                {
                    schema.Type = JsonSchemaType.Object;
                    (schema.Required ??= new HashSet<string>()).Add("type");
                }
            }

            // An enumeration is a string and nothing else: the generator lets `null` into the values of the one a nullable property
            // shares (GameView.winReason), but whether a field may be empty is said by the field itself, and a `null` among the names
            // would turn into a member of the enumeration in the generated types.
            foreach (var schema in document.Components?.Schemas?.Values.OfType<OpenApiSchema>().ToArray() ?? [])
            {
                if (schema.Enum?.Any(value => value is null) == true)
                {
                    schema.Enum = [.. schema.Enum.Where(value => value is not null)];
                    schema.Type = JsonSchemaType.String;
                }
            }

            return Task.CompletedTask;
        });

        options.AddSchemaTransformer((schema, context, _) =>
        {
            var type = context.JsonTypeInfo.Type;
            if (type == typeof(ApiCommand) || type == typeof(ApiEvent))
            {
                schema.OneOf = schema.AnyOf;
                schema.AnyOf = null;

                // The generator builds the mapping with its own names for the members: point it at the names they really have.
                if (schema.Discriminator is { } discriminator && context.JsonTypeInfo.PolymorphismOptions is { } polymorphism)
                {
                    discriminator.Mapping = polymorphism.DerivedTypes.ToDictionary(
                        derived => $"{derived.TypeDiscriminator}",
                        derived => new OpenApiSchemaReference(derived.DerivedType.Name));
                }
            }
            else if (type.IsEnum && schema.Type is null)
            {
                schema.Type = JsonSchemaType.String;
            }

            return Task.CompletedTask;
        });

        // The status of the list is read in any case, so it is a string of the query; the document says which words it takes.
        options.AddOperationTransformer((operation, _, _) =>
        {
            if (operation.OperationId == "listGames" && operation.Parameters?.FirstOrDefault(p => p.Name == "status") is OpenApiParameter status)
            {
                status.Schema = new OpenApiSchema
                {
                    Type = JsonSchemaType.String,
                    Enum = [.. Enum.GetNames<GameStatusFilter>().Select(name => (JsonNode)JsonValue.Create(name)!)],
                    Default = JsonValue.Create(nameof(GameStatusFilter.Active)),
                };
            }

            return Task.CompletedTask;
        });
    }

    private static bool IsMemberOfUnion(Type type) => UnionMembers().Contains(type);

    /// <summary>The members of the two unions: the types named by their <c>[JsonDerivedType]</c>.</summary>
    private static IEnumerable<Type> UnionMembers() =>
        new[] { typeof(ApiCommand), typeof(ApiEvent) }
            .SelectMany(union => union.GetCustomAttributes<JsonDerivedTypeAttribute>())
            .Select(member => member.DerivedType);
}
