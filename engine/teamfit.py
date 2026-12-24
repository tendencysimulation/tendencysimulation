"""Pregame score and tempo estimates from dated regular-season team box scores."""
from collections import defaultdict
from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass
from datetime import date
from itertools import groupby

import numpy as np


# Candidate counts of prior games' worth of shrinkage, not fitted coefficients.
# Search from nearly unpooled to effectively league-wide averages.
_PENALTIES = np.logspace(-1, 3, 17)


class _Regression:
    """Incremental ridge normal equations for a small, fixed set of team effects."""

    def __init__(self, size, unpenalized):
        self.gram = np.zeros((size, size))
        self.rhs = np.zeros(size)
        self.penalty = np.eye(size)
        self.penalty[:unpenalized] = 0

    def add(self, x, y):
        self.gram += x.T @ x
        self.rhs += x.T @ y

    def fit(self, penalties):
        return np.asarray([np.linalg.solve(self.gram + p * self.penalty, self.rhs)
                           for p in penalties])


@dataclass
class _Game:
    day: str
    home: str
    away: str
    points: np.ndarray
    pace: float
    overtime: int
    estimated: bool

    @classmethod
    def read(cls, row):
        day = date.fromisoformat(row["date"]).isoformat()
        home, away = row["home"], row["away"]
        pace, overtime = float(row["pace"]), int(row["ot"])
        finals = np.asarray([row["homePts"], row["awayPts"]], dtype=float)
        # A score at the end of Q4 is preferable to scaling overtime finals.
        estimated = overtime > 0 and "homeRegPts" not in row
        if "homeRegPts" in row or "awayRegPts" in row:
            points = np.asarray([row["homeRegPts"], row["awayRegPts"]], dtype=float)
            if ((overtime and points[0] != points[1]) or np.any(points > finals)
                    or (not overtime and np.any(points != finals))):
                raise ValueError("Regulation scores do not agree with overtime count or finals")
        else:
            points = finals * (48 / (48 + 5 * overtime))
        if (not home or not away or home == away or not np.isfinite(pace) or pace <= 0
                or overtime < 0 or not np.isfinite(points).all() or np.any(points < 0)):
            raise ValueError("Invalid team box score")
        return cls(day, home, away, points, pace, overtime, estimated)


class _History:
    def __init__(self, teams):
        self.codes = {team: i for i, team in enumerate(sorted(teams))}
        n = len(teams)
        # Unpenalized terms: intercept and (for scoring) signed home effect.
        self.tempo = _Regression(1 + n, 1)
        self.scoring = _Regression(2 + 2 * n, 2)
        self.points = defaultdict(list)
        self.pairs = defaultdict(list)

    def design(self, home, away):
        if home == away or home not in self.codes or away not in self.codes:
            raise ValueError("Choose two distinct teams with season data")
        n = len(self.codes)
        h, a = self.codes[home], self.codes[away]
        # One pace observation per game, one efficiency observation per side.
        tempo = np.zeros((1, 1 + n))
        tempo[0, [0, 1 + h, 1 + a]] = 1
        rates = np.zeros((2, 2 + 2 * n))
        rates[0, [0, 2 + h, 2 + n + a]] = 1
        rates[1, [0, 2 + a, 2 + n + h]] = 1
        rates[:, 1] = [1, -1]
        return tempo, rates

    def add(self, game):
        h, a = game.home, game.away
        tempo, rates = self.design(h, a)
        efficiency = game.points / game.pace
        self.tempo.add(tempo, np.asarray([game.pace]))
        self.scoring.add(rates, efficiency)
        self.points[h].append(game.points[0])
        self.points[a].append(game.points[1])
        # Align observations to the next game's team order, also on venue flips.
        self.pairs[h, a].append((efficiency, 1))
        self.pairs[a, h].append((efficiency[::-1], -1))

    def predict(self, home, away, tempo_fit, scoring_fit):
        """One row per candidate penalty. Pair residuals compare like venues."""
        tempo, rates = self.design(home, away)
        pace = tempo_fit @ tempo[0]
        efficiency = scoring_fit @ rates.T
        prior = self.pairs.get((home, away), ())
        delta = np.zeros_like(efficiency)
        if prior:
            for observed, venue in prior:
                rates[:, 1] = [venue, -venue]
                delta += observed - scoring_fit @ rates.T
            delta /= len(prior)
        return pace, efficiency, delta, len(prior)

    def naive(self, team):
        if team in self.points:
            return np.mean(self.points[team])
        return np.mean([p for scores in self.points.values() for p in scores])


