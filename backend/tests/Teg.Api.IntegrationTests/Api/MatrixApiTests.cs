using System.Text.Json.Nodes;
using Teg.Api.IntegrationTests.Support;
using Teg.Domain.Collections;
using Teg.Domain.Commands;
using Teg.Domain.State;
using static Teg.Api.IntegrationTests.Support.Games;
using static Teg.Api.IntegrationTests.Support.Scenarios;

namespace Teg.Api.IntegrationTests.Api;

/// <summary>
/// THE VERIFICATION MATRIX (A1-A5, B1-B4, E3): whole games played only through HTTP in the four scenarios of the design, 2 humans, 3
/// humans, 2 humans + 1 bot and 1 human + 1 bot, plus an elimination in the middle of the table and the two ways a game ends. The
/// commands of the humans are chosen from the legal moves the API answers; the bots only move through <c>bot-turn</c>; the engine runs
/// in lockstep as an oracle (see <see cref="HttpGame"/>). Command counts are capped: every call costs some 50-100 ms.
/// </summary>
[Collection(PostgresApiMatrixCollection.Name)]
public class MatrixApiTests(PostgresFixture postgres) : ApiTest(postgres)
{
    private const int CommandCap = 500;

    // ---- what a view says about the table (read from the VIEW, independently of the engine) ----------------------------------------

    private static int ActiveOf(JsonNode view) => view["activeSeat"]!.GetValue<int>();

    private static int RoundOf(JsonNode view) => view["round"]!.GetValue<int>();

    private static string PhaseOf(JsonNode view) => view["phase"]!.GetValue<string>();

    private static int[] TableOrderOf(JsonNode view)
    {
        var count = view["participants"]!.AsArray().Count;
        var first = view["firstSeat"]!.GetValue<int>();

        return Enumerable.Range(0, count).Select(offset => (first + offset) % count).ToArray();
    }

    private static bool IsEliminated(JsonNode view, int seat) => view["participants"]![seat]!["eliminated"]!.GetValue<bool>();

    /// <summary>The seat that gets the turn after <paramref name="seat"/>: the next one in table order that is not eliminated.</summary>
    private static int NextSeat(JsonNode view, int seat)
    {
        var order = TableOrderOf(view);
        var position = Array.IndexOf(order, seat);

        return Enumerable.Range(1, order.Length)
            .Select(step => order[(position + step) % order.Length])
            .First(candidate => !IsEliminated(view, candidate));
    }

    /// <summary>
    /// The rotation (E3) between two views: only an <c>EndTurn</c> (or a placement of the initial rounds, a whole turn) passes the turn,
    /// to the next seat of the table order that is still in the game, and the round counter goes up exactly when the order wraps back
    /// to the first player; the first round of play opens in Ataque, every later turn in Refuerzo with its pool computed.
    /// </summary>
    private static void AssertRotation(JsonNode before, JsonNode after, GameCommand command)
    {
        var seat = ActiveOf(before);
        var passes = PhaseOf(before) == "InitialPlacement" || command is EndTurn;
        if (!passes)
        {
            Assert.Equal(seat, ActiveOf(after));
            Assert.Equal(RoundOf(before), RoundOf(after));

            return;
        }

        var order = TableOrderOf(before);
        var next = NextSeat(before, seat);
        var wrapped = Array.IndexOf(order, next) <= Array.IndexOf(order, seat);

        if (after["status"]!.GetValue<string>() == "Finished")
        {
            return;
        }

        Assert.Equal(next, ActiveOf(after));

        if (PhaseOf(before) == "InitialPlacement")
        {
            var round = before["placementRound"]!.GetValue<int>();
            Assert.Equal(wrapped && round == 2 ? "Attack" : "InitialPlacement", PhaseOf(after));
            Assert.Equal(wrapped && round == 2 ? 1 : 0, RoundOf(after));
            Assert.Equal(wrapped && round == 1 ? 2 : round, after["placementRound"]!.GetValue<int>());

            return;
        }

        Assert.Equal(RoundOf(before) + (wrapped ? 1 : 0), RoundOf(after));
        Assert.Equal(RoundOf(after) == 1 ? "Attack" : "Reinforcement", PhaseOf(after));
        if (PhaseOf(after) == "Reinforcement")
        {
            Assert.True(after["turn"]!["freeArmies"]!.GetValue<int>() >= 3, "A turn of Refuerzo starts with its pool (at least 3).");
        }
    }

