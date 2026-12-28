using FsCheck.Xunit;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.Events;
using Teg.Domain.Rules;
using Teg.Domain.State;
using Teg.Domain.Tests.Support;
using static Teg.Domain.Tests.Support.GameFixtures;

namespace Teg.Domain.Tests.Properties;

/// <summary>
/// MD1-MD7, OD1-OD3: properties of the secret missions over WHOLE games, 2, 3 and 4 participants, with humans and bots at the table.
/// After EVERY accepted command of a random playout:
/// <list type="bullet">
/// <item>the latch is monotonic: a participant who fulfilled their mission keeps the very same round for good, eliminated or not;</item>
/// <item>a latch happens only in a conquest by the active participant, once per participant, with the round of the game;</item>
/// <item>a decision is pending only for a LIVING HUMAN who is latched, in Ataque, and never on a bot nor in a finished game; a bot that
/// fulfils its mission closes the game in that very action;</item>
/// <item>the answer is only ever accepted when a decision was pending, and "No, paso" closes the game.</item>
/// </list>
/// A dealt game always has a secret mission for everybody, drawn from the pool of its size, and the same seed always deals the same game.
/// </summary>
public sealed class MissionInvariantsPropertyTests
{
    private sealed class Tally
    {
        public int Games;
        public int Commands;
        public int Latches;
        public int Decisions;
        public int NoPasos;
        public int BotCloses;

        public string Report() =>
            $"{Games} games, {Commands} commands, {Latches} latches, {Decisions} decisions, {NoPasos} \"No, paso\", {BotCloses} bot closes";
    }

    private static GameState DealWithBots(int participants, long seed, int botMask)
    {
        var dealt = Deal(participants, seed);

        return dealt with
        {
            Participants = dealt.Participants
                .Select(p => (botMask >> p.Seat & 1) == 1 ? p with { Kind = ParticipantKind.Bot } : p)
                .ToValueArray(),
        };
    }

    private static void AssertEveryStep(Playout.Step step, HashSet<int> alreadyLatched, Tally tally)
    {
        var (before, after, events) = (step.Before, step.After.State, step.After.Events);
        var actor = before.ActiveSeat;
        tally.Commands++;

        // The latch is monotonic: the same round for good.
        Assert.All(before.Participants.Where(p => p.MissionFulfilled), p =>
            Assert.Equal(p.MissionFulfilledRound, after.Participants[p.Seat].MissionFulfilledRound));

        // A latch is a conquest of the active participant, once per participant, in the round of the game, and with its private event.
        var newlyLatched = after.Participants.Where(p => p.MissionFulfilled && !before.Participants[p.Seat].MissionFulfilled).ToArray();
        Assert.Equal(newlyLatched.Select(p => p.Seat).ToArray(), events.OfType<MissionFulfilled>().Select(e => e.Seat).ToArray());
        foreach (var latched in newlyLatched)
        {
            Assert.Equal(actor, latched.Seat);
            Assert.Contains(events, e => e is TerritoryConquered);
            Assert.Equal((int?)after.Round, latched.MissionFulfilledRound);
            Assert.True(alreadyLatched.Add(latched.Seat), $"Seat {latched.Seat} was latched twice.");
            tally.Latches++;

            if (latched.Kind == ParticipantKind.Bot)
            {
                Assert.Equal(GamePhase.Finished, after.Phase); // a bot never decides: it closes the game in that very action
                Assert.Equal((WinReason?)WinReason.SecretObjective, after.WinReason);
                tally.BotCloses++;
            }
        }

        // The decision: only for a living human, latched, in Ataque; never in a finished game.
        if (after.Turn.MissionDecisionPending)
        {
            var asked = after.Participants[after.ActiveSeat];
            Assert.Equal(GamePhase.Attack, after.Phase);
            Assert.Equal(ParticipantKind.Human, asked.Kind);
            Assert.True(asked.MissionFulfilled);
            Assert.False(asked.Eliminated);
        }

        Assert.False(LegalMoves.For(after, RealMap).MissionDecision && after.Participants[after.ActiveSeat].Kind == ParticipantKind.Bot);
        if (after.Phase == GamePhase.Finished)
        {
            Assert.False(after.Turn.MissionDecisionPending);
            Assert.Null(after.Turn.PendingConquest);
        }

        // The answer needs a decision pending, and "No, paso" closes the game.
        if (step.Command is DecideAfterMission answer)
        {
            tally.Decisions++;
            Assert.True(before.Turn.MissionDecisionPending);
            Assert.False(after.Turn.MissionDecisionPending);
            Assert.Equal(!answer.KeepPlaying, after.Phase == GamePhase.Finished);
            tally.NoPasos += answer.KeepPlaying ? 0 : 1;
        }
        else
        {
            // Only the answer goes while a decision is pending, but the occupation of the conquest that raised it is decided first.
            Assert.True(
                !before.Turn.MissionDecisionPending || (step.Command is MoveAfterConquest && before.Turn.PendingConquest is not null),
                "Something else was accepted while a decision was pending.");
        }
    }

