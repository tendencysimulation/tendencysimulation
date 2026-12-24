# Pregame team ratings and previous meetings

The [team model](../engine/teamfit.py) estimates scoring over 48 minutes. It uses the dated game totals and period scores in the [December 23 snapshot](../data/games-2026-12-23.csv), loaded by [season.py](../engine/season.py). That snapshot covers 437 regular-season games through December 22. The home and away points at the end of the fourth quarter are available for all 437 games.

## How earlier games affect each estimate

Each game provides one pace observation and two scoring observations. The pace estimate averages the teams’ estimated possession counts and scales the result to 48 minutes. This is a box-score approximation. In overtime games it includes extra-period activity in the pace estimate even though the scoring targets come from the first four quarters.

The pace regression adds each team's tempo effect to a league intercept. The scoring regression estimates points per possession using an intercept, the scoring team's offense, its opponent's defense and a signed home effect. Both regressions apply ridge regularization to team effects. The intercepts and shared venue effect are unpenalized. Multiplying the predicted scoring rates by predicted pace gives the baseline scores.

For a rematch, the model compares each side's scoring rate in every earlier meeting to what the current pregame ratings imply for that earlier venue. This preserves team identity when home court changes. The mean difference across those games is the pair-specific residual. The model multiplies it by a single league-wide coefficient, adds it to the baseline scoring rate, then multiplies by predicted pace. A first meeting has zero adjustment. Both forecasts include team season records, so the baseline can already reflect prior meetings indirectly.

## Fitting and validation

The first 48 of 60 distinct game dates comprise the development period, ending December 8. The model predicts each development date after the first with data strictly from previous dates. It evaluates 17 candidate penalties spaced logarithmically from 0.1 to 1,000. The pace and efficiency regressions each select the penalty with the lowest accumulated squared error in their own target. On the 97 development rematches, least squares through the origin fits the relation between pregame pair residuals and subsequent efficiency errors. The fitted coefficient is −0.122. This small reversal in the development sample gives no assurance that prior matchup results predict future outcomes.

The chosen penalties and matchup coefficient remain fixed for the final 12 dates, December 10–22. Team ratings update at the end of each date, after every forecast for that date. A simple comparison uses each team's mean regulation scoring to date. No test date, opponent or overtime result is removed. After validation, the final ratings use all completed games.

| Mean absolute error in points | With matchup adjustment | Without explicit matchup adjustment | Team scoring average |
| --- | ---: | ---: | ---: |
| Regulation score per team, 95 games | 8.74 | 8.73 | 8.90 |
| Regulation score per team, 53 rematches | 9.23 | 9.20 | — |
| Regulation margin, 95 games | 10.96 | 10.85 | — |

The explicit matchup adjustment slightly increased error in this short test. The difference is too small to establish a durable effect. These retrospective results measure only the team score and pace component. They do not establish accuracy for individual players, full simulations, probabilities or financial decisions. The snapshot may include later corrections to earlier box scores. Historical as-of revisions, roster availability and injuries were unavailable to this component.

## Reproduction

Run from the project root with the installed dependencies.

```python
from engine.season import season
from engine.teamfit import fit_context

context = fit_context(season().fixtures)
print(context.validation)
print(context.forecast("LAL", "DEN"))  # home, away
```

For separate validation, `fit_context(fixtures, evaluate=callback)` calls `callback(fitted, day)` once for each held-out date. Each independent pregame context contains only earlier game results. The callback receives an ISO date string and must also restrict any other data it uses to information available before that date.

Callers supplying other fixtures should provide both `homeRegPts` and `awayRegPts`. Without them, overtime finals are scaled by the ratio of regulation minutes to total game minutes. The `estimatedRegulationGames` field counts such approximations within the holdout.