    /// <summary>
    /// Plays until the game is in round <paramref name="untilRound"/> (or finished): before every step a few illegal probes (once per
    /// round and phase), after every step the rotation, the bot counter and, through <see cref="HttpGame"/>, everything the engine says.
    /// Returns the probes made and who had the turn each time it passed (the first entry is the opening seat).
    /// </summary>
    private static async Task<(int Probes, List<(int Round, int PlacementRound, int Seat)> Turns)> DriveAsync(
        HttpGame game, RandomPlayer player, int untilRound, int? botSeat = null)
    {
        var probes = 0;
        var consecutiveBot = 0;
        var turns = new List<(int, int, int)> { (RoundOf(game.View), game.View["placementRound"]!.GetValue<int>(), ActiveOf(game.View)) };

        for (var steps = 0; !game.Finished && RoundOf(game.View) < untilRound; steps++)
        {
            Assert.True(steps < CommandCap, $"Round {untilRound} not reached in {CommandCap} commands (round {RoundOf(game.View)}, {game.View["phase"]}).");

            probes += await game.ProbeAsync();
            var before = game.View;
            await game.StepAsync(player);
            var command = game.Log[^1].Command;
            AssertRotation(before, game.View, command);

            // The bot counter of the turn lives in the saved game: one per bot action while the turn goes on, zero for everybody else.
            var botTurn = command.Seat == botSeat;
            var continues = ActiveOf(game.View) == command.Seat;
            consecutiveBot = botTurn && continues ? consecutiveBot + 1 : 0;
            Assert.Equal(consecutiveBot, game.View["turn"]!["botActions"]!.GetValue<int>());

            if (ActiveOf(game.View) != ActiveOf(before))
            {
                turns.Add((RoundOf(game.View), game.View["placementRound"]!.GetValue<int>(), ActiveOf(game.View)));
            }
        }

        return (probes, turns);
    }

    // ---- 2 humans -----------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task TwoHumans_InitialPlacement_ThenTwoRounds_EveryStepMatchesTheEngine_AndIllegalProbesAreRefused()
    {
        const long seed = 101;
        var game = await HttpGame.CreateAsync(this, seed, H, H);
        var player = new RandomPlayer(7, conqueror: 0); // seat 0 attacks when it can: conquests, cards and premiums happen

        var (probes, turns) = await DriveAsync(game, player, untilRound: 3);

        Assert.True(probes >= 8, $"Only {probes} illegal probes were made.");
        Assert.True(game.Finished || RoundOf(game.View) >= 3);
        var seats = turns.Select(t => t.Seat).ToArray();
        Assert.Equal(Enumerable.Range(0, seats.Length).Select(i => TableOrderOf(game.View)[i % 2]), seats); // A, B, A, B ...
        Assert.Contains(game.Log, a => a.Command is Attack);
        Assert.Contains(game.Log, a => a.EventTypes.Contains("TerritoryConquered")); // a real conquest happened
        await game.VerifyRecordAsync();
    }

    // ---- 3 humans: rotation -------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task ThreeHumans_TheTurnRotatesABC_ForTwoFullRounds_StartingFromTheFirstPlayer_NotSeatZero()
    {
        var seed = SeedWhere(state => state.FirstSeat == 1, H, H, H);
        var game = await HttpGame.CreateAsync(this, seed, H, H, H);
        var order = TableOrderOf(game.View);
        Assert.Equal([1, 2, 0], order); // the first player is rank 1 of the dice, not seat 0

        var (probes, turns) = await DriveAsync(game, new RandomPlayer(5, conqueror: 1), untilRound: 3);

        Assert.True(game.Finished || RoundOf(game.View) >= 3);
        Assert.True(probes >= 8);
        // Six turns of initial placement (two rounds of three), then the turns of the rounds of play.
        Assert.True(turns.Count >= 6 + 6 + 1, $"Only {turns.Count} turns.");
        Assert.Equal(Enumerable.Range(0, turns.Count).Select(i => order[i % 3]), turns.Select(t => t.Seat));
        // The round of play goes up each time the turn comes back to the first player, and only then.
        var play = turns.Skip(6).ToArray();
        Assert.Equal(Enumerable.Range(0, play.Length).Select(i => 1 + (i / 3)), play.Select(t => t.Round));
        Assert.Equal([1, 1, 1, 2, 2, 2], turns.Take(6).Select(t => t.PlacementRound).Select(r => r)); // placement rounds: 1 for 3 turns, 2 for 3
        await game.VerifyRecordAsync();
    }

