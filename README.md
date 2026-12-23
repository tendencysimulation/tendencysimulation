# TENDENCY

An NBA schedule and Monte Carlo simulator. Pick a date, select a game, then inspect its team scores, player distributions or any individual box score. No accounts or payments are required.

**The schedule and the model have different sources.** The saved calendar contains NBA fixtures. All games use the [December 23, 2026 NBA rosters](docs/rosters.md), including two-way players. The game logs, team records, rotations and projected results are synthetic. A win percentage describes this simulator alone. It has no measured forecasting accuracy.

## Run locally

Use Python 3.12, Node.js 24 and pnpm 11. From the repository root in Windows PowerShell:

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
pnpm install --frozen-lockfile
pnpm build
.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8080
```

Open [TENDENCY](http://127.0.0.1:8080). If this workspace already has the installed environment and build, only the last command is needed. On macOS or Linux, create the environment with `python3.12 -m venv .venv` and use `.venv/bin/python` in place of the Windows executable. The frontend build type-checks the React code and bundles the fonts locally.

For frontend development, start the same Python service on port 8000 with `--reload` and run `pnpm dev` in a second terminal. Vite proxies API requests from [port 5173](http://127.0.0.1:5173). Stop each server with Ctrl+C.

## Try it

- [December 23, 2026](http://127.0.0.1:8080/?day=2026-12-23) contains 15 games. The date strip shows the selected starting day plus the next seven days. Choose **Full week** to see all 59 games for December 23–30 together, including a separate off-day listing for December 24. Dates and tipoffs use Eastern time. Select any game to run a simulation. Each fixture has its own URL and recent batches.
- **Run simulation** uses 100, 1,000 or 10,000 draws. Watch the cumulative win frequencies, scores and player averages as games arrive. The display takes approximately 1.6, 3 or 5.4 seconds respectively after the first group arrives, with a nine-second animation limit from the start of the request. Slow network or engine work can continue after the animation closes. Use **Skip animation** or Escape to go straight to the final result when ready. Reduced motion bypasses animation.
- [Boston vs Portland](http://127.0.0.1:8080/?day=2026-12-23&game=BOS-POR#matchup) is a non-Lakers example. The home team is on the left in the simulator. Schedule rows use away @ home.
- [Lakers vs Warriors](http://127.0.0.1:8080/?demo=1#matchup) uses a fictional matchup date and the same December roster snapshot. Under Simulations, enter seed 42 and 10,000 games. The current engine returns 4,384 Lakers wins. Previously saved v3 runs retain their original draw order through Replay.
- Players covers every rostered player in the selected game. Switch between history and simulation. Filter the 40-game sample by last 5, 10 or 20, full season, opponent, home or away. Select a statistic, inspect the chart with a pointer or arrow keys, and move the threshold to count below, equal and above outcomes.
- Results offers indexed navigation, a random game and a search for overtime when present. Swipe wide box scores horizontally on mobile. This is a simulation viewer. There is no real-game backtest yet.
- Export renders a matchup, player projection or filtered history locally at 1600 × 900, 1200 × 1200 or 1080 × 1350. Copy X post copies factual text only. If clipboard access fails, select the text manually. No posting integration is installed.

## Calendar and provenance

[The NBA’s initial 2026–27 schedule](https://cdn.nba.com/manage/2026/08/2026-27-NBA-Regular-Season-Schedule-By-Date-1.pdf) supplies the 1,200 rows in [data/schedule.csv](data/schedule.csv). It was released August 13, 2026. Dates can change. Games from [December 23](https://www.nba.com/games?date=2026-12-23) through [December 30](https://www.nba.com/games?date=2026-12-30) were checked against NBA.com’s daily listings on December 23. The December 23 calendar grid confirms December 24 as an off-day. Saved dates run October 20 through April 11. The December 4–11 Cup scheduling window is unavailable in that release. The app distinguishes unavailable dates from confirmed off-days. The calendar reports scheduled starts, with no live scores or game status.

`GET /api/schedule?day=2026-12-25&start=2026-12-23` returns the selected day and a `week` array of eight calendar dates. Omit `start` to begin with the selected day. Only the selected date queries the optional provider. Other dates use the saved calendar and each includes its source where known. Unknown game lists are null and confirmed off-days have an empty list.

An optional server-side [BALLDONTLIE games adapter](https://nba.balldontlie.io/#get-all-games) takes precedence when the process environment contains `BALLDONTLIE_API_KEY`. Supply credentials through your server environment only. Never place a key in the client or in a Vite variable. The adapter requests a single day, caches for up to 15 minutes, and rejects partial pages or invalid fixtures. On failure, the saved NBA schedule is used where covered and the source changes visibly. Configuring this key does **not** import real player statistics. See [provider research](docs/providers.md) before public deployment. No provider subscription is required to use the saved schedule.

## Model and implementation

[Full model notes](engine/MODEL.md) document assumptions, equations and inputs. Each team resamples a complete regulation rotation. Both share one pace draw. Per-minute action rates fitted from the demo logs allocate two- and three-point attempts, free throw trips and turnovers. Conditional binomial draws decide makes. Misses feed a rebound pool. An offensive rebound extends play. A teammate can receive an assist on a made field goal. Ties add separate five-minute overtime periods.

Python and NumPy calculate every box score. The FastAPI server sends a compressed, column-oriented batch to React. The same index identifies the same game across every series. The client computes frequencies, histograms, linear percentiles and population standard deviations from those values. Score curves are Gaussian kernel estimates using Scott’s bandwidth. The chart’s y-axis shows smoothed percent per point. Player bars are empirical counts or frequencies.

Animated runs request `?stream=true` on the simulation endpoint. The engine generates 10, 20 or 40 groups, each with complete games including overtime. [The stream reader](web/simulation.ts) validates and appends these groups in order. Every displayed number comes from completed games. A partial or failed response cannot replace the previous batch. The regular JSON endpoint follows the same simulation order as the streamed version.

- [server.py](server.py) serves the compiled site, the schedule and the simulation API. See [interactive endpoint documentation](http://127.0.0.1:8080/docs).
- [engine/](engine/) separates the demonstration generator and league catalog from fitted parameters and simulation logic.
- [web/](web/) contains React and TypeScript, CSS, SVG charts and the Canvas renderer. No external font or image requests are needed.
- Each browser stores up to eight run configurations per game. The server caches the last four batches in memory. To replay after eviction, preserve the matchup, count, seed, model and NumPy versions. There is no permanent prediction archive.

## Verify

With the production build running on port 8080:

```powershell
.venv\Scripts\python.exe -m unittest discover -v
pnpm test
pnpm e2e
```

Playwright uses Edge on Windows. On other systems run `pnpm exec playwright install chromium` first. Set `BROWSER_CHANNEL` or `BASE_URL` to change the test browser or server. The suite checks scoring, minutes, rebounds, assist eligibility, overtime, deterministic replay, API responses, daily games, responsive layouts, threshold math, player filters and real PNG downloads.

## Limits and next steps

1. Obtain rights-cleared, timestamped player and rotation data. Replace synthetic inputs through a validated adapter and handle missing observations explicitly. Synthetic game logs depend on the selected opponent. The roster snapshot is fixed for every date.
2. Save each forecast before tipoff. Run chronological backtests against simple baselines, including misses, error metrics, interval coverage and calibration. Larger runs reduce random sampling noise without correcting bias.
3. Validate lineup, availability, rest and opponent effects before adding scenarios. The current model has no confirmed injuries, minute limits, lineup overlap or fitted home advantage.
4. Before hosting, review schedule redistribution permissions, set `PUBLIC_ORIGIN` to the final HTTPS origin before building for absolute social preview metadata, and add rate limiting, job isolation and durable storage. The current generic preview is a labeled sample export. No public deployment, AI research service or paid infrastructure is included.
