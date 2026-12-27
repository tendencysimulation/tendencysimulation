# Roster snapshot · December 23, 2026

[The roster CSV](../data/rosters-2026-12-23.csv) covers the 30 NBA teams and 527 players on the NBA.com 2026–27 team pages checked on December 23. Each row stores a team code, NBA player ID, name, jersey number as text, listed position and a two-way flag. The [league catalog](../engine/league.py) contains the official source URL for each team. Those pages change over time. The saved roster stays fixed for each matchup on or after December 23 until a new snapshot is imported.

The [Lakers game notes](https://www.nba.com/gamenotes/lakers.pdf#page=2) corroborate all 18 Lakers. Numbers missing or duplicated in the team feeds were checked against team game notes, including [Atlanta](https://www.nba.com/gamenotes/hawks.pdf#page=2), [Chicago](https://www.nba.com/gamenotes/bulls.pdf#page=2), [Denver](https://www.nba.com/gamenotes/nuggets.pdf#page=2), [LA Clippers](https://www.nba.com/gamenotes/clippers.pdf#page=2), [New Orleans](https://www.nba.com/gamenotes/pelicans.pdf#page=2), [Toronto](https://www.nba.com/gamenotes/raptors.pdf#page=3), [Utah](https://www.nba.com/gamenotes/jazz.pdf#page=34) and [Washington](https://www.nba.com/gamenotes/wizards.pdf#page=2). The December 16 [Denver trade announcement](https://www.nba.com/nuggets/news/nuggets-acquire-rui-hachimura-derrick-jones-jr-and-kris-dunn) confirms the changed assignments.

## Matching players to the season

The [season import](hoopr.md) joins ESPN athlete IDs to NBA player IDs through the SportsDataverse crosswalk and checks names against the roster. Of 527 current players, 494 have at least one recorded appearance through December 22. The remaining 33 have no observed season performance. Their profiles retain the roster entry and show the missing sample. Seven former players remain in historical box scores for team accounting.

Player logs follow each individual across trades. For example, Rui Hachimura's profile includes 22 Clippers appearances and two Nuggets appearances. Each team retains the points scored in its own games. Zeke Nnaji is listed with the Clippers but has played only for Denver in the sample.

## Minutes and availability

Roster order is a display choice. It places the listed team scoring leader first when present and otherwise follows minutes per game from the [ESPN team statistics pages](https://www.espn.com/nba/team/stats/_/name/lal) checked on December 23. Unmatched players follow in source order.

The [rotation model](../engine/fit.py) draws from recorded team minutes with a recency weight learned from earlier games. It uses each acquisition's observed role on the new team where available, and prior-team minutes until a debut. For players without a season sample, the engine uses a labeled reserve estimate. It uses pooled event rates and minutes based on season debuts after opening night. These estimates cannot confirm an injury, a starting role or game-day availability.

Historical averages count appearances, including appearances rounded to zero minutes in the source. By default, all players listed on that game’s [injury report](injuries.md) receive zero minutes. Every other player participates in every draw. This policy can use a deeper bench than the actual coach does.

The [backtest](../engine/backtest.py) reconstructs membership from each player's most recent appearance before the forecast date. It cannot establish the exact date of a signing, release or trade before the player's first game for the new team.

## Refreshing the roster

No automated roster refresh runs. For a new cutoff, preserve the existing archive, create a new dated roster file, verify NBA IDs and jersey numbers, update the catalog date and rebuild the season import. Update the model version and saved-run key, regenerate the validation report and check that histories, team assignments and roster counts agree before serving the new snapshot.
