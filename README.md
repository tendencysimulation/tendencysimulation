# TENDENCY

Local NBA research app for the 2026–27 season. Browse all 30 teams, simulate a scheduled game and compare the model with recorded box scores. The browser uses React, Vite and TypeScript. FastAPI and NumPy run the simulation. Dated CSV and JSON files keep inputs and results auditable without a database or an account.

## Run locally

Use Python 3.12, a recent Node.js release with native TypeScript support (24 or 26), and pnpm. From the project root on Windows, run the following commands in PowerShell.

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
pnpm install --frozen-lockfile
pnpm build
.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8080
```

On macOS or Linux use `python3 -m venv .venv` and `.venv/bin/python` for the Python commands. Open [TENDENCY](http://127.0.0.1:8080/) or start at one of the saved research views.

- [December 23 replay](http://127.0.0.1:8080/?day=2026-12-23&game=LAL-DEN#results/recap) compares all 15 games with 10,000 simulations each, including minutes and player errors.
- [Lakers vs Nuggets](http://127.0.0.1:8080/?day=2026-12-23&game=LAL-DEN#matchup) shows the pregame model, report, matchup history and rotations.
- [Dončić’s projection](http://127.0.0.1:8080/?day=2026-12-23&game=LAL-DEN#players/1629029/projection) compares his season, last ten games, prior opponent sample and simulated distribution.
- [Model backtest](http://127.0.0.1:8080/?day=2026-12-23&game=LAL-DEN#results/backtest) includes the entire preceding 95-game test period.

For hot reload, run the same uvicorn command with `--port 8000 --reload` and run `pnpm dev` in another terminal. Vite proxies the API. Social cards default to the production Vercel domain. Set `PUBLIC_ORIGIN` before building to use another HTTPS domain. Use a new PNG filename in both image tags when changing the logo to avoid stale thumbnails.

## Explore

- **Parlay builder** is available from the featured game or under Matchup. Enter your own lines for moneyline, spread, game and team totals, or individual and combined player stats. Compare alternate lines and edit up to eight selections. The ticket lasts while navigating within the same loaded matchup. Refreshing clears it.
- Every leg uses the same simulated game index, including overtime. A hit needs every leg to win. A miss has at least one loss. The remaining games have a push and no loss. The independence comparison multiplies individual hit frequencies for reference. The one-miss count requires every other leg to win. When a player is removed, the combined result stays hidden until the ticket is valid again.
- Optional odds are entered manually for the full ticket. Decimal odds imply 1 / price. Positive American odds imply 100 / (100 + price), and negative odds imply |price| / (100 + |price|). These figures include any margin. The tool does not estimate payouts after pushes, validate sportsbook eligibility, or measure an edge. No wager is placed.

- **Edit lineups** before running a matchup. Start with the injury report, choose Full health, or uncheck players on either team. Keep at least five per team. Custom choices follow the saved run. Choose Use injury report to rerun with the same seed and official availability.
- In **Player projections**, swipe, drag the slider or use the arrow buttons to see more statistics. Sort by a header, scroll through the roster, change the sample or compare two active players from the same simulations.

- The calendar uses Eastern dates and shows a day plus seven days ahead, including off-days. Select a fixture to run it. The model supports dates from December 23 through the saved season calendar. December 24 features the previous night’s replay.
- [Automatic updates](docs/live.md) show tipoff changes, quarter clocks, scores and finals. An active game triggers a check every 30 seconds. Each complete, verified day becomes available to later simulations. The pregame batch stays fixed until you choose to rerun it.
- View either roster, game logs, shooting splits, minutes, usage, points plus rebounds and assists, and filters for opponent, venue and sample size. Set a threshold to count outcomes above, equal to or below it.
- Choose 100, 1,000 or 10,000 games. The running scores, win frequencies, trace and player stats come from completed batches. The animation normally takes about 1–3 seconds. Escape, reduced motion or a hidden tab skip it. Network and processing times vary.
- Enter an unsigned 32-bit seed under Simulations. Up to eight runs are remembered per fixture and snapshot on this browser. Every game in the active run can be inspected under Results, including overtime.
- Export a matchup, player, history or evaluation graphic as a local 1600 × 900, 1200 × 1200 or 1080 × 1350 PNG. Copy the suggested post without publishing it.

## Data and reproducibility

The [season input](docs/hoopr.md) contains 437 completed regular-season games and 9,613 appearances through December 22. The [December 23 finals](docs/finals.md) add 15 games and 343 appearances **only for later dates**. The server appends subsequent complete days to its local archive. All dates use the [December 23 roster](docs/rosters.md) with 527 players. Transactions and lineups still require a separate source.

The [injury adapter](docs/injuries.md) looks for the exact game’s NBA report. Every named player sits, including anyone marked Available. Custom can remove additional players. Only Full health includes listed players. Without a report, all players are included and the interface discloses that assumption. Players without season appearances receive a labeled reserve estimate. This policy can spread minutes more widely than a real game does.

No API key is required. To run from local snapshots, set `TENDENCY_OFFLINE=1` before starting FastAPI. An optional server variable, `BALLDONTLIE_API_KEY`, enables fallback schedule retrieval. Never include it in client files.

The [model notes](engine/MODEL.md) explain the fitted inputs and constraints. Both the [historical test](docs/backtest.md) and [December 23 comparison](docs/finals.md) are retrospective reconstructions. These results cannot establish a gambling advantage or calibrated real-world probabilities. Review the [data provider and usage restrictions](docs/providers.md) before any public or wagering-related deployment. No such license or deployment is included.

## Verify and reproduce

Run the web server on 8080 for browser tests. Playwright uses Edge on Windows. Alternatively install Chromium with `pnpm exec playwright install chromium` and set `BROWSER_CHANNEL=chromium`.

```powershell
.venv\Scripts\python.exe -m unittest discover -q
pnpm test
pnpm e2e
```

The following commands are optional. The first three verify the source files using the local cache or network. Release assets can change and the pinned check rejects a different digest. The last two rebuild the saved evaluations, so preserve the old reports before changing model or data versions.

```powershell
.venv\Scripts\python.exe scripts/import_hoopr.py --check
.venv\Scripts\python.exe -m scripts.import_injuries 2026-12-10 2026-12-23 --check
.venv\Scripts\python.exe scripts/import_finals.py --check
.venv\Scripts\python.exe -m engine.backtest
.venv\Scripts\python.exe -m engine.recap
```

Restart the server after replacing a snapshot. Change `engine.VERSION` when changing the model or its historical inputs. Keep the release files and exact dependencies for replay.

## Recommended next work

1. Confirm production data rights and automate roster transactions. Persist daily archives across server replacements and archive forecasts before tipoff.
2. Evaluate the full-roster rule against confirmed rotation and lineup data over a larger prospective sample. Track errors for starters, reserves and returns from injury separately.
3. Test additional matchup variables on later dates. The existing prior-meeting adjustment slightly worsened regulation score error in the rematch test. Validate any changes before promoting them.
