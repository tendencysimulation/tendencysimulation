# NBA data options

Reviewed 23 December 2026. Phase 1 uses locally generated synthetic data. No provider account, key or subscription is required. No provider data was used to fit or validate this demo.

## Recommendation

Evaluate **BALLDONTLIE** first for a future public release. Its [NBA coverage and pricing](https://nba.balldontlie.io/#account-tiers) and [terms, sections 5–11](https://www.balldontlie.io/terms) fit a small research project. The free tier covers teams, players and games at five requests per minute. Individual game logs and current injury reports require at least ALL-STAR, listed at US$9.99 per month for the NBA. The separate box score endpoint and advanced stats require GOAT, listed at US$39.99 per month. Try aggregating individual game logs and reconciling them against final scores before considering that upgrade.

Section 6 permits caching, modeling and publishing lawfully obtained data, including derived graphics. Keep credentials private, respect plan limits and avoid implying league endorsement. Third-party rights, including rights in team logos, remain separate. Recheck permissions and pricing before launch.

One important gap for this matchup is timing. [Injury snapshots](https://nba.balldontlie.io/#injury-snapshots) start on November 2, 2026. They cannot establish availability for the demo's February 2026 date. In a historical test with no pregame snapshot, omit the injury input. Using who actually played would leak information.

## Alternatives

- **SportsDataIO** offers [final box scores and season game logs](https://sportsdata.io/developers/api-documentation/nba). [Discovery Lab](https://discoverylab.sportsdata.io/) offers last season for free for personal research. Its [licensing FAQ](https://sportsdata.io/help/data-rights-and-licensing-questions) requires a commercial agreement for a public app, even if access is free. Ask for a quote covering model outputs, exports, attribution and retention before publishing. The [standard trial](https://sportsdata.io/developers/apis) scrambles data.
- **Sportradar** provides [game summaries, play-by-play and on-court detail](https://developer.sportradar.com/basketball/docs/nba-ig-live-game-retrieval). This could support later lineup research. [Trial terms, section 3](https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions) restrict use to internal evaluation and prohibit publication. A production agreement would need to cover the site and social graphics.

## Future integration

1. Put a server-side adapter in front of each source, including any authorized CSV or JSON import. Map provider IDs to stable player, game and team IDs. Normalize times to UTC, preserve missing values and keep each player's team as of that game.
2. Fetch once per refresh window with a server-held key. Cache by provider, endpoint, filters and cursor. Follow pagination to completion, back off on rate limits and store corrections separately with their first observed time. Validate final scores, shooting totals, minutes and overtime before promoting a snapshot.
3. Pass the same dated snapshot to profiles and the simulation. Save its ID, forecast cutoff, model version, seed and predictions before tipoff. Backtests should use only revisions available by the cutoff. Keep results for every eligible game.
4. Show source and freshness on screen and in exports. Mark stale data or report unavailable coverage explicitly. Keep demo mode separate and never silently fill a missing observation with a synthetic one.
