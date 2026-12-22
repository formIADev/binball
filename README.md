# Binball

Un jeu de foot de bureau : cinq collègues autour d'une poubelle se passent le ballon au pied, sans qu'il touche le sol, puis tentent de le mettre dedans.

TypeScript, [Babylon.js](https://www.babylonjs.com/) et Vite.

## Lancer le jeu

```bash
pnpm install
pnpm dev
```

| Commande | Effet |
|---|---|
| `pnpm dev` | Serveur de développement |
| `pnpm test` | Tests de la simulation |
| `pnpm typecheck` | Vérification des types |
| `pnpm build` | Build de production dans `dist/` |

## Jouer

Tu contrôles les cinq joueurs à tour de rôle : dès qu'une passe part, tu prends la main sur le receveur.

| Action | Clavier | Souris |
|---|---|---|
| Viser un coéquipier | ← → (ou Q D) | Pointer le coéquipier |
| Passe | Espace | Clic gauche |
| Tir dans la poubelle | Entrée | Clic droit |

- À chaque réception, appuie quand l'anneau qui se resserre rejoint l'anneau fixe. Vert : parfait, jaune : bon, orange : limite. Moins c'est précis, plus le ballon est dispersé.
- Seul le premier appui compte. En avance, la frappe part quand même au contact ; trop en retard, le ballon touche le sol.
- Une passe compte quand le receveur frappe à son tour : +10 dans la cagnotte (+20 si elle était parfaite) et +1 au multiplicateur.
- Un panier rapporte cagnotte × multiplicateur. Si le ballon touche le sol, la série est perdue, mais pas le score.

## Organisation du code

- `src/sim/` : règles et physique, en TypeScript pur, sans Babylon ni DOM. `step(state, commands)` avance d'un tick (120 par seconde). L'état est sérialisable et une partie est rejouable à partir de sa graine : c'est la base prévue pour le jeu en ligne.
- `src/sim/config.ts` : tous les réglages de gameplay.
- `src/render/` : scène Babylon, construite dans le code.
- `src/input/` : clavier et souris, traduits en commandes.
- `src/ui/` : affichage du score.
