using System.Security.Cryptography;
using Teg.Application.Ports;

namespace Teg.Infrastructure;

/// <summary>
/// Where the seed of a new game comes from: the operating system's cryptographic generator, 64 bits of it, so that two games never
/// share a deal by accident. It lives here, behind the <see cref="ISeedSource"/> port, so that no use case or rule reads a random
/// generator (the deal is a pure function of its seed, E10).
/// </summary>
public sealed class RandomSeedSource : ISeedSource
{
    public long NextSeed() => BitConverter.ToInt64(RandomNumberGenerator.GetBytes(sizeof(long)));
}