    /// <summary>The state of a table where the MIDDLE player of the order holds ONE country (X, one army) next to a big stack of the first player (Y, 30 armies).</summary>
    private static (GameState State, int First, int Middle, int Last, string X, string Y) MiddlePlayerOnTheBrink(long seed)
    {
        var dealt = FinishInitialPlacement(Deal(seed, H, H, H));
        var order = dealt.TableOrder;
        var (first, middle, last) = (order[0], order[1], order[2]);
        var x = Map.Territories[0].Id;
        var y = Map.Neighbors(x).First();

        // Everything else is shared between the first and the last player (so nobody wins by owning the board).
        var territories = dealt.Territories.Select((t, index) => t.Id == x ? t with { Owner = middle, Armies = 1 }
            : t.Id == y ? t with { Owner = first, Armies = 30 }
            : t with { Owner = index % 2 == 0 ? first : last }).ToValueArray();

        // The middle player has two cards, so the one who takes their last country inherits them.
        var cards = Map.Territories.Take(2).Select(t => t.Id).ToArray();
        var participants = dealt.Participants.Select(p => p.Seat == middle ? p with { Cards = cards.Select(c => new HeldCard(c)).ToValueArray() } : p);
        var state = dealt with
        {
            Territories = territories,
            Participants = participants.ToValueArray(),
            Deck = dealt.Deck with { Draw = dealt.Deck.Draw.Where(c => !cards.Contains(c)).ToValueArray() },
        };

        return (state, first, middle, last, x, y);
    }

    [Fact]
    public async Task ThreeHumans_WhenTheMiddlePlayerIsEliminated_TheRotationSkipsThemOverHttp_AndTheirCardsAreInherited()
    {
        var (state, first, middle, last, x, y) = MiddlePlayerOnTheBrink(seed: 3);
        var game = await HttpGame.SeededAsync(this, state);
        Assert.Equal(first, game.ActiveSeat);

        // The first player attacks the last country of the middle player until it falls, and occupies it.
        Reply conquering;
        var tries = 0;
        do
        {
            Assert.True(tries++ < 30);
            conquering = await game.SubmitAsync(new Attack(first, y, x));
        }
        while (game.Local.Turn.PendingConquest is null);

        await game.SubmitAsync(new MoveAfterConquest(first, 3));

        Assert.True(game.View["participants"]![middle]!["eliminated"]!.GetValue<bool>());
        Assert.Equal(0, game.View["participants"]![middle]!["territoryCount"]!.GetValue<int>());
        Assert.Equal(0, game.View["participants"]![middle]!["cardCount"]!.GetValue<int>());
        Assert.Equal(2, game.View["participants"]![first]!["cardCount"]!.GetValue<int>()); // the two cards were inherited
        var eliminated = conquering.Json["events"]!.AsArray().Single(e => e!["type"]!.GetValue<string>() == "ParticipantEliminated")!;
        Assert.Equal(["", ""], eliminated["inheritedCards"]!.AsArray().Select(c => c!.GetValue<string>())); // who got which card is not told
        Assert.False(game.Finished); // two are still in the game

        // From now on the table is first, last, first, last... and the eliminated player never has the turn.
        var (_, turns) = await DriveAsync(game, new RandomPlayer(2), untilRound: 3);

        Assert.True(game.Finished || RoundOf(game.View) >= 3);
        Assert.DoesNotContain(turns, t => t.Seat == middle);
        Assert.Equal(Enumerable.Range(0, turns.Count).Select(i => i % 2 == 0 ? first : last), turns.Select(t => t.Seat));
        Assert.True(turns.Count >= 4); // two rounds of two
        Assert.Equal([1, 1, 2, 2], turns.Take(4).Select(t => t.Round).Select(r => r)); // the round goes up when the turn returns to the first player
        Assert.True(game.View["participants"]![middle]!["eliminated"]!.GetValue<bool>()); // for ever
        await game.VerifyRecordAsync();
    }

