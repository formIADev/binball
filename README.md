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
| Passe normale | Espace | Clic gauche |
| Passe en cloche | ↑ (ou Z) maintenu + Espace | Z maintenu + clic gauche |
| Passe directe | ↓ (ou S) maintenu + Espace | S maintenu + clic gauche |
| Tir dans la poubelle | Entrée | Clic droit |

- À chaque réception, appuie quand l'anneau qui se resserre rejoint l'anneau fixe. Vert : parfait, jaune : bon, orange : limite. Moins c'est précis, plus le ballon est dispersé.
- Seul le premier appui compte. En avance, la frappe part quand même au contact ; trop en retard, le ballon touche le sol.
- Aucune passe n'arrive pile sur le pied, même parfaite. Le receveur se déplace seul, mais il n'a pas toujours le temps de bien se placer :
  - ballon court ou écarté : il tend la jambe et frappe plus bas, donc un peu plus tard ;
  - ballon dans le corps : il recule et le joue de la cuisse.

  Dans ces deux cas, sa frappe est moins précise. Une passe en cloche lui laisse le temps de se replacer.
- Une passe parfaite reste pratiquement toujours jouable. Mal frappée, elle peut tomber hors de portée.
- Une passe compte quand le receveur frappe à son tour : elle remplit la cagnotte et ajoute 1 au multiplicateur.

  | Passe | Vol | Gain | Si parfaite | Caractère |
  |---|---|---|---|---|
  | En cloche | 1,4 s | +5 | +10 | Du temps pour se placer, jouable même limite |
  | Normale | 1,1 s | +10 | +20 | Équilibrée |
  | Directe | 0,7 s | +15 | +30 | Précise si elle est réussie, souvent perdue si elle est limite |

- Un panier rapporte cagnotte × multiplicateur. Si le ballon touche le sol, la série est perdue, mais pas le score.

## Organisation du code

- `src/sim/` : règles et physique, en TypeScript pur, sans Babylon ni DOM. `step(state, commands)` avance d'un tick (120 par seconde). L'état est sérialisable et une partie est rejouable à partir de sa graine : c'est la base prévue pour le jeu en ligne.
- `src/sim/config.ts` : tous les réglages de gameplay.
- `src/sim/receive.ts` : déplacement du receveur et choix du geste (pied, jambe tendue, cuisse).
- `src/render/` : scène Babylon.
  - Personnages (`characters.ts`) : modèles 3D animés. Leurs animations sont lues image par image (`pose.ts`) d'après l'état du jeu, et la frappe suit le tick de contact (`kick.ts`). Les jambes sont ensuite pliées par le calcul pour que le pied ou la cuisse rencontre le ballon là où il est, pied d'appui planté.
  - Décor : construit dans le code, sans fichier à charger. `room.ts` place les murs, le sol et les meubles de `furniture.ts`, `city.ts` la vue par la fenêtre. Les images (parquet, tapis, écrans, affiches) sont dessinées dans `textures.ts`. `shapes.ts` fusionne les pièces : un seul objet à dessiner par matériau.
  - Lumière et image : les lampes de jeu sont dans `scene.ts`, celles du bureau dans `furniture.ts`. `effects.ts` ajoute les reflets, l'ombre des creux et les halos. Si le jeu saccade, `quality.ts` baisse la définition.
  - La caméra (`camera.ts`) et le ralenti sur les tirs (`slowMotion.ts`) se figent si le système demande de réduire les animations.
- `src/assets/characters/` : modèles et animations de [Quaternius](https://quaternius.com), CC0. Détails dans `CREDITS.md`.
- `src/input/` : clavier et souris, traduits en commandes.
- `src/ui/` : affichage du score.
