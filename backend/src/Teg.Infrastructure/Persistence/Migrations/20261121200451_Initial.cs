using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Teg.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class Initial : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "games",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    version = table.Column<int>(type: "integer", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false),
                    phase = table.Column<string>(type: "text", nullable: false),
                    rng_seed = table.Column<long>(type: "bigint", nullable: false),
                    rng_draws = table.Column<long>(type: "bigint", nullable: false),
                    placement_round = table.Column<int>(type: "integer", nullable: false),
                    round = table.Column<int>(type: "integer", nullable: false),
                    first_seat = table.Column<int>(type: "integer", nullable: false),
                    active_seat = table.Column<int>(type: "integer", nullable: false),
                    ranking = table.Column<int[]>(type: "integer[]", nullable: false),
                    winner_seat = table.Column<int>(type: "integer", nullable: true),
                    win_reason = table.Column<string>(type: "text", nullable: true),
                    turn_context = table.Column<string>(type: "jsonb", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_games", x => x.id);
                    table.CheckConstraint("ck_games_version_not_negative", "version >= 0");
                    table.CheckConstraint("ck_games_winner_with_reason", "(winner_seat IS NULL) = (win_reason IS NULL)");
                });

            migrationBuilder.CreateTable(
                name: "game_cards",
                columns: table => new
                {
                    game_id = table.Column<Guid>(type: "uuid", nullable: false),
                    territory_id = table.Column<string>(type: "text", nullable: false),
                    location = table.Column<string>(type: "text", nullable: false),
                    position = table.Column<int>(type: "integer", nullable: false),
                    holder_seat = table.Column<int>(type: "integer", nullable: true),
                    bonus_claimed = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_game_cards", x => new { x.game_id, x.territory_id });
                    table.CheckConstraint("ck_game_cards_holder_matches_location", "(location = 'Hand') = (holder_seat IS NOT NULL)");
                    table.ForeignKey(
                        name: "fk_game_cards_games",
                        column: x => x.game_id,
                        principalTable: "games",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "game_commands",
                columns: table => new
                {
                    game_id = table.Column<Guid>(type: "uuid", nullable: false),
                    command_id = table.Column<Guid>(type: "uuid", nullable: false),
                    version = table.Column<int>(type: "integer", nullable: false),
                    actor_seat = table.Column<int>(type: "integer", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_game_commands", x => new { x.game_id, x.command_id });
                    table.ForeignKey(
                        name: "fk_game_commands_games",
                        column: x => x.game_id,
                        principalTable: "games",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "participants",
                columns: table => new
                {
                    game_id = table.Column<Guid>(type: "uuid", nullable: false),
                    seat = table.Column<int>(type: "integer", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    color = table.Column<string>(type: "text", nullable: false),
                    eliminated = table.Column<bool>(type: "boolean", nullable: false),
                    trades_done = table.Column<int>(type: "integer", nullable: false),
                    objective_type = table.Column<string>(type: "text", nullable: false),
                    objective_number = table.Column<int>(type: "integer", nullable: true),
                    objective_target_color = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_participants", x => new { x.game_id, x.seat });
                    table.CheckConstraint("ck_participants_objective_shape", "(objective_type IN ('None', 'Common') AND objective_number IS NULL AND objective_target_color IS NULL) OR (objective_type = 'Occupation' AND objective_number IS NOT NULL AND objective_target_color IS NULL) OR (objective_type = 'Destruction' AND objective_number IS NOT NULL AND objective_target_color IS NOT NULL)");
                    table.ForeignKey(
                        name: "fk_participants_games",
                        column: x => x.game_id,
                        principalTable: "games",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "game_events",
                columns: table => new
                {
                    game_id = table.Column<Guid>(type: "uuid", nullable: false),
                    seq = table.Column<int>(type: "integer", nullable: false),
                    version = table.Column<int>(type: "integer", nullable: false),
                    command_id = table.Column<Guid>(type: "uuid", nullable: false),
                    actor_seat = table.Column<int>(type: "integer", nullable: false),
                    type = table.Column<string>(type: "text", nullable: false),
                    payload = table.Column<string>(type: "jsonb", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_game_events", x => new { x.game_id, x.seq });
                    table.CheckConstraint("ck_game_events_seq_positive", "seq >= 1");
                    table.ForeignKey(
                        name: "fk_game_events_game_commands",
                        columns: x => new { x.game_id, x.command_id },
                        principalTable: "game_commands",
                        principalColumns: new[] { "game_id", "command_id" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "game_territories",
                columns: table => new
                {
                    game_id = table.Column<Guid>(type: "uuid", nullable: false),
                    territory_id = table.Column<string>(type: "text", nullable: false),
                    position = table.Column<int>(type: "integer", nullable: false),
                    owner_seat = table.Column<int>(type: "integer", nullable: false),
                    armies = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_game_territories", x => new { x.game_id, x.territory_id });
                    table.CheckConstraint("ck_game_territories_armies_positive", "armies >= 1");
                    table.ForeignKey(
                        name: "fk_game_territories_games",
                        column: x => x.game_id,
                        principalTable: "games",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_game_territories_participants",
                        columns: x => new { x.game_id, x.owner_seat },
                        principalTable: "participants",
                        principalColumns: new[] { "game_id", "seat" });
                });

            migrationBuilder.CreateIndex(
                name: "ix_game_events_game_command",
                table: "game_events",
                columns: new[] { "game_id", "command_id" });

            migrationBuilder.CreateIndex(
                name: "ix_game_territories_game_owner",
                table: "game_territories",
                columns: new[] { "game_id", "owner_seat" });

            migrationBuilder.CreateIndex(
                name: "ux_game_territories_game_position",
                table: "game_territories",
                columns: new[] { "game_id", "position" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_games_status_updated_at",
                table: "games",
                columns: new[] { "status", "updated_at" },
                descending: new[] { false, true });

            migrationBuilder.CreateIndex(
                name: "ux_participants_game_color",
                table: "participants",
                columns: new[] { "game_id", "color" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "game_cards");

            migrationBuilder.DropTable(
                name: "game_events");

            migrationBuilder.DropTable(
                name: "game_territories");

            migrationBuilder.DropTable(
                name: "game_commands");

            migrationBuilder.DropTable(
                name: "participants");

            migrationBuilder.DropTable(
                name: "games");
        }
    }
}
