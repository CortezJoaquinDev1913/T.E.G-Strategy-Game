using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Teg.Api.IntegrationTests.Support;

/// <summary>
/// A hook that makes the store break down in the middle of a save: it fails when EF is about to write the rows, which is AFTER the
/// repository has already claimed the version inside its transaction, so what the test then checks is that the claim is undone too.
/// </summary>
internal sealed class FaultingInterceptor : SaveChangesInterceptor
{
    public const string Message = "the database went away";

    public bool Armed { get; set; }

    public int Failures { get; private set; }

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        if (Armed)
        {
            Failures++;
            throw new InvalidOperationException(Message);
        }

        return base.SavingChangesAsync(eventData, result, cancellationToken);
    }
}
