# NBA data sources and use

Reviewed December 24, 2026. TENDENCY runs locally with a dated set of game logs, rosters and schedules. The local research build needs no subscription or API credentials. Public distribution and wagering use have separate rights considerations.

## What powers the app

| Data | Source | Coverage and refresh |
| --- | --- | --- |
| Player and team performance | [SportsDataverse’s ESPN player boxes](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_player_boxscores), team boxes, period scores and player IDs | The December 23 pregame snapshot covers 437 regular-season games and 9,613 appearances across 30 teams through December 22. The app reads the local CSV. |
| Current team membership | [NBA.com team pages](../engine/league.py) and team game notes | [527 players on December 23](rosters.md), including two-way contracts. Membership alone cannot establish game-day availability. |
| Live scoreboard and daily results | [ESPN scoreboard](https://www.espn.com/nba/scoreboard) and game summaries | [Automatic checks](live.md) refresh in-progress games at 30-second intervals. The service is undocumented. Completed player boxes must pass reconciliation before entering later forecasts. |
| Saved schedule | [NBA.com’s regular-season calendar](https://cdn.nba.com/manage/2026/08/2026-27-NBA-Regular-Season-Schedule-By-Date-1.pdf) and [daily listings](https://www.nba.com/games?date=2026-12-23) | Fallback fixtures use Eastern dates and times. December 23–30 were checked on December 23. |
| Optional fallback | [BALLDONTLIE Games](https://nba.balldontlie.io/#get-all-games) | A server-side `BALLDONTLIE_API_KEY` enables schedule requests on cache misses when ESPN is unavailable. Responses use a 15-minute cache window. |

The [season import guide](hoopr.md) identifies all four release assets, their timestamps, attribution, coverage limits, exact verification command and cache location. The [importer](../scripts/import_hoopr.py) checks source digests, reconciles every team's player totals and preserves each player's team at the time of the game. A missing source or unexpected revision stops the import. Changing the schedule provider does not update player statistics or roster membership.

Team projections use historical performance including previous meetings. The [retrospective evaluation](../engine/backtest.py) reconstructs pregame samples from earlier dates. The model uses [pregame injury reports](injuries.md) and includes the [December 23 finals](finals.md) only for subsequent dates. Starting lineups and historical revisions remain unavailable. The results measure errors on completed games and do not establish profitability.

## Attribution and publication

- Data from [SportsDataverse](https://sportsdataverse.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), adapted for TENDENCY. Credit the compilation and link to the release when sharing derived work. [SportsDataverse's data-use statement](https://github.com/sportsdataverse/sportsdataverse-data/blob/main/DATA-USE.md) covers its own work. Upstream rights remain separate.
- [ESPN points to Disney's terms](https://support.espn.com/hc/en-us/articles/360035445091-Terms-of-Use). [Section 2 of the US terms](https://disneytermsofuse.com/english/) describes a personal, noncommercial consumer license and restrictions on copying, redistribution and automated extraction. No public data license from ESPN has been obtained.
- [NBA.com’s terms, section 9](https://www.nba.com/termsofuse), restrict the use of NBA statistics supplied by its services, including a prohibition on gambling-related use. TENDENCY uses NBA.com for roster, status and calendar information. The performance logs come from the SportsDataverse ESPN releases and ESPN game summaries. Review those uses separately before distribution.
- Before publishing a public or wagering-oriented service, confirm that the selected sources cover the intended display, storage, model training, evaluation, exported images and geography. Replace any source lacking the relevant rights. A free site can still require a license.

## Options for a future live feed

**BALLDONTLIE.** The [NBA account tiers](https://nba.balldontlie.io/#account-tiers) include games on the free plan. Individual game statistics and current injuries start at ALL-STAR, listed at US$9.99 per month. GOAT, listed at US$39.99 per month, adds box scores, advanced stats and historical injury snapshots. [Injury coverage](https://nba.balldontlie.io/#injury-snapshots) begins partway through November 2, 2026. Earlier games need an explicit missing-data policy.

[The provider's terms, sections 2, 6 and 11](https://www.balldontlie.io/terms), address analysis, publication, lawful wagering uses and independent verification. Third-party rights remain separate. A production adapter should keep credentials on the server, follow pagination, respect request limits and preserve the first observation time of lineup changes and corrections.

**SportsDataIO.** Its [licensing FAQ](https://sportsdata.io/help/data-rights-and-licensing-questions) describes agreements for public apps, modeling and betting analysis. Confirm which feeds, derived outputs and exports an agreement covers.

**Sportradar.** Its [trial terms](https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions) limit free access to internal evaluation. A production agreement would need to cover the intended audience and uses.
