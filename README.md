# Binball

Un jeu de foot de bureau : des collègues autour d'une poubelle se passent le ballon au pied, sans le laisser tomber, puis tentent de le mettre dedans.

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

**Essai réaliste** : ajoute `?realiste` à l'adresse du jeu (`http://localhost:5173/?realiste`). Une joueuse, le parquet, les murs et la lumière passent en rendu réaliste ; sans ce paramètre, rien ne change. Tout part de `src/render/realism.ts`.

## Jouer

Le menu d'intro propose **Nouvelle partie**, avec quatre réglages :

| Réglage | Choix | Par défaut |
|---|---|---|
| Nombre de joueurs, au total | 3 à 6 | 5 |
| Lieu | L'accueil, le bureau | L'accueil |
| Vitesse du jeu | Lente (× 0,75), normale, rapide (× 1,2) | Normale |
| Niveau | Facile, normal, expert | Normal |

Le niveau change les chances de réussite, par rapport au niveau normal :

| | Facile | Expert |
|---|---|---|
| Tolérance de l'anneau | × 1,4 | × 0,7 |
| Dispersion des passes et des tirs | × 0,75 | × 1,2 |
| Passes complètement ratées | × 0,5 | × 2 |
| Temps de réaction pour reprendre un ballon | × 0,4 | × 1,7 |

Un tir parfait entre à tous les niveaux.

En cours de partie, Échap ouvre le menu et met le jeu en pause.

Tu contrôles tous les joueurs à tour de rôle : dès qu'une passe part, tu prends la main sur le receveur.

| Action | Clavier | Souris |
|---|---|---|
| Viser un coéquipier | ← → (ou Q D) | Pointer le coéquipier |
| Engager | ↓ puis ↑ (ou S puis Z) | Clic droit |
| Passe normale | Espace | Clic gauche |
| Passe en cloche | ↑ (ou Z) maintenu + Espace | Z maintenu + clic gauche |
| Passe directe | ↓ (ou S) maintenu + Espace | S maintenu + clic gauche |
| Tir dans la poubelle | Entrée | Clic droit |
| Super-tir sur le joueur visé | F | F, en pointant le joueur |

- L'engagement se joue en trois temps, ballon au sol :
  1. ↓ : la semelle ramène le ballon vers le joueur, qui peut attendre là aussi longtemps que tu veux ;
  2. ↑ : le bout du pied le lève ;
  3. une passe, dosée et déclenchée sur l'anneau comme à chaque réception.

  À la souris, appuyer sur le clic droit ramène le ballon, le relâcher le lève. Si le ballon retombe sans être frappé, l'engagement recommence et rien n'est perdu.
- On engage toujours par une passe, qui rapporte son gain simple, même parfaite. ↑ et ↓ choisissent de nouveau le type de passe dès que le ballon est lancé : pour engager en cloche, relâche ↑ puis maintiens-la.
- Une passe part au relâchement, un tir à l'appui.
- À chaque réception, relâche la passe (ou appuie pour tirer) quand l'anneau qui se resserre rejoint l'anneau fixe. Vert : parfait, jaune : bon, orange : limite. Moins c'est précis, plus le ballon est dispersé.
- Seule la première frappe demandée compte. En avance, la frappe part quand même au contact ; trop en retard, le ballon touche le sol.
- La barre dose la passe : elle monte tant que tu restes appuyé, et la trajectoire en pointillés montre où le ballon tombera.
  - Sous le trait : passe trop courte. Le receveur sprinte pour la sauver, et n'y arrive pas toujours.
  - Au trait : le ballon arrive sur lui.
  - Au-dessus : passe de plus en plus tendue, rapide et imprécise.
- La charge repart de zéro à chaque frappe, et quand le ballon d'engagement est levé.
- Tirer pendant la charge annule la passe, super-tir compris.
- Aucune passe n'arrive pile sur le pied, même parfaite. Le receveur se déplace seul, mais il n'a pas toujours le temps de bien se placer :
  - ballon court ou écarté : il tend la jambe et frappe plus bas, donc un peu plus tard ;
  - ballon dans le corps : il recule et le joue de la cuisse.

  Dans ces deux cas, sa frappe est moins précise. Une passe en cloche lui laisse le temps de se replacer.
- De temps en temps, un receveur bien placé tente un geste spécial : une tête sautée, un coup de genou ou une talonnade dos à la poubelle. Tu joues comme d'habitude, sur l'anneau, qui apparaît alors à la hauteur du geste.
  - Ni les points, ni la précision, ni le risque de perdre le ballon ne changent.
  - Sans frappe au contact, le ballon s'amortit sur le joueur et retombe devant lui : il est encore jouable, en « limite ».
  - La tête demande un ballon assez haut : une cloche, ou une passe normale bien dosée.
- Bien dosée, une passe parfaite reste pratiquement toujours jouable. Trop courte, trop forte ou mal frappée, elle peut tomber hors de portée.
- Une passe compte quand le receveur frappe à son tour : elle remplit la cagnotte et ajoute 1 au multiplicateur.

  | Passe | Vol au trait | À fond | Gain | Si parfaite | Caractère |
  |---|---|---|---|---|---|
  | En cloche | 1,4 s | 0,9 s | +5 | +10 | Du temps pour se placer, jouable même limite |
  | Normale | 1,1 s | 0,8 s | +10 | +20 | Équilibrée |
  | Directe | 0,7 s | 0,6 s | +15 | +30 | Précise si elle est réussie, souvent perdue si elle est limite |

