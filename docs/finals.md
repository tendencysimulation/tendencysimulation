# December 23 results

The [outcome file](../data/finals-2026-12-23.json) contains all 15 regular-season games played on December 23, 2026, using Eastern dates. It was retrieved December 24 at approximately 5:09 a.m. ET from the [ESPN scoreboard](https://www.espn.com/nba/scoreboard/_/date/20261223) and individual ESPN game summaries. Each record links to its box score. This is a local research snapshot. Verify provider permissions before publishing or reusing data for wagering.

The [importer](../scripts/import_finals.py) checks that the 15 completed events match the saved schedule, that both ESPN endpoints agree on team identities, scores and periods, and that every player line reconciles to team shooting and counting totals. Whole-minute entries can differ from exact playing time because of rounding. All 30 teams are within two minutes of the expected total. The [Boston–Portland game](https://www.espn.com/nba/boxscore/_/gameId/401910175) was tied at 90 after regulation and ended 107–104 in overtime.

The file includes 343 appearances. It omits players marked as DNP. Team and normalized full name identify each player in the December 23 roster, with ESPN's Bobby Portis matched to Miami's Bobby Portis Jr. The importer stops on ambiguous identities, missing data or reconciliation errors. The [Lakers–Nuggets box](https://www.espn.com/nba/boxscore/_/gameId/401910184) records 24 points in 24 rounded minutes for Luka Dončić. He [left in the third quarter](https://www.nba.com/game/0022600435) with a quad contusion. That midgame event was unknown at tipoff.

Keep these outcomes separate from the December 23 pregame model. The season CSV ends December 22. December 23 outcomes can score reconstructions and inform forecasts for later dates. Reconstructing a forecast after a game cannot prove that it was published before tipoff.

From the project root with the Python environment active, run the following to recheck the local file and optionally compare with the upstream responses.

```sh
python -m unittest tests.test_finals
python scripts/import_finals.py --check
```

The second command requires network access. Omitting `--check` replaces the outcome file only after all 15 games reconcile. ESPN can correct earlier box scores or change its feed. Review any discrepancy before updating the saved results.

During a second check later on December 24, the [Utah–New York summary](https://www.espn.com/nba/boxscore/_/gameId/401910178) reported 81 Utah field goal attempts and 38 rebounds. Its individual rows summed to 80 and 37. The player rows still matched the archived lines. The importer rejected the revised totals, keeping the original reconciled snapshot. The other 14 boxes matched in full.

## Replay and measurements

[The simulator](../engine/recap.py) reconstructed all 15 forecasts **after** the games. It used only the 437 games through December 22, the December 23 roster and each fixture’s [official NBA report 15 minutes before tipoff](injuries.md). It drew 10,000 games per fixture with seed 42 and attached the outcomes only after every projection existed. The [full comparison](../data/recap.json) includes all misses. Subsequent matchups use 452 games and 9,956 appearances. No coefficients were tuned to force the replay toward its observed scores.

| Measure | Model | Simple baseline |
| --- | ---: | ---: |
| Final score MAE per team | 12.01 | 11.97 |
| Points MAE per matched appearance | 4.39 | 4.51 |
| Rebounds MAE per matched appearance | 1.81 | 1.86 |
| Assists MAE per matched appearance | 1.28 | 1.27 |
| Minutes MAE per matched appearance | 5.04 | 5.33 |

The team baseline uses earlier average final scores. The player comparison uses earlier per-appearance averages for the 340 actual participants with previous observations. There were 343 actual appearances. The model included all 404 roster members without an Out designation and excluded 123. Of those included, 61 did not play. Their actual zeros remain in the full-roster comparison, with points MAE 3.04 over 527 roster members.

The team with a simulated win frequency above 50% won 7 of 15 times. Home win Brier score was 0.2312. The middle 80% interval covered 22 of 30 team scores. The 49.9% Atlanta estimate was close enough to a tie for seed variation to affect the winner count. This single slate cannot establish calibration.

For Denver at Los Angeles the simulated mean scores were 112.9 and 116.8, respectively. The final was 132–110. Dončić played every draw and averaged 32.9 points in 34.7 minutes, compared with 36.5 points over his 24 previous appearances. His 24 actual points brought the season average to 36.0 over 25 games for later projections.