    // ---- 2 humans + 1 bot ----------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task TwoHumansAndABot_TheBotOnlyActsThroughBotTurn_UnderTheSameRules_AndItsCounterResetsEveryTurn()
    {
        var seed = SeedWhere(state => state.FirstSeat == 0, H, H, B);
        var game = await HttpGame.CreateAsync(this, seed, H, H, B);
        const int bot = 2;

        var (probes, turns) = await DriveAsync(game, new RandomPlayer(13, conqueror: 0), untilRound: 3, botSeat: bot);

        Assert.True(game.Finished || RoundOf(game.View) >= 3);
        Assert.True(probes >= 8);
        // The rotation holds with a bot in it: 0, 1, 2, 0, 1, 2 ...
        Assert.Equal(Enumerable.Range(0, turns.Count).Select(i => i % 3), turns.Select(t => t.Seat));

        // The bot played whole turns (more than one step each) and the humans went on after it.
        var botSteps = game.Log.Where(a => a.Command.Seat == bot).ToArray();
        Assert.True(botSteps.Length >= 4, $"The bot played {botSteps.Length} steps.");
        var firstBotEnd = game.Log.FindIndex(a => a.Command.Seat == bot && a.Command is EndTurn);
        Assert.True(firstBotEnd >= 0, "The bot never ended a turn.");
        Assert.Contains(game.Log.Skip(firstBotEnd + 1), a => a.Command.Seat != bot); // the humans carried on after the bot's whole turn

        // The history shows them with the actor seat, under the deterministic ids of the bot's steps.
        var history = (await GetAsync(game.Url("/events"))).Json.AsArray();
        var shownForTheBot = history.Where(e => e!["actorSeat"]!.GetValue<int>() == bot).Select(e => e!["commandId"]!.GetValue<Guid>()).Distinct().ToArray();
        Assert.Equal(botSteps.Select(a => a.CommandId).Order(), shownForTheBot.Order());
        await game.VerifyRecordAsync();
    }

    // ---- 1 human + 1 bot -------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task OneHumanAndABot_AlternateThroughTwoRounds_TheGameStaysConsistent()
    {
        var seed = SeedWhere(state => state.FirstSeat == 0, H, B);
        var game = await HttpGame.CreateAsync(this, seed, H, B);

        var (probes, turns) = await DriveAsync(game, new RandomPlayer(21), untilRound: 3, botSeat: 1);

        Assert.True(game.Finished || RoundOf(game.View) >= 3);
        Assert.True(probes >= 6);
        Assert.Equal(Enumerable.Range(0, turns.Count).Select(i => i % 2), turns.Select(t => t.Seat));
        Assert.Contains(game.Log, a => a.Command.Seat == 1 && a.Command is not PlaceInitialArmies);
        Assert.Equal(50, game.View["participants"]!.AsArray().Sum(p => p!["territoryCount"]!.GetValue<int>())); // every country has an owner
        await game.VerifyRecordAsync();
    }

    // ---- how a game ends -------------------------------------------------------------------------------------------------------------

    [Theory]
    [InlineData(1)] // the bot wins: through bot-turn
    [InlineData(0)] // the human wins: through actions
    public async Task TheLastConquest_FinishesTheGame_WithItsWinner_AndEverythingAfterwardsIs422_GameFinished(int winner)
    {
        var state = OneConquestAway(winner);
        var game = await HttpGame.SeededAsync(this, state);
        Assert.Equal(winner, game.ActiveSeat);
        var (y, x) = FrontOf(state, winner);

        await game.WinByTheLastConquestAsync(winner, y, x);

        Assert.Equal("Finished", game.View["status"]!.GetValue<string>());
        Assert.Equal("Finished", game.View["phase"]!.GetValue<string>());
        Assert.Equal(winner, game.View["winner"]!.GetValue<int>());
        Assert.Equal("Elimination", game.View["winReason"]!.GetValue<string>());
        Assert.Null(game.View["activePrivate"]);
        Assert.Contains(game.Log[^1].EventTypes, type => type == "GameWon");

        // Afterwards nothing is accepted, whoever asks and whatever they ask: the game is as it was, the state readable.
        var finalBody = (await GetAsync(game.Url())).Body;
        var legal = (await GetAsync(game.Url("/legal-moves"))).Json;
        Assert.False(legal["hasMoves"]!.GetValue<bool>());
        GameCommand[] attempts = [new EndTurn(0), new EndTurn(1), new Attack(winner, y, x), new StartRegroup(winner), new MoveAfterConquest(winner, 1)];
        foreach (var attempt in attempts)
        {
            var refused = await game.SubmitRawAsync(attempt);
            Assert.Equal(422, refused.Code);
            Assert.Equal("GAME_FINISHED", refused.ProblemCode);
        }

        var bot = await PostAsync(game.Url("/bot-turn"), null);
        Assert.Equal(422, bot.Code);
        Assert.Equal("GAME_FINISHED", bot.ProblemCode);
        Assert.Equal(finalBody, (await GetAsync(game.Url())).Body);
        await game.VerifyRecordAsync();
    }

