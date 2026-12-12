"""Tracking de performance d'un item pédagogique (performance_tracking_synthetique.md).

M : maîtrise après la dernière évaluation, S : stabilité (demi-vie, en jours), R(t) : maîtrise effective à l'instant t.
Les instants sont des secondes ; un jour vaut 24 heures. Aucun arrondi intermédiaire."""

ALPHA = 0.15
BETA = 0.15  # = ALPHA : la formule de M utilise ALPHA pour les réussites comme pour les échecs
GAMMA = 0.26
DELTA = 0.80
S_MIN = 3.5
S_MAX = 365.0
S_INITIAL = 3.5
M_INITIAL = 0.0
RHO = 0.5
DAY = 86400.0

# Bacs (seuils sur R, en fraction)
SEUIL_SATISFAISANT = 0.65
SEUIL_MAITRISE = 0.85


def update(m, s, last_at, success, at):
    """Nouvelles valeurs (M, S) après une évaluation à l'instant `at` ; last_at = None pour la première."""
    b = 1.0 if success else 0.0
    m2 = m + ALPHA * (b - m)
    dt = 0.0 if last_at is None else max(0.0, (at - last_at) / DAY)
    if success:
        s2 = min(S_MAX, s + GAMMA * min(dt, s))
    else:
        s2 = max(S_MIN, DELTA * s)
    return m2, s2


def recall(m, s, last_at, t):
    """R(t) ; 0 sans évaluation."""
    if last_at is None:
        return 0.0
    elapsed = max(0.0, (t - last_at) / DAY)
    return m * RHO ** (elapsed / s)


def bin_of(r):
    if r < SEUIL_SATISFAISANT:
        return "insuffisant"
    if r < SEUIL_MAITRISE:
        return "satisfaisant"
    return "maitrise"
