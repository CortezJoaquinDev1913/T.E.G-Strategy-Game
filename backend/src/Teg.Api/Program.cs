using Teg.Api;
using Teg.Api.Endpoints;
using Teg.Api.Errors;
using Teg.Infrastructure;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddTegInfrastructure(builder.Configuration);
builder.Services.AddHostedService<DevelopmentDatabaseMigrator>();
builder.Services.AddTegApi();

var app = builder.Build();

// Whatever escapes an endpoint, and every empty 4xx/5xx of the pipeline, is answered as a ProblemDetails (RFC 9457).
app.UseExceptionHandler(errors => errors.Run(Problems.WriteExceptionAsync));
app.UseStatusCodePages(status => Problems.WriteStatusAsync(status.HttpContext));

app.MapOpenApi(); // /openapi/v1.json
app.MapTegApi();

app.Run();

// Exposed for WebApplicationFactory in Teg.Api.IntegrationTests.
public partial class Program;