    // ---- the missions: how a game ends when one is fulfilled -----------------------------------------------------------------------------

    private static readonly string[] PrivateWords = ["mission", "latch", "fulfil", "decision"];

    /// <summary>Everything the table reads of a game, without what only the active participant may see: the view, the history and the list of games.</summary>
    private async Task<string> WhatTheTableReadsAsync(HttpGame game)
    {
        var view = (await GetAsync(game.Url())).Json.DeepClone().AsObject();
        view.Remove("activePrivate");

        return view.ToJsonString() + (await GetAsync(game.Url("/events"))).Body + (await GetAsync("/api/games?status=all")).Body;
    }

    /// <summary>A country of <paramref name="hero"/> that borders <paramref name="target"/> and has armies to spare for a strike (at least two), or <c>null</c>.</summary>
    private static string? StrikingPoint(GameState state, int hero, string target) =>
        Map.Neighbors(target).FirstOrDefault(id => state.FindTerritory(id)!.Owner == hero && state.FindTerritory(id)!.Armies >= 2);

    private static void AssertNothingIsSaid(string whatTheTableReads) =>
        Assert.All(PrivateWords, word => Assert.DoesNotContain(word, whatTheTableReads, StringComparison.OrdinalIgnoreCase));

    [Fact]
    public async Task OneHumanAndABot_ABotThatFulfilsItsMission_ClosesTheGameInTheSameAction_AndNobodyIsAsked()
    {
        var state = BotOneConquestShort();
        var bot = state.ActiveSeat;
        var human = 1 - bot;
        var game = await HttpGame.SeededAsync(this, state);
        Assert.True(game.BotIsActive);
        Assert.False((await game.LegalMovesAsync()).MissionDecision); // a bot is never asked

        var answer = await game.BotStepAsync(); // the one attack the bot has takes the country: its mission is fulfilled

        Assert.Equal("Finished", answer["game"]!["status"]!.GetValue<string>());
        Assert.Equal(bot, answer["game"]!["winner"]!.GetValue<int>());
        Assert.Equal("SecretObjective", answer["game"]!["winReason"]!.GetValue<string>());
        Assert.Equal(bot, answer["game"]!["closedBy"]!.GetValue<int>());
        Assert.Null(answer["game"]!["turn"]!["pendingConquest"]); // the game is over: the occupation is not asked
        Assert.Null(answer["game"]!["activePrivate"]);
        Assert.Equal(["AttackResolved", "TerritoryConquered", "GameWon"], game.Log[^1].EventTypes);
        var won = answer["events"]!.AsArray().Single(e => e!["type"]!.GetValue<string>() == "GameWon")!;
        Assert.Equal((bot, bot, false), (won["seat"]!.GetValue<int>(), won["closedBy"]!.GetValue<int>(), won["byScore"]!.GetValue<bool>()));

        // The standings tell it all: the bot fulfilled its mission in round 1, the human has none to show for it.
        var rows = answer["game"]!["standings"]!["rows"]!.AsArray();
        Assert.Equal(1, rows.Single(r => r!["seat"]!.GetValue<int>() == bot)!["missionFulfilledRound"]!.GetValue<int>());
        Assert.Null(rows.Single(r => r!["seat"]!.GetValue<int>() == human)!["missionFulfilledRound"]);
        Assert.Equal("Winner", rows.Single(r => r!["seat"]!.GetValue<int>() == bot)!["status"]!.GetValue<string>());

        // Nothing more is accepted, for anybody.
        Assert.False((await game.LegalMovesAsync()).HasMoves);
        var again = await PostAsync(game.Url("/bot-turn"), null);
        Assert.Equal((422, "GAME_FINISHED"), (again.Code, again.ProblemCode));
        var decision = await game.SubmitRawAsync(new DecideAfterMission(bot, KeepPlaying: true));
        Assert.Equal((422, "GAME_FINISHED"), (decision.Code, decision.ProblemCode));
        await game.VerifyRecordAsync();
    }

