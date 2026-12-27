# Pregame availability

The archive also includes all 13 games on December 25–26. For example, the [December 25 pregame report](https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-25_04_45PM.pdf) lists Luka Dončić as Out against Philadelphia.

The default rules below apply to `lineup=report`. Both matchup and simulation requests also accept `lineup=healthy` to include everyone or `lineup=custom&out=1629029` to exclude additional comma-separated player IDs across both teams. Keep at least five players per team. Hypothetical runs preserve the source report, use separate cache entries and do not change historical results.

[The local report index](../data/injuries.json) covers all 15 games on December 23 and all 95 games in the December 10–22 test window. These are reconstructed from 63 dated NBA injury reports. Each entry stores its NBA PDF link, publication time, scheduled tipoff, teams and status by NBA player ID. All times use Eastern time with a UTC offset. Each report was published 15 minutes before scheduled tipoff. There are no medical details in the index.

Interactive simulations exclude every named player for the exact date, venue and opponent. This includes Available, Probable, Questionable, Doubtful and Out. This conservative choice can exclude players cleared to play. Only Full health bypasses the report. Archived accuracy evaluations retain their original Out-only rule. NBA reports can give reasons other than injury for an Out designation, including G League assignment. A report is a snapshot and may differ from the final lineup.

All 30 teams had listings on December 23. The reports list 123 players Out and 33 Available. On [page 9 of the 9:45 PM report](https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-23_09_45PM.pdf#page=9), Denver listed Trevon Brazile and Cam Whitmore Out. Los Angeles listed Quentin Grimes and Adou Thiero Available. Luka Dončić was unlisted.

Houston has no team entry in the [December 10 report](https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-10_10_15PM.pdf) or [December 13 report](https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-13_05_45PM.pdf) used for those two games. No exclusions were applied for Houston in those games. In the [December 24, 5 AM report](https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-24_05_00AM.pdf), all ten teams scheduled for December 25 had yet to submit. Missing reports never inherit earlier statuses.

## Reproducing the snapshot

Run the importer from the project root with the application's Python environment. The application install includes the PDF reader. Stored reports and both historical replays work offline.

```sh
python -m pip install -r scripts/requirements-injuries.txt
python -m scripts.import_injuries 2026-12-10 2026-12-23 --check
python -m unittest tests.test_injury_import
```

For a new slate, run `python -m scripts.import_injuries 2026-12-25` when the reports are available. The date argument selects games. Supply an optional second date for an inclusive range. By default the cutoff is the latest quarter hour in Eastern time, capped for each game at 15 minutes before tipoff. Use `--as-of 2026-12-24T05:00:00-05:00` to select a specific earlier cutoff. Requests reuse files in `.cache/injuries`. A missing PDF raises an error. Games without submitted team listings are skipped. The script rejects overwriting a newer report with an older one and writes changes atomically. Restart the server after an update. Keep prior inputs and the matching model version for exact replay.

## Upcoming games

The [report adapter](../status_feed.py) checks the selected Eastern date for today's or tomorrow’s scheduled games when the calendar, matchup or simulation is requested. It reuses the latest quarter-hour NBA PDF across teams, tries the preceding quarter if the newest file is unavailable and never reads a report later than 15 minutes before the scheduled tip. This is a request-time check. No background task runs. Set `TENDENCY_OFFLINE=1` to disable the PDF check. The roster and performance inputs remain dated snapshots.

The selected report time is part of the browser replay key. New designations change the simulation cache key. A missing report is identified on the matchup and keeps the full roster eligible. If a newer report fails validation the app retains a saved snapshot for that fixture when available and shows its timestamp. For a permanent copy, use the importer with the report's exact cutoff.

## Reconciliation

The importer uses the NBA report's date, team and player columns. The 13 December 10 flex games use the [6:45 PM report](https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-10_06_45PM.pdf) to recover schedule entries missing from the original calendar. December 18 uses the revised 7 PM Toronto and 8 PM Miami tipoffs, corroborated by the [ESPN schedule via SportsDataverse](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_schedules). Each PDF header timestamp and printed tip time must agree with the requested report and fixture.

The join uses team and normalized name against the [roster snapshot](rosters.md) and [season box scores](hoopr.md). Christopher Cenac Jr. matches Chris Cenac Jr. and Hansen Yang matches Yang Hansen. Toronto's earlier Kevin McCullar Jr. listing matches NBA ID 1641755 in the [2027 crosswalk](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/nba_crosswalk). Ambiguous or unmatched names stop an import. Historical appearance records are never used to decide which injuries to apply. The tests independently check the historical exclusions against recorded appearances after the import.

The application uses saved reports for research. See [provider and usage limits](providers.md) before distributing the data or applying it to wagering.
