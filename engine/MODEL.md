# How the Phase 1 model works

The question here is how often a particular outcome occurs **under this synthetic model**. Team membership comes from the [December 23 roster snapshot](../docs/rosters.md). All fitted performance rates and rotations come from synthetic logs. No forecast accuracy has been established.

## Reproducing a batch

With the project's dependencies installed, run this from the project root.

```python
from engine import history, simulate

teams = history()["teams"]
batch = simulate(10_000, 42)
home, away = batch.summary()["teams"]
print(sum(a > b for a, b in zip(home["scores"], away["scores"])))
print(batch.game(0))   # First game, indexed from zero
```

Every distinct ordered pair of the 30 codes in `engine.TEAMS` works. The first code is the home team. For example, `history("DEN", "NYK")` and `simulate(1_000, 42, "DEN", "NYK")` select the same matchup. Omitting both codes selects LAL at home against GSW. Record the two codes with the seed and count when replaying a batch.

With NumPy 2.3.5 and this fixture, seed 42 over 10,000 games produces 4,384 Lakers wins on `demo-4`. To replay the former `demo-3` draw order, use `simulate(10_000, 42, legacy=True)` or add `?legacy=true` to the simulation URL. That run produces 4,386 Lakers wins. Replay requires holding the matchup, seed, total count, source, model and library versions fixed.

### Progressive simulation

The `demo-4` engine keeps one random generator per request and finishes a group of games, including all overtime periods, before starting the next. Runs of 100, 1,000 and 10,000 games use 10 groups of 10, 20 groups of 50 and 40 groups of 250 respectively. Group size affects the order of random draws. The basketball model is unchanged.

Use `engine.simulate_chunks(1_000, 42)` or `/api/simulate/1000/42?stream=true` for incremental results. Each NDJSON line contains only the newly finished games. Its `count` is the size of that group. Concatenate game arrays in arrival order to reproduce the ordinary JSON response exactly. A run is complete once all requested games have arrived. With `legacy=true&stream=true` the complete batch arrives in one line. All summary arrays and individual box scores use the same game order.

## Source and fitting

1. [fixture.py](fixture.py) creates an explicitly fictional season with a fixed random stream independent of the requested forecast seed. The first seven players in each roster and three reserves from a shuffled cycle receive minutes. The generator swaps minutes in pairs across ten slots, preserving 240 minutes. Remaining players have zero minutes and zero events for that game. Anonymous position and depth templates generate practice data against a generic opponent. Regulation possession counts are sampled uniformly from nine possessions below to nine above a team-specific center between 95 and 103.
2. [TeamModel.fit](model.py) uses only the resulting 40 game logs per team. For each player, it divides totals for two-point attempts, three-point attempts, two-shot trips and turnovers by total minutes. It estimates 2P, 3P and FT conversion separately as total makes divided by total attempts. A shot type with no attempts has zero observed volume. There is no smoothing or recent-game multiplier.
3. The model estimates team offensive rebound rate per eligible miss, assisted fraction per made field goal, steals per opponent turnover and blocks per opponent missed field goal. Within-team shares use the corresponding per-minute rates. The assist weight also divides by the fraction of team makes scored by teammates, since the shooter is excluded from passing credit.

**Each matchup has its own synthetic season.** Thirty-seven games per team retain the same numeric lines across opponents. The other three are shared head-to-head games drawn once for the selected pair, with the same box scores on both logs. Reversing the pair preserves the logs. Switching opponents can change team records, player averages and illustrative opponent or home labels. Do not combine these samples into league standings. Every matchup uses the same dated team membership, regardless of the selected game date.

## Drawing one game

* Sample one regulation pace from the pooled team logs, counting each team-game equally. The opponents share that possession count. Sample each team's regulation rotation as an entire row from its own logs. This preserves both the 240-minute constraint and observed substitutions in minutes across the roster.
* Multiply each player's event rates by drawn minutes. Normalize over all players and play types. Draw the team's event counts jointly from a multinomial distribution. More involvement by one player leaves fewer opportunities for teammates at a fixed number of plays.
* Draw makes conditional on attempts with binomial distributions. Every foul trip consists of two shots. Only a missed second free throw or a missed field goal makes a rebound available. Randomly split those misses into offensive and defensive rebounds. Repeat the event process for each offensive rebound until all possessions have ended.
* Mark assisted baskets by scorer. Allocate each group of assists among other players, so a shooter cannot assist themself. Allocate steals from opposing turnovers and blocks from opposing missed shots. Allocate rebounds from the exact pools of available misses.
* On a tie, draw a separate five-minute period using the five players with the most sampled regulation minutes per team. Use the regulation pace scaled by 5/48 and rounded to whole possessions. Repeat until the tie breaks. Each overtime adds 25 player-minutes per team.

## Accounting checks

For each team the tests check total minutes, including overtime, and the following equalities.

```text
points       = 2 × field goals made + threes made + free throws made
possessions  = field goal attempts + free throw attempts / 2 + turnovers − offensive rebounds
rebound pool = missed field goals + missed second free throws
             = offensive rebounds + opposing defensive rebounds
```

Run `python -m unittest engine.test_model engine.test_league -v` to check a 10,000-game batch, eligibility bounds, game-to-summary alignment, input validation, fitted rates, the synthetic source, all 30 teams at home and away, and replay at every supported sample size.

## Interpretation and limitations

The simulated frequency is a Monte Carlo estimate under the fitted assumptions. More draws reduce sampling noise. They do not correct model bias, establish calibration or increase the size of the historical sample. Player distributions describe game-to-game variation at fixed fitted rates and omit uncertainty about those rates.

The generator and forecast share the same accounting code. Testing forecasts against this artificial season cannot demonstrate performance on real games. The model has no substitution clock, exact on-court overlap, individual foul or foul-out logic, team rebounds, technical free throws, three-shot fouls, and-ones, held balls, or unbalanced end-of-period possessions. Roster membership does not establish availability. A zero-minute line represents a simulated DNP. Shooting is independent conditional on attempts. No adjustment is estimated for home court, rest, recent form, injury, particular defenders or opponent effects on shot conversion.

For real forecasts, first obtain rights-cleared, timestamped box scores and rotation data. An adapter must provide regulation minutes and pace, final free-throw misses, and opponent totals or replace these estimators with ones suitable for the available source. Fit only on logs available before each tip, archive each forecast before the game, then compare against held-out observations and simple baselines. Report calibration and interval coverage alongside error metrics, including every miss.