    [Fact]
    public async Task TwoHumans_NoPaso_ClosesTheGame_AndTheWinnerIsTheOneWithTheBestScore_NotTheOneWhoClosedIt()
    {
        // The other seat fulfilled its mission earlier (and went on, silently) and holds most of the board; the hero fulfils theirs now.
        var oneShort = MissionOneConquestShort();
        var hero = oneShort.ActiveSeat;
        var other = 1 - hero;
        var state = oneShort with { Participants = oneShort.Participants.Select(p => p.Seat == other ? p with { MissionFulfilledRound = 1 } : p).ToValueArray() };
        var game = await HttpGame.SeededAsync(this, state);

        var attacks = 0;
        while (game.Local.Turn.PendingConquest is null)
        {
            Assert.True(attacks++ < 20, "The dice never gave the country.");
            await game.SubmitAsync(new Attack(hero, MissionOrigin, MissionPrey));
        }

        await game.SubmitAsync(new MoveAfterConquest(hero, 3));
        Assert.True((await game.LegalMovesAsync()).MissionDecision);
        var closed = await game.SubmitAsync(new DecideAfterMission(hero, KeepPlaying: false)); // "No, paso"

        var view = closed.Json["game"]!;
        Assert.Equal("Finished", view["status"]!.GetValue<string>());
        Assert.Equal(other, view["winner"]!.GetValue<int>()); // the score decides among those who fulfilled their mission...
        Assert.Equal(hero, view["closedBy"]!.GetValue<int>()); // ... and the one who closed the game does not have to be the winner
        Assert.Equal("SecretObjective", view["winReason"]!.GetValue<string>());
        var won = closed.Json["events"]!.AsArray().Single()!;
        Assert.Equal(("GameWon", other, hero, true), (won["type"]!.GetValue<string>(), won["seat"]!.GetValue<int>(), won["closedBy"]!.GetValue<int>(), won["byScore"]!.GetValue<bool>()));

        var standings = view["standings"]!;
        Assert.True(standings["byScore"]!.GetValue<bool>());
        var rows = standings["rows"]!.AsArray();
        Assert.All(rows, row => Assert.True(row!["candidate"]!.GetValue<bool>()));
        Assert.Equal("Winner", rows.Single(r => r!["seat"]!.GetValue<int>() == other)!["status"]!.GetValue<string>());
        Assert.Equal(other, rows[0]!["seat"]!.GetValue<int>()); // here the best score is first, and it won
        await game.VerifyRecordAsync();
    }

