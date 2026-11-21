using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>
/// Lets something else happen in the middle of a read that takes several queries: right after the FIRST query of the context has run, the
/// given action runs (a save by another writer, which commits), before the second query is sent. It is how a test makes a read and a
/// write overlap on purpose, instead of hoping that two threads happen to.
/// </summary>
internal sealed class OverlappingWriteInterceptor(Func<Task> whileReading) : DbCommandInterceptor
{
    public bool Ran { get; private set; }

    public override async ValueTask<DbDataReader> ReaderExecutedAsync(
        DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
    {
        if (!Ran)
        {
            Ran = true;
            await whileReading();
        }

        return result;
    }
}
