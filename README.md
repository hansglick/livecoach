# Prof d'hébreu (prototype)

Un professeur d'hébreu simulé : il suit pour chaque élève la maîtrise de 201 items pédagogiques (concepts, moules de
conjugaison, déclinaisons, familles d'interrogatifs), ouvre les leçons du cours une à une et propose des exercices
focus et création. Version desktop.

## Lancer en local

```bash
pip install -r requirements.txt
uvicorn app.main:app --port 8000      # http://localhost:8000
```

La base SQLite est `prof.sqlite3` (variable `DB_PATH` pour la déplacer). En local, l'horloge simulée (+1 j, +7 j,
+30 j) est visible dans la barre du haut ; sur Render, elle dépend de `DEV_TOOLS`.

## Déployer sur Render

`render.yaml` décrit le service web et son disque (la base y est stockée).

## Les règles du prof

- **Maîtrise** : M, S et R(t) selon `app/tracking.py` (α = 0,15 ; γ = 0,26 ; δ = 0,80 ; S entre 3,5 et 365 jours).
- **Bacs** : insuffisant (R < 65 %), satisfaisant (65–85 %), maîtrise (≥ 85 %).
- **Leçons** : au début de chaque séance, le prof ajoute les leçons suivantes, une par une et dans l'ordre, tant que le
  nombre d'items sous 85 % reste ≤ MAXIP (6). Démarrage : la leçon 0.01.
- **Tirage** : un item du pool de la séance (insuffisant : poids 2, satisfaisant : poids 1, avec remise) ; insuffisant
  → focus ; satisfaisant → création 2 fois sur 3 s'il en a, sinon focus. Phrases des leçons ouvertes, sans répétition
  dans la séance.
- **Évaluation** : réussite d'une création → tous les items couverts sont crédités ; échec → seul l'item ciblé.
- **Fin de séance** (30 min ou arrêt) : 10 questions de vocabulaire (5 pondérées par la récence de la leçon, 5 au
  hasard), récapitulatif, devoirs (fiches des items sous 65 % et des items des prochaines leçons), commentaire.

## Données

`data/course.json` et `web/fiches.html` sont produits par
`python scripts/export_course.py <hebrew-app/backend/data> <fiches_app.html>`.