    [Fact]
    public async Task ThreeHumans_AMissionThatIsFulfilledAndContinued_IsHiddenFromTheTable_AndTheGameGoesOnToTheLastSurvivor()
    {
        // The hero holds everything but the prey (one army of the second seat) and one country of the third seat.
        var state = MissionTable(participants: 3, heroCountries: 48);
        var hero = state.ActiveSeat;
        var second = state.Territories.Single(t => t.Id == MissionPrey).Owner;
        var third = state.Participants.Select(p => p.Seat).Single(seat => seat != hero && seat != second);
        var lastCountry = state.Territories.Single(t => t.Owner == third);
        var game = await HttpGame.SeededAsync(this, state);
        var tableReads = new List<string>();

        // The hero takes the prey: the second seat is out, the mission is fulfilled, and the occupation comes first.
        var attacks = 0;
        while (game.Local.Turn.PendingConquest is null)
        {
            Assert.True(attacks++ < 30, "The dice never gave the country.");
            await game.SubmitAsync(new Attack(hero, MissionOrigin, MissionPrey));
            tableReads.Add(await WhatTheTableReadsAsync(game));
        }

        Assert.True(game.Local.Participants[second].Eliminated);
        Assert.False((await game.LegalMovesAsync()).MissionDecision); // the occupation first
        await game.SubmitAsync(new MoveAfterConquest(hero, 1));
        tableReads.Add(await WhatTheTableReadsAsync(game));
        var moves = await game.LegalMovesAsync();
        Assert.True(moves.MissionDecision);
        Assert.True((await game.RefreshAsync())["activePrivate"]!["missionDecisionPending"]!.GetValue<bool>()); // the one who is asked, sees it

        // "Sí, quiero": the table is told nothing, and the game is still on.
        var answer = await game.SubmitAsync(new DecideAfterMission(hero, KeepPlaying: true));
        Assert.Empty(answer.Json["events"]!.AsArray());
        tableReads.Add(await WhatTheTableReadsAsync(game));
        Assert.Equal("Active", game.View["status"]!.GetValue<string>());
        Assert.False((await game.LegalMovesAsync()).MissionDecision); // never asked again

        // The hero goes on to the last country of the third seat: the last survivor wins, whatever the mission.
        var neighbour = StrikingPoint(game.Local, hero, lastCountry.Id)!;
        while (!game.Finished)
        {
            Assert.True(attacks++ < 80, "The game did not finish.");
            await game.SubmitAsync(game.Local.Turn.PendingConquest is null ? new Attack(hero, neighbour, lastCountry.Id) : new MoveAfterConquest(hero, 1));
        }

        Assert.All(tableReads, AssertNothingIsSaid);
        Assert.Equal((hero, "Elimination"), (game.View["winner"]!.GetValue<int>(), game.View["winReason"]!.GetValue<string>()));
        Assert.Equal(hero, game.View["closedBy"]!.GetValue<int>());
        var heroRow = game.View["standings"]!["rows"]!.AsArray().Single(r => r!["seat"]!.GetValue<int>() == hero)!;
        Assert.Equal(1, heroRow["missionFulfilledRound"]!.GetValue<int>()); // now it is told
        Assert.Equal(2, heroRow["stats"]!["eliminations"]!.GetValue<int>());
        await game.VerifyRecordAsync();
    }

    [Fact]
    public async Task FourHumans_AMissionThatIsFulfilledAndContinued_IsHiddenFromTheTable_AndTheGameEndsByTheCommonObjective()
    {
        // 28 countries for the hero: the prey makes 29 (and the mission), the next conquest 30, the common objective of a table of four.
        var state = MissionTable(participants: 4, heroCountries: 28);
        var hero = state.ActiveSeat;
        var game = await HttpGame.SeededAsync(this, state);
        var tableReads = new List<string>();
        Assert.Equal(28, state.Territories.Count(t => t.Owner == hero));

        var attacks = 0;
        while (game.Local.Turn.PendingConquest is null)
        {
            Assert.True(attacks++ < 30, "The dice never gave the country.");
            await game.SubmitAsync(new Attack(hero, MissionOrigin, MissionPrey));
        }

        await game.SubmitAsync(new MoveAfterConquest(hero, 1));
        Assert.True((await game.LegalMovesAsync()).MissionDecision);
        await game.SubmitAsync(new DecideAfterMission(hero, KeepPlaying: true));
        tableReads.Add(await WhatTheTableReadsAsync(game));
        Assert.Equal(29, game.Local.Territories.Count(t => t.Owner == hero));
        Assert.Equal("Active", game.View["status"]!.GetValue<string>());

        // The next country of anybody else that borders the hero's takes them to thirty.
        var target = game.Local.Territories.First(t => t.Owner != hero && StrikingPoint(game.Local, hero, t.Id) is not null);
        var origin = StrikingPoint(game.Local, hero, target.Id)!;
        while (!game.Finished)
        {
            Assert.True(attacks++ < 80, "The game did not finish.");
            await game.SubmitAsync(game.Local.Turn.PendingConquest is null ? new Attack(hero, origin, target.Id) : new MoveAfterConquest(hero, 1));
        }

        Assert.All(tableReads, AssertNothingIsSaid);
        Assert.Equal((hero, "CommonObjective", hero), (game.View["winner"]!.GetValue<int>(), game.View["winReason"]!.GetValue<string>(), game.View["closedBy"]!.GetValue<int>()));
        Assert.False(game.View["standings"]!["byScore"]!.GetValue<bool>()); // the closer is the only one who fulfilled a mission: no competition
        Assert.Equal(30, game.Local.Territories.Count(t => t.Owner == hero));
        await game.VerifyRecordAsync();
    }
}