@dataclass
class TeamContext:
    _history: _History
    _tempo: np.ndarray
    _rates: np.ndarray
    _slope: float
    validation: dict

    def forecast(self, home, away):
        pace, rate, delta, meetings = self._history.predict(home, away, self._tempo, self._rates)
        baseline = rate[0] * pace[0]
        scores = baseline + self._slope * delta[0] * pace[0]
        return dict(scores=scores.tolist(), pace=float(pace[0]), meetings=meetings,
                    baselineScores=baseline.tolist())


def _calibrate(history, dates):
    """Learn regularization and the pair adjustment using only development dates."""
    tempo_sse, rate_sse, xy, xx = np.zeros((4, len(_PENALTIES)))
    rematches = 0
    for i, games in enumerate(dates):
        if i:
            t = history.tempo.fit(_PENALTIES)
            r = history.scoring.fit(_PENALTIES)
            for game in games:
                pace, rate, delta, meetings = history.predict(game.home, game.away, t, r)
                error = game.points / game.pace - rate
                tempo_sse += (game.pace - pace) ** 2
                rate_sse += (error ** 2).sum(axis=1)
                if meetings:
                    rematches += 1
                    xy += (delta * error).sum(axis=1)
                    xx += (delta ** 2).sum(axis=1)
        # No game can influence another prediction for the same calendar date.
        for game in games:
            history.add(game)
    idx = int(rate_sse.argmin())
    # Pooled least-squares coefficient on prior matchup residuals, without an
    # intercept. It can be negative. No evidence means no pair adjustment.
    slope = float(xy[idx] / xx[idx]) if xx[idx] > np.finfo(float).eps else 0.0
    return float(_PENALTIES[tempo_sse.argmin()]), float(_PENALTIES[idx]), slope, rematches


def _mean(values):
    return float(np.mean(values)) if values else None


def fit_context(fixtures, *, evaluate: Callable[[TeamContext, str], None] | None = None):
    """Fit the season and test the final fifth of distinct game dates.

    If supplied, evaluate(fitted, day) receives an independent pregame context
    and an ISO date string once per holdout date. Its inputs, including any
    player logs, must be restricted separately to dates strictly before day.
    """
    games = sorted(map(_Game.read, fixtures), key=lambda game: game.day)
    if not games:
        raise ValueError("Team fitting requires completed games")
    dates = [list(rows) for _, rows in groupby(games, key=lambda game: game.day)]
    history = _History({team for game in games for team in (game.home, game.away)})
    split = max(1, len(dates) * 4 // 5)
    tempo, rate, slope, training_rematches = _calibrate(history, dates[:split])

    def model():
        return TeamContext(history, history.tempo.fit([tempo]), history.scoring.fit([rate]), slope, {})

    errors, margins, baseline, base_margins, naive, paired, paired_base = ([] for _ in range(7))
    holdout = dates[split:]
    for group in holdout:
        fitted = model()
        if evaluate is not None:
            evaluate(deepcopy(fitted), group[0].day)
        for game in group:
            prediction = fitted.forecast(game.home, game.away)
            error = game.points - prediction["scores"]
            base = game.points - prediction["baselineScores"]
            means = [history.naive(team) for team in (game.home, game.away)]
            errors.append(np.abs(error).mean())
            baseline.append(np.abs(base).mean())
            naive.append(np.abs(game.points - means).mean())
            margins.append(abs(error[0] - error[1]))
            base_margins.append(abs(base[0] - base[1]))
            if prediction["meetings"]:
                paired.append(errors[-1])
                paired_base.append(baseline[-1])
        for game in group:
            history.add(game)

    result = model()
    result.validation = dict(
        n=len(errors), start=holdout[0][0].day if holdout else None,
        end=games[-1].day if holdout else None, mae=_mean(errors),
        baselineMae=_mean(baseline), naiveMae=_mean(naive), marginMae=_mean(margins),
        baselineMarginMae=_mean(base_margins), rematches=len(paired),
        rematchMae=_mean(paired), rematchBaselineMae=_mean(paired_base),
        trainingRematches=training_rematches, matchupSlope=slope,
        pacePenalty=tempo, scorePenalty=rate,
        overtimeGames=sum(game.overtime > 0 for group in holdout for game in group),
        estimatedRegulationGames=sum(game.estimated for group in holdout for game in group),
    )
    return result
