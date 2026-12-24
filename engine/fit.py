"""Estimate event rates from season appearances, then condition on the opponents."""
from dataclasses import replace

import numpy as np

from .model import FIELDS, TeamModel
from .season import Season


def sum_lines(lines):
    return {k: sum(l[k] for l in lines) for k in FIELDS}


def smooth(count, exposure, binomial=False):
    """Pool sparse players toward the pooled rate via cross-player moments.

    Estimate excess variance beyond the expected binomial or Poisson sampling
    variance. If there is no identifiable variation, use the shared rate.
    """
    mu = count.sum() / exposure.sum()
    noise = mu * (1 - mu) if binomial else mu
    denom = np.sum(exposure * (exposure - int(binomial)))
    variance = (np.sum((count - exposure * mu) ** 2) - noise * exposure.sum()) / denom
    if variance <= 0:
        return np.full_like(exposure, mu, dtype=float)
    strength = noise / variance - int(binomial)
    if strength <= 0:
        raise ValueError("Invalid fitted prior")
    return (count + strength * mu) / (exposure + strength)


def fit_players(data: Season):
    """Estimate one set of league priors. Use every appearance across trades."""
    ids = list(data.players)
    rows = [sum_lines([g["line"] for g in data.players[i]]) for i in ids]
    # A zero-exposure observation receives exactly the fitted league rates.
    # Its zero counts cannot change the prior's sufficient statistics.
    ids.append(None)
    rows.append(sum_lines([]))
    a = {k: np.asarray([r[k] for r in rows], dtype=float) for k in FIELDS}
    two = a["fga"] - a["tpa"]
    events = [two, a["tpa"], a["fta"] / 2, a["tov"]]
    made = [a["fgm"] - a["tpm"], a["tpm"], a["ftm"]]
    shooting = [smooth(s, n, True) for s, n in zip(made, (two, a["tpa"], a["fta"]))]
    touches = [a["oreb"], a["reb"] - a["oreb"], a["ast"], a["stl"], a["blk"]]
    rates = np.vstack([*[smooth(x, a["min"]) for x in events], *shooting,
                       *[smooth(x, a["min"]) for x in touches]])
    return dict(zip(ids, rates.T))


def learn_decay(data: Season) -> float:
    """Select the half-life minimizing next appearance minutes SSE, omitting DNPs."""
    max_games = max(map(len, data.teams.values()))
    decay = np.r_[np.exp2(-1 / np.arange(1, max_games + 1)), 1.]
    errors = np.zeros(len(decay))
    for team, games in data.teams.items():
        rosters = [data.lines[g["gameId"], team] for g in games]
        ids = sorted(set().union(*rosters))
        minutes = np.array([[box[p]["min"] if p in box else 0 for p in ids] for box in rosters])
        minutes = minutes * (240 / minutes.sum(1))[:, None]
        estimates = np.zeros((len(decay), len(ids)))
        weights = np.zeros_like(estimates)
        for row in minutes:
            active = (row > 0) & (weights[0] > 0)
            errors += np.square(estimates[:, active] / weights[:, active] - row[active]).sum(axis=1)
            estimates = decay[:, None] * estimates + row
            weights = decay[:, None] * weights + (row > 0)
    return float(decay[errors.argmin()])


def regulation(minutes, exposure=None):
    """Fit one available lineup to 240 whole minutes in the range 1..48.

    If crowded, minimize squared changes weighted by observed playing time.
    With spare minutes, expand roles proportionally subject to the cap.
    """
    raw = np.asarray(minutes, dtype=float)
    active = raw > 0
    if active.sum() < 5:
        raise ValueError("Insufficient observed rotation")
    values = raw[active]
    if exposure is not None and values.sum() > 240:
        confidence = np.asarray(exposure)[active]
        # Lagrange multiplier for a weighted least-squares projection onto
        # the bounded simplex. More evidence protects an established role.
        def adjust(x):
            return np.clip(values - x / confidence, 1, 48)
        low, high = 0., np.max(values * confidence)
    else:
        def adjust(x):
            return np.clip(values / x, 1, 48)
        low, high = 0., max(1., values.max())
    for _ in range(45):
        mid = (low + high) / 2
        if adjust(mid).sum() > 240:
            low = mid
        else:
            high = mid
    fitted = adjust(high)
    rounded = np.floor(fitted).astype(int)
    order = np.argsort(-(fitted - rounded), kind="stable")
    rounded[order[:240 - rounded.sum()]] += 1
    result = np.zeros(len(raw), dtype=int)
    result[active] = rounded
    return result


