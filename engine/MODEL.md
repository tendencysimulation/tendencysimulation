# How TENDENCY simulates a game

Version 2026-12-23.2. Each forecast applies to one home team, visiting team, date, statistical cutoff and availability report. Reproducing a simulation requires those inputs, the seed, run size, roster order, engine and library versions.

## 1. Restrict the evidence

[season.py](season.py) loads individual box scores and reconstructs both sides of each completed regular-season game. Pregame results for December 23 use only the 437 games through December 22. Later matchups add all 15 December 23 finals before re-estimating the parameters. Historical tests rebuild the participating player pool and all statistical inputs from dates earlier than each prediction. Corrected source files can differ from what was available immediately before a game.

The [team model](../docs/teamfit.md) estimates pace, offense, opponent defense and a common venue effect. It fits shrinkage and a previous-meeting adjustment chronologically. The team-only head-to-head signal adjusts expected scoring per possession, with a zero adjustment at the first meeting. A team meeting creates no personal player sample when a player did not appear.

## 2. Estimate player rates

[fit.py](fit.py) fits each player's two- and three-point attempts, two-shot free throw trips, turnovers, offensive and defensive rebounds, assists, steals and blocks per minute from season totals. It estimates shooting success separately for twos, threes and free throws. Sparse estimates shrink toward league rates. The prior strength for each stat comes from excess cross-player variance beyond binomial shot noise or Poisson counting noise, estimated by moments. A player without observations gets the pooled rates. The model does not impute any games into their actual log.

## 3. Rebuild the rotation

Interactive runs exclude every player named in the matching pregame [NBA report](../docs/injuries.md), even those marked Available. Custom adds exclusions. Full health ignores the report. Historical evaluation runs preserve their original Out-only assumption. A missing team report includes the entire roster. This full-participation assumption also covers players on two-way contracts and can put more players on the court over the course of a game than an actual coach would use.

The engine samples joint team rotations with exponentially declining weight. It evaluates integer half-lives from one game through the longest team history, plus equal weights, minimizing squared error on the next observed positive-minute appearance. The December 22 cutoff selected three team games. We scale overtime minutes back to 48 minutes. An old absence is replaced by that player's weighted minutes in appearances. Trades use the current team's role when available and the previous role before debut. A player with no recorded minutes uses the median positive minutes of season debuts after a team's opener.

Each template is fitted to 240 integer minutes with a one-minute floor for each included player and a 48-minute cap. An overcrowded rotation minimizes the squared deviation from candidate minutes weighted by cumulative observed minutes. Established roles are therefore harder to displace. When there is room, minutes expand proportionally. Largest-remainder rounding preserves the total. These are modeling choices and can still underestimate star workloads.

## 4. Simulate possessions and overtime

The engine estimates team possessions as FGA + 0.44 × FTA + attributed turnovers − offensive rebounds, averaging the teams and normalizing to 48 minutes. It draws a shared pace from the two teams’ observed variation, recentered at the matchup estimate. Fractional pace is randomly rounded to preserve the expectation.

A common two- and three-point log-odds offset aligns full-roster scoring with the team forecast, including expected second chances. The injury-adjusted lineup retains the same offset. Scoring changes when different players take shots. No player-specific defensive matchup or separate injured-defender effect is estimated.

[model.py](model.py) draws each team's play counts by player and event using a multinomial with rates scaled by minutes. Shooting is binomial. Each trip has two free throws and only the last miss is reboundable. An offensive rebound generates another opportunity. Defensive and team rebounds complete the missed-shot accounting. Each assist belongs to a teammate on a made field goal. Blocks are bounded by misses and steals by opposing turnovers. Team points are always the sum of player points. There is no substitution clock, foul-out process, one-shot bonus, play-by-play lineup or in-game injury model.

Ties add five minutes for the five most-used players on each team and an extra period at proportional pace until there is a winner. Team minutes equal 240 + 25 × overtime periods.

## 5. Read the evaluation

[backtest.py](backtest.py) scores 95 earlier games. [recap.py](recap.py) runs all 15 December 23 fixtures in schedule order with seed 42, then attaches actuals. Both are retrospective. [Backtest details](../docs/backtest.md) and [December 23 measurements](../docs/finals.md) include errors and baseline comparisons.

Counts of 100, 1,000 and 10,000 use chunks of 10, 50 and 250 complete games respectively. Streaming and full responses use identical draws at the same count and seed. The frontend computes the mean, population standard deviation, interpolated percentiles and threshold frequencies. The team curve smooths the score histogram for display only. More draws reduce Monte Carlo noise. They cannot remove systematic model error or demonstrate a wagering advantage.
