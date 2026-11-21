using Teg.Api;
using Teg.Infrastructure;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddTegInfrastructure(builder.Configuration);
builder.Services.AddHostedService<DevelopmentDatabaseMigrator>();

var app = builder.Build();

app.Run();

// Exposed for WebApplicationFactory in Teg.Api.IntegrationTests.
public partial class Program;
