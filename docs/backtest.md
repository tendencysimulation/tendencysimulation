# How the full simulation performed

This is a retrospective reconstruction using the [December 23, 2026 snapshot](hoopr.md). It covers **every game on the final 12 game dates**, December 10–22. The [saved report](../data/validation.json) includes estimates and outcomes for all 95 games, including three that went to overtime. It also records player projections and actuals, including absences.

## Team outcomes

The simulator ran 10,000 draws per game, or 950,000 in total. It scored all 190 team finals and all 95 home-minus-away margins, including overtime. Each point forecast is the mean of the draws.

| Metric | Simulation | Simple comparison |
| --- | ---: | ---: |
| Team score mean absolute error, points | 8.67 | 8.82 |
| Home margin mean absolute error, points | 10.97 | 11.23 |
| Home win Brier score | 0.2357 | 0.2504 |

The score comparison uses each team's mean final points from earlier dates. Subtracting the two averages gives the comparison margin. The win comparison uses the league-wide share of games won by the home team before that date. Brier score averages the squared difference between a simulated home-win frequency and the actual outcome, coded 1 for a win and 0 otherwise. Lower scores are better.

The simulator's team score root mean squared error was **11.03 points**. Its 10th–90th percentile intervals contained 161 of 190 scores, or **84.7%**. Coverage counts both endpoints. A wide interval can cover many outcomes, and a favorable Brier score alone cannot establish probability calibration.

## Players and availability

The pregame cohort assigns each player to the team of their latest earlier appearance. It includes everyone with that assignment, even after long absences. No current roster, actual game lineup or later trade information determines eligibility. A missing box-score row for an eligible player counts as a zero for that team. A recorded appearance counts as played even when its rounded minutes are zero. This convention is a statistical proxy for availability.

There were 3,145 forecasts across 500 players, including 1,109 nonappearances. Another 19 observed appearances fell outside the pregame cohort, for example when a player had no previous game with the new team. These are listed in each game's `missed` field and excluded from the player-error denominators. All corresponding points still count toward actual team scores.

| Stat | MAE across 3,145 forecasts | Simple comparison MAE | P10–P90 coverage |
| --- | ---: | ---: | ---: |
| Points | 3.10 | 4.30 | 86.4% |
| Rebounds | 1.31 | 1.74 | 88.7% |
| Assists | 0.91 | 1.18 | 91.8% |

The simple comparison divides the player's previous production for the assigned team by the number of team games since the player's first appearance there. It includes zeros for missed games. The simulator gives no minutes to players listed Out in the [pregame NBA reports](injuries.md). In two Houston games the report omitted the team, so all its inferred players were included. The simple comparison has no injury information.

**When a player appeared**, the differences were smaller. The following diagnostic uses 2,036 player-games where the player had a recorded appearance and received positive minutes in at least one draw. No player in this cohort who actually appeared was listed Out.

| Stat | MAE conditional on playing | Prior per-appearance average MAE |
| --- | ---: | ---: |
| Points | 4.33 | 4.46 |
| Rebounds | 1.80 | 1.83 |
| Assists | 1.29 | 1.32 |

Conditional projections average only draws with positive minutes. The comparison averages all the player's prior appearances across teams. The actual appearance is known only after the game and is used here solely to define the diagnostic subset.

## Chronology and limits

1. The [team model](teamfit.md) learned its shrinkage and previous-meeting coefficient from the first 48 game dates. Those choices stayed fixed throughout the holdout. Its separate regulation-score test found slightly higher error after adding the matchup adjustment.
2. Before each held-out date, [backtest.py](../engine/backtest.py) restricts every fixture, team history, player log and box score to earlier dates. It refits team ratings, player rates, rotation weighting and the matchup's scoring and pace inputs using that history. All forecasts on the date are generated before any outcomes for that date are attached.
3. The simulator uses the numeric game ID as its seed, orders the inferred player IDs lexicographically and generates 40 groups of 250 complete games. The report stores team arrays in home–away order and player arrays in points–rebounds–assists order.

The input is a later snapshot and may contain corrections made after a game. These forecasts were reconstructed after the fact. We have no contemporaneous archive of published projections or exact roster changes. The 95 games span a short period and share players and teams, so treating every forecast as independent would overstate the evidence. No market prices, costs or betting returns were tested. These results do not establish a betting advantage.

## Reproduction

From the repository root, use the project's pinned Python dependencies. The first command regenerates the saved report. The second independently audits the data and metrics and replays a seeded overtime matchup.

```powershell
.venv\Scripts\python.exe -m engine.backtest
.venv\Scripts\python.exe -m unittest tests.test_backtest -v
```