def rotations(data, team, ids, weights, out):
    """Keep the joint variability of played minutes, never resample old absences."""
    games = data.teams[team]
    observed = np.zeros((len(games), len(ids)))
    for i, game in enumerate(games):
        box = data.lines[game["gameId"], team]
        for j, pid in enumerate(ids):
            if pid in box:
                observed[i, j] = box[pid]["min"] * 48 / (48 + 5 * game["ot"])
    exposure = np.zeros(len(ids))
    # An unobserved player gets a reserve role estimated from season debuts
    # after opening night. Keep this separate from their (empty) actual log.
    debut = [logs[0]["line"]["min"] for logs in data.players.values()
             if logs[0]["date"] > data.teams[logs[0]["team"]][0]["date"]
             and logs[0]["line"]["min"] > 0]
    for j, pid in enumerate(ids):
        logs = data.players.get(pid, [])
        exposure[j] = sum(g["line"]["min"] for g in logs)
        if pid in out:
            observed[:, j] = 0
            continue
        if not exposure[j]:
            observed[:, j] = exposure[j] = np.median(debut)
            continue
        column = observed[:, j]
        played = column > 0
        # For a new acquisition without minutes here, use their previous role.
        if played.any():
            role = np.average(column[played], weights=weights[played])
        else:
            role = np.mean([g["line"]["min"] * 48 / (48 + 5 * g["ot"])
                            for g in logs if g["line"]["min"] > 0])
        column[~played] = role
    return np.array([regulation(row, exposure) for row in observed])


def fit_team(data, team, ids, rates, decay, out=frozenset()):
    games = data.teams[team]
    own, opp = [sum_lines([line for g in games
                           for line in data.lines[g["gameId"], g[side]].values()])
                for side in ("team", "opponent")]
    weights = decay ** np.arange(len(games)-1, -1, -1)
    weights /= weights.sum()
    slots = rotations(data, team, ids, weights, out)
    all_rates = np.array([rates.get(pid, rates[None]) for pid in ids]).T
    events, shooting, involvement = np.split(all_rates, [4, 7])
    # Compensate for excluding each passer from their own assisted baskets.
    attempts = events[:2] * (weights @ slots)
    fgm = (attempts * shooting[:2]).sum(0)
    involvement[2] /= 1 - fgm / fgm.sum()
    live_misses = own["fga"] - own["fgm"] + (own["fta"] - own["ftm"]) / 2
    return TeamModel(
        rotations=slots, rotation_weights=weights, events=events, shooting=shooting,
        involvement=involvement, oreb=own["oreb"] / live_misses,
        assisted=own["ast"] / own["fgm"], stolen=own["stl"] / opp["tov"],
        blocked=own["blk"] / (opp["fga"] - opp["fgm"]),
        player_rebound=(opp["reb"] - opp["oreb"]) / (live_misses - own["oreb"]),
    )


def efficiency(model):
    """Expected points per possession in the lineup, including repeat attempts."""
    attempts = model.events[:, None, :] * model.rotations
    frequency = attempts[:3] / attempts.sum(axis=(0, 2))[None, :, None]
    made2, made3, free = (frequency * model.shooting[:, None, :]).sum(2)
    missed = frequency.sum(axis=(0, 2)) - made2 - made3 - free
    points = (2 * made2 + 3 * made3 + 2 * free) / (1 - model.oreb * missed)
    return float(model.rotation_weights @ points)


def condition(model, points_per_possession):
    """Solve for a common 2P/3P log-odds shift matching the team forecast.

    Include the expected points from all second chances. No change to a
    player's FT rate, relative shot mix or rank in shooting efficiency.
    """
    raw = model.shooting[:2]
    ft = model.shooting[2]
    low, high = -20., 20.
    for _ in range(40):
        offset = (low + high) / 2
        fg = raw / (raw + (1 - raw) * np.exp(-offset))
        fitted = replace(model, shooting=np.vstack([fg, ft]))
        expected = efficiency(fitted)
        if expected < points_per_possession:
            low = offset
        else:
            high = offset
    if abs(expected - points_per_possession) > 1e-6:
        raise ValueError("Infeasible team scoring target")
    return fitted


def prepare_match(teams, games, forecast, available=None):
    models = [condition(m, pts / forecast["pace"]) for m, pts in zip(teams, forecast["scores"])]
    if available is not None:
        # Carry the opponent adjustment into the new rotation without
        # forcing replacement shooters to reproduce an absent star's scoring.
        models = [replace(active, shooting=neutral.shooting)
                  for active, neutral in zip(available, models)]
    paces = np.array([g["regulationPossessions"] for team in games for g in team])
    # Keep observed variation, recenter at the fitted pace. Randomized rounding
    # happens when drawing individual games to preserve the fractional mean.
    return models, paces - paces.mean() + forecast["pace"]
