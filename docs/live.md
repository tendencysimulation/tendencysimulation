# Automatic NBA updates

Start FastAPI as described in the [README](../README.md). During the supported regular season (December 23, 2026 through April 11, 2027), the server watches the current Eastern date and catches up on earlier dates in order. This runs while the server is awake, even if the browser closes. No key or scheduled job is needed. Set `TENDENCY_OFFLINE=1` on the server to use saved inputs only.

## On the page

- The schedule shows the selected day and seven days ahead. The default schedule advances to the new Eastern day on refresh. Explicit dates and open analyses stay in place.
- [The browser](../web/useSlate.ts) checks the schedule every 30 seconds when a game is live, delayed or close to tipoff. It otherwise waits up to five minutes. Background tabs pause and refresh when reopened. Offline or cached scores carry the last available timestamp. Provider latency can delay scores.
- The score, period and clock come from the scoreboard. All simulated scores, win rates and player distributions refer to pregame inputs. A changed injury report or historical cutoff prompts a rerun and keeps the previous result visible until the new one succeeds.
- [Pregame reports](injuries.md) are checked for the selected day when it is today or tomorrow. Only an explicit Out designation excludes a player. Rosters stay fixed as of December 23. The two retrospective evaluation reports remain fixed too.

## On the server

[The adapter](../scoreboard.py) reads one Eastern date from [ESPN's NBA scoreboard](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20261225&limit=100). These JSON endpoints are undocumented and can change. Review [provider rights and limitations](providers.md) before relying on them. [The cache](../game_feed.py) shares each request across viewers in one server process. It checks active dates every 30 seconds, upcoming starts within an hour every two minutes, most other dates every ten minutes, distant fixtures hourly and past completed dates every six hours. Errors retry after one minute. The last good scoreboard is also saved under `.cache/scoreboards`. If it is unavailable, the server falls back to schedule data without inventing scores.

[The worker](../sync_games.py) checks the [ESPN game summaries](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=401910184) against the scoreboard. A complete date requires every expected game to have an explicit outcome. Suspended or ongoing games, missing fixtures, inconsistent scores and incomplete player lines hold the cutoff in place. The player ID mapping in `data/espn-ids.json` comes from the [SportsDataverse crosswalk](hoopr.md). Unmatched IDs remain in an ESPN namespace and cannot insert players into a roster.

Daily files are published once to `data/updates/YYYY-MM-DD.json`. The [season reader](../engine/season.py) admits consecutive days strictly before the selected game date. Off-days advance the calendar cutoff after midnight without inventing appearances. A late game remains attached to its original Eastern date. The browser shows the last date with game stats. A backlog or reconciliation failure can leave that date behind the calendar.

## Deployment

Vercel builds the frontend and uses [vercel.json](../vercel.json) to forward `/api/*` to the existing Render service. Keep Vercel Analytics mounted in the React entry point. The Render service installs `requirements.txt` and runs `uvicorn server:app --host 0.0.0.0 --port $PORT`. A single worker avoids duplicating requests. The process needs writable storage for its cache and daily files. These runtime files are excluded from Git. On ephemeral storage the worker rechecks missing days after restart, subject to provider availability. Sleeping instances pause polling. Keep the tracked `data/` inputs available when attaching storage for `data/updates/`.

To verify an update, check `/api/schedule?day=2026-12-23` for 15 games, the feed state, model version, historical cutoff and source timestamps. Compare `/api/matchup?day=2026-12-23&home=LAL&away=DEN` with the same date. Its data revision should be December 22 even after the final.
