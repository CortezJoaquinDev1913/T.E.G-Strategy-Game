namespace Teg.Api.IntegrationTests.Support;

// The HTTP tests, in several collections so that they run at the same time as each other (and as the persistence ones): each test has
// a database of its own, so nothing is shared but the container.

[CollectionDefinition(Name)]
public sealed class PostgresApiCreateCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres-api-create";
}

[CollectionDefinition(Name)]
public sealed class PostgresApiReadCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres-api-read";
}

[CollectionDefinition(Name)]
public sealed class PostgresApiActionsCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres-api-actions";
}

[CollectionDefinition(Name)]
public sealed class PostgresApiConflictsCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres-api-conflicts";
}

[CollectionDefinition(Name)]
public sealed class PostgresApiResumeCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres-api-resume";
}

[CollectionDefinition(Name)]
public sealed class PostgresApiMatrixCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres-api-matrix";
}

[CollectionDefinition(Name)]
public sealed class PostgresApiMissionsCollection : ICollectionFixture<PostgresFixture>
{
    public const string Name = "postgres-api-missions";
}