- Le super-tir se demande sur l'anneau, comme un tir, et autant de fois que tu veux. Le joueur se lève le ballon, prend son élan et l'envoie en feu sur le coéquipier visé.
  - La cible le prend dans le ventre et tombe assise, ou l'esquive de justesse, environ une fois sur trois. Le jeu choisit seul.
  - Dans les deux cas, le ballon finit au sol et la série est perdue. C'est ensuite la cible qui engage.
- Une passe qui n'est pas parfaite est de temps en temps complètement ratée (3 % des bonnes et 8 % des limites, au niveau normal) : le ballon part derrière le joueur ou lui reste dans les pieds.
- Tir manqué ou passe complètement ratée, le joueur le plus proche court reprendre le ballon, même quand il n'a aucune chance d'y arriver. Il l'atteint le plus souvent s'il peut attendre le rebond au sol. Sans rebond permis, c'est rare à l'accueil, plus fréquent au bureau, où les joueurs sont plus proches de la poubelle. Tu prends la main sur lui, et tu frappes sur l'anneau comme d'habitude. La série continue : la cagnotte et le multiplicateur restent les mêmes.
- À chaque série, le ballon a droit à un seul rebond au sol ou sur un meuble : le joueur le plus proche essaie alors de le reprendre. Le post-it de la cagnotte indique si ce rebond est encore permis. Il revient à la série suivante, après un panier comme après un ballon perdu. Un ballon d'engagement qui retombe ne le consomme pas.
- Un panier rapporte cagnotte × multiplicateur. Au rebond suivant, la série est perdue, mais pas le score.

## Organisation du code

- `src/sim/` : règles et physique, en TypeScript pur, sans Babylon ni DOM. `step(state, commands)` avance d'un tick (120 par seconde). L'état est sérialisable et une partie est rejouable à partir de sa graine : c'est la base prévue pour le jeu en ligne.
- `src/sim/config.ts` : tous les réglages de gameplay.
- `src/sim/field.ts` : le terrain de chaque lieu, c'est-à-dire les places des joueurs autour de la poubelle et les meubles sur lesquels rebondit un ballon manqué ou perdu.
- `src/sim/receive.ts` : déplacement du receveur et choix du geste (pied, jambe tendue, cuisse). Les gestes spéciaux sont tirés au sort dans `step.ts`, et réglés par `SPECIALS` dans `config.ts`.
- `src/sim/math.ts` : petits calculs partagés avec l'affichage (distance au sol, bornes, adoucissement).
- `src/sim/chase.ts` : le ballon libre, après un tir manqué, une passe complètement ratée ou un rebond. Son trajet est prévu avec la physique de la partie, puis le joueur le plus proche choisit où le reprendre. Réglé par `CHASE` dans `config.ts`, et les passes ratées par `FLUB`.
- `src/sim/superShot.ts` : le super-tir, de l'élan à l'impact. Vitesse, élan et part d'esquives sont réglés par `SUPER` dans `config.ts`.
- `src/game/settings.ts` : les réglages d'une nouvelle partie et leurs valeurs par défaut. Ce que change chaque niveau est dans `DIFFICULTY` (`config.ts`). La vitesse n'accélère que l'écoulement du temps, dans `main.ts` : la simulation n'en sait rien.
- `src/render/` : scène Babylon.
  - Personnages (`characters.ts`) : modèles 3D animés. Leurs animations sont lues image par image (`pose.ts`) d'après l'état du jeu, et la frappe suit le tick de contact (`kick.ts`). Les jambes sont ensuite pliées par le calcul pour que le pied ou la cuisse rencontre le ballon là où il est, pied d'appui planté. Les gestes spéciaux sont dans `specials.ts`, les poses du super-tir dans `superShot.ts`.
  - Feu du super-tir (`fire.ts`) : flammes, traîne, onde de choc et étincelles. Les traits de vitesse sont dans `src/ui/speedLines.ts`.
  - Décor : construit dans le code, sans fichier à charger (sauf les photos du parquet et des murs de l'essai réaliste, dans `src/assets/textures/`). Chaque lieu est décrit dans `venues.ts` (décor, ambiance, poubelle) et construit à son premier affichage. `reception.ts` contient « Le bureau », un couloir reproduit d'après photos. Pour « L'accueil », `room.ts` place les murs, le sol et les meubles de `furniture.ts`, `city.ts` la vue par la fenêtre. Les images (parquet, tapis, écrans, affiches) sont dessinées dans `textures.ts`. `shapes.ts` fusionne les pièces : un seul objet à dessiner par matériau.
  - Lumière et image : les lampes de jeu sont dans `scene.ts`, celles de chaque lieu dans `realism.ts`. `effects.ts` ajoute les reflets, l'ombre des creux et les halos. Si le jeu saccade, `quality.ts` baisse la définition.
  - La caméra (`camera.ts`) et le ralenti sur les tirs (`slowMotion.ts`) se figent si le système demande de réduire les animations.
- `src/assets/characters/` : modèles et animations de [Quaternius](https://quaternius.com), CC0. Détails dans `CREDITS.md`. Essai réaliste : personnage de [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), MIT ; textures de [Poly Haven](https://polyhaven.com), CC0, détaillées dans `src/assets/textures/CREDITS.md`.
- `src/input/` : clavier et souris, traduits en commandes.
- `src/ui/` : affichage du score (`hud.ts`) et menu (`menu.ts`). Titres et boutons du menu : police [Lilita One](https://fonts.google.com/specimen/Lilita+One), licence OFL. `src/assets/menu/` : une capture du jeu par lieu.
