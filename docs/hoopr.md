# 2026–27 NBA player game logs

**December 23, 2026 pregame snapshot.** The [normalized CSV](../data/games-2026-12-23.csv) covers 437 regular-season games from October 20 through December 22 inclusive. All dates are Eastern. It contains 9,613 appearances by 501 players across 30 teams. Teams have played between 27 and 31 games.

Data from [SportsDataverse](https://sportsdataverse.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), adapted for TENDENCY. The project joined ESPN box scores to the schedule and roster IDs, removed unused fields, standardized names and team codes, and calculated regulation scores. See [SportsDataverse’s data use statement](https://github.com/sportsdataverse/sportsdataverse-data/blob/main/DATA-USE.md). Its license covers its compilation. Upstream provider terms apply separately. Review [ESPN’s US terms](https://disneytermsofuse.com/english/) and confirm permissions before public distribution or wagering-related use.

## Inputs

Each time is the GitHub release asset timestamp on December 23, 2026, in UTC. The [importer](../scripts/import_hoopr.py) pins the four SHA-256 digests.

| Release | File | Updated UTC |
| --- | --- | --- |
| [Player boxes](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_player_boxscores) | `player_box_2027.csv` | 12:36:01 |
| [Team boxes](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_team_boxscores) | `team_box_2027.csv` | 12:35:35 |
| [Schedule and period scores](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_schedules) | `nba_schedule_2027.csv` | 12:36:26 |
| [Player ID crosswalk](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/nba_crosswalk) | `nba_player_crosswalk_2027.csv` | 16:31:59 |

The archived data also uses the [December 23 roster](rosters.md). Player data is a point-in-time extract. Subsequent stat corrections, cancellations, roster changes, injuries and lineup reports require fresh data. For historical evaluation, filter each forecast to games strictly before the forecast date. This extract cannot recover older versions of corrected box scores or establish pregame availability.

## Which rows count

- The importer includes completed ESPN season 2027, season type 2 games before December 23. It excludes the December 11 NBA Cup Championship, ESPN game 401909456. The remaining Cup rounds count toward the regular season.
- Each row is a player appearance. The importer excludes DNP rows. It also excludes three blank-minute rows with empty stat lines and no entry in the game's substitution log. These are [Alex Karaban, November 30](https://www.espn.com/nba/playbyplay/_/gameId/401910067), [Nique Clifford, November 25](https://www.espn.com/nba/playbyplay/_/gameId/401909324) and [Pacome Dadiet, October 23](https://www.espn.com/nba/playbyplay/_/gameId/401909095).
- ESPN minutes are rounded to whole minutes. The data retains 32 appearances recorded as zero minutes. Count appearances by rows. Summed team minutes can differ from the official game duration by up to three player-minutes in this snapshot.
- `game_id` is the ESPN game ID. `ot` is the number of additional periods. `homeRegPts` and `awayRegPts` are sums of the first four period scores. Player totals include all overtime. The importer checks all period sums against final scores and checks that overtime games were tied after four periods. The sample has 420 regulation games, 16 single overtime games and one double overtime game.
- Each `player_id` matches a roster NBA ID after checking the SportsDataverse crosswalk and normalized display name. The importer handles ESPN's shorter name for Bobby Portis Jr. explicitly. Seven participants outside the current roster retain ESPN IDs with an `espn:` prefix for historical accounting only. Of 527 roster members, 494 have a season appearance and 493 have played for their current team. Zeke Nnaji has Denver appearances only.
- `team` is the player's team on the date of the game. Trades never transfer an old performance to a new team. `home` is 1 for the home team and 0 for the visitors. Historical team totals include players who have since left.
- All 13 player counting fields reconcile against the separate team box table for all 874 team-games. Individual turnovers exclude separate team turnovers. Every player's points equal twice field goals made plus threes made plus free throws made.

## Reproduce or check the snapshot

The app reads the local CSV. No external requests are required at runtime. From the repository root, run the following commands with Python 3.12.

```powershell
.venv\Scripts\python.exe scripts/import_hoopr.py --check
.venv\Scripts\python.exe scripts/import_hoopr.py
```

The first command checks the normalized CSV. The second rebuilds it after validating the inputs. The script caches source files in `.cache/feeds/2026-12-23`. Use `--cache PATH` for an archive directory containing the four named files. Missing files are fetched from GitHub. Release assets are updated in place, so a future download may fail the digest check. In that case supply the original archived files. A new cutoff requires a new snapshot, updated roster and reviewed provenance.

The normalized CSV has SHA-256 `a0789a38c984030bd3d0f5b8f42fe1f9e97970d6be6f1550bf265edc24f55690` when written as UTF-8 with LF line endings.
