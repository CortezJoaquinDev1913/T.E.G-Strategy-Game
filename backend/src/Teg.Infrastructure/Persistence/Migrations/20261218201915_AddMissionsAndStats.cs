using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Teg.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddMissionsAndStats : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "armies_placed",
                table: "participants",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "cards_earned",
                table: "participants",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "countries_conquered",
                table: "participants",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "eliminations",
                table: "participants",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "mission_fulfilled_round",
                table: "participants",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "closed_by",
                table: "games",
                type: "integer",
                nullable: true);

            // The only data step (the history is not replayed: the counters of an old game start at 0, and nobody has a latch): a game
            // that finished before the score existed was closed by its winner. It runs BEFORE the check that ties the closer to the winner.
            migrationBuilder.Sql("UPDATE games SET closed_by = winner_seat WHERE winner_seat IS NOT NULL;");

            migrationBuilder.AddCheckConstraint(
                name: "ck_participants_stats_not_negative",
                table: "participants",
                sql: "countries_conquered >= 0 AND eliminations >= 0 AND armies_placed >= 0 AND cards_earned >= 0");

            migrationBuilder.AddCheckConstraint(
                name: "ck_games_closed_by_with_winner",
                table: "games",
                sql: "(winner_seat IS NULL) = (closed_by IS NULL)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_participants_stats_not_negative",
                table: "participants");

            migrationBuilder.DropCheckConstraint(
                name: "ck_games_closed_by_with_winner",
                table: "games");

            migrationBuilder.DropColumn(
                name: "armies_placed",
                table: "participants");

            migrationBuilder.DropColumn(
                name: "cards_earned",
                table: "participants");

            migrationBuilder.DropColumn(
                name: "countries_conquered",
                table: "participants");

            migrationBuilder.DropColumn(
                name: "eliminations",
                table: "participants");

            migrationBuilder.DropColumn(
                name: "mission_fulfilled_round",
                table: "participants");

            migrationBuilder.DropColumn(
                name: "closed_by",
                table: "games");
        }
    }
}