    private static void PlayChecked(GameState start, long choiceSeed, int cap, int? conqueror, bool keepPlaying, Tally tally)
    {
        tally.Games++;
        HashSet<int> alreadyLatched = [];

        foreach (var step in Playout.Run(start, choiceSeed, cap, conqueror: conqueror, keepPlaying: keepPlaying))
        {
            AssertEveryStep(step, alreadyLatched, tally);
        }
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    public void MD_OverWholeGamesWithHumansAndBots_TheMissionInvariantsHoldAfterEveryCommand(int participants)
    {
        var tally = new Tally();

        for (var seed = 1L; seed <= 12; seed++)
        {
            // Seat 0 plays to conquer; it is a bot in the games of even seeds (a bot closes the game on its mission) and a human in
            // the odd ones, who answers "Sí, quiero" in the games of seeds 1, 5, 9... and "No, paso" in the others.
            var conquerorIsBot = seed % 2 == 0;
            var start = DealWithBots(participants, seed, botMask: conquerorIsBot ? 0b1111 : 0b1110);

            PlayChecked(start, seed * 104729, cap: 700, conqueror: 0, keepPlaying: seed % 4 == 1, tally);
        }

        // Missions are fulfilled along the way with two or three participants (with four the common objective of thirty countries
        // usually comes first), by a bot and by a human; both answers are given.
        Assert.True(participants == 4 || tally.Latches >= 3, tally.Report());
        Assert.True(participants == 4 || tally.BotCloses >= 1, tally.Report());
        Assert.True(participants == 4 || tally.NoPasos >= 1, tally.Report());
        Assert.True(participants == 4 || tally.Decisions > tally.NoPasos, tally.Report());
    }

    [Property(MaxTest = 10)]
    public bool AnyRandomGame_KeepsTheMissionInvariants(long dealSeed, long choiceSeed, byte participantsPick, byte botMask, bool keepPlaying)
    {
        var participants = 2 + participantsPick % 3;
        var tally = new Tally();

        PlayChecked(
            DealWithBots(participants, dealSeed, botMask),
            choiceSeed,
            cap: 400,
            conqueror: (int)(((dealSeed % participants) + participants) % participants),
            keepPlaying,
            tally);

        return tally.Commands > 0; // the invariants are asserted inside
    }

    // ---- the deal (OD1-OD3) --------------------------------------------------------------------------------------------------

    [Property(MaxTest = 40)]
    public bool EveryDealtGameHasAMissionForEverybody_FromThePoolOfItsSize_AndTheSameSeedDealsTheSameGame(long seed, byte participantsPick)
    {
        var participants = 2 + participantsPick % 3;
        var game = Deal(participants, seed);
        var again = Deal(participants, seed);

        var numbers = game.Participants.Select(p => p.Objective switch
        {
            Objective.Occupation occupation => occupation.Number,
            Objective.Destruction destruction => destruction.Number,
            _ => 0,
        }).ToArray();

        return game == again
            && numbers.All(number => Objectives.PoolFor(participants).Contains(number)) // never None, never outside the pool
            && numbers.Distinct().Count() == participants; // nobody repeats
    }
}
