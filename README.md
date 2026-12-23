# Binball

Un jeu de foot de bureau : des collègues autour d'une poubelle se passent le ballon au pied, sans le laisser tomber, puis tentent de le mettre dedans. Il se joue seul, ou à plusieurs en ligne.

TypeScript, [Babylon.js](https://www.babylonjs.com/) et Vite.

## Lancer le jeu

```bash
pnpm install
pnpm dev
```

| Commande | Effet |
|---|---|
| `pnpm dev` | Serveur de développement |
| `pnpm test` | Tests de la simulation, des commandes et du jeu en ligne |
| `pnpm typecheck` | Vérification des types |
| `pnpm build` | Build de production dans `dist/` |

**Rendu** : réaliste par défaut. L'ancien rendu, façon dessin animé, reste disponible en ajoutant `?stylise` à l'adresse du jeu (`http://localhost:5173/?stylise`). Tout part de `src/render/realism.ts`.

**Fluidité** : la touche I affiche les images par seconde, la durée de l'image la plus lente, le temps de calcul de la carte graphique (si le navigateur le donne) et la définition du rendu. Sans clavier, ajoute `?ips` à l'adresse. À 60 images par seconde, l'écran peut plafonner : c'est le temps de la carte graphique qui dit s'il reste de la marge, sous 16 ms.

## Jouer

Le menu d'intro propose **Nouvelle partie**, avec quatre réglages :

| Réglage | Choix | Par défaut |
|---|---|---|
| Nombre de joueurs, au total | 3 à 6 | 5 |
| Lieu | L'accueil, le bureau | Le bureau |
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

En cours de partie, Échap ouvre le menu et met le jeu en pause, sauf en ligne. M coupe ou remet le son, comme le haut-parleur du menu.

En solo, tu contrôles tous les joueurs à tour de rôle : dès qu'une passe part, tu prends la main sur le receveur.

| Action | Clavier | Souris |
|---|---|---|
| Viser un coéquipier | ← → (ou Q D) | Pointer le coéquipier |
| Engager | ↓ puis ↑ (ou S puis Z) | Clic droit |
| Passe normale | Espace | Clic gauche |
| Passe en cloche | ↑ (ou Z) maintenu + Espace | Z maintenu + clic gauche |
| Passe directe | ↓ (ou S) maintenu + Espace | S maintenu + clic gauche |
| Coup spécial | E maintenu pendant la passe | E maintenu pendant la passe |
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
  - Au-delà des trois quarts de la barre, une passe en cloche touche le plafond environ trois fois sur dix. Le ballon retombe avant le receveur : le joueur le plus proche, autre que le passeur, sprinte pour le reprendre. Il y arrive presque toujours si le rebond au sol est encore permis, moins souvent sinon. Comme pour tout ballon libre, la série continue sans augmenter.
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
- Tu peux aussi demander un coup spécial : maintiens E, et le type de passe choisit le coup.

  | Coup | Touches | Passe | Gain | Anneau |
  |---|---|---|---|---|
  | Genou | E | Normale | × 1,5 | × 0,85 |
  | Bijou, un bisou au ballon | E + ↑ | En cloche | × 2 | × 0,75 |
  | Scorpion, le talon derrière le dos | E + ↓ | Directe | × 3 | × 0,6 |

  - Appuie sur E dès que le ballon arrive : le joueur se place, et l'anneau se déplace à la hauteur du geste. Il est plus exigeant : ses tolérances sont multipliées par la dernière colonne.
  - Ballon trop tendu, trop loin, ou E appuyé trop tard : le joueur fait une passe normale, sans bonus. L'aide en bas de l'écran allume le coup quand il est prêt. Une bijou est impossible sur une passe directe.
  - Refait d'affilée, un coup perd à chaque fois la moitié de son supplément : le scorpion rapporte × 3, puis × 2, puis × 1,5. Un autre coup ou une passe ordinaire remet le compte à zéro.
  - À l'engagement, le geste se fait mais ne rapporte rien de plus. Sur un ballon libre, il est impossible.
  - Un genou tenté au hasard, sans E, ne donne pas de bonus.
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

## Jouer à plusieurs

Le menu propose **Multijoueur** : chacun joue sur son écran, avec son propre personnage. On choisit un pseudo, puis :

- **Créer une partie** : choisis le lieu, la vitesse et le niveau. Un code de 5 caractères s'affiche en jeu et dans le menu Échap : donne-le aux autres.
- **Rejoindre** : tape le code reçu, même en pleine partie.

Les règles sont celles du solo, et le score est commun. Ce qui change :

- Il y a 6 places. Un septième joueur voit « Partie complète ».
- Tu ne frappes que les ballons qui sont pour toi. Le reste du temps, tu peux préparer ta visée. Le jeu attend un joueur inactif sans limite de temps.
- Seul dans la partie, tu t'entraînes au tir : lève le ballon, puis tire. Aucun point n'est compté.
- Échap ouvre le menu sans arrêter la partie, et permet de la quitter.
- Si un joueur quitte la partie avec le ballon, un autre engage et la cagnotte est gardée. Si sa connexion est coupée, il est retiré au bout de 10 s ; entre-temps le ballon tombe, et la série peut être perdue.
- Si le créateur part, la partie s'arrête pour tout le monde.
- Le meilleur score en ligne est séparé de celui du solo.

La partie tourne dans le navigateur de la personne qui l'a créée, même si son onglet est caché. Les autres s'y connectent directement (WebRTC). Le service public de [PeerJS](https://peerjs.com) sert à se trouver grâce au code, et de relais si la connexion directe est impossible. Il est gratuit, donc sans garantie, et certains réseaux d'entreprise bloquent ce type de connexion.

Tout le monde doit ouvrir la même version du jeu :

- **Par Internet** : mets le contenu de `dist/` (`pnpm build`) sur n'importe quel hébergement statique, en HTTPS.
- **Sur le réseau local** : `pnpm dev --host`, puis ouvre l'adresse affichée. Sans HTTPS, le navigateur peut refuser la copie automatique du code, qui reste alors à recopier à la main.

## Organisation du code

- `src/sim/` : règles et physique, en TypeScript pur, sans Babylon ni DOM. `step(state, commands)` avance d'un tick (120 par seconde). L'état est sérialisable et une partie est rejouable à partir de sa graine : c'est la base du jeu en ligne.
- `src/sim/config.ts` : tous les réglages de gameplay.
- `src/sim/field.ts` : le terrain de chaque lieu, c'est-à-dire les places des joueurs autour de la poubelle, et les meubles et les murs. Ils arrêtent les joueurs, et un ballon manqué ou perdu rebondit dessus. Le décor place ses meubles d'après ce fichier : déplace-les là. Une passe ne tombe jamais là où un meuble empêche le receveur de se tenir.
- `src/sim/roster.ts` : arrivées et départs en cours de partie. `players` a une case par place, vide s'il n'y a personne ; `active` désigne toujours un joueur présent.
- `src/sim/receive.ts` : déplacement du receveur et choix du geste (pied, jambe tendue, cuisse). Les gestes spéciaux sont tirés au sort dans `step.ts`, et réglés par `SPECIALS` dans `config.ts`. Ceux que le joueur demande avec E y sont préparés par `prepareTrick`, et réglés par `TRICKS` et `TRICK`.
- `src/sim/math.ts` : petits calculs partagés avec l'affichage (distance au sol, bornes, adoucissement).
- `src/sim/chase.ts` : le ballon libre, après un tir manqué, une passe complètement ratée, une passe au plafond ou un rebond. Son trajet est prévu avec la physique de la partie, puis le joueur le plus proche choisit où le reprendre. Réglé par `CHASE` dans `config.ts`, les passes ratées par `FLUB`, et celles qui touchent le plafond par `CEILING`.
- `src/sim/superShot.ts` : le super-tir, de l'élan à l'impact. Vitesse, élan et part d'esquives sont réglés par `SUPER` dans `config.ts`.
- `src/game/settings.ts` : les réglages d'une nouvelle partie et leurs valeurs par défaut. Ce que change chaque niveau est dans `DIFFICULTY` (`config.ts`). La vitesse n'accélère que l'écoulement du temps, dans `session.ts` : la simulation n'en sait rien.
- `src/game/session.ts` : fait avancer une partie et donne à l'affichage ce qu'il doit montrer. Il y a trois sessions derrière la même interface : en solo (ici), chez le créateur et chez un invité (dans `src/net/`). `main.ts` ne sait pas laquelle tourne. Le ralenti sur les tirs est dans `slowMotion.ts`.
- `src/net/` : le jeu en ligne.
  - `protocol.ts` : les messages et leur vérification. Augmente `PROTOCOL_VERSION` dès qu'un message, l'état du jeu ou une règle change : deux versions différentes refusent alors de jouer ensemble.
  - `transport.ts` : les liaisons entre navigateurs, avec PeerJS, chargé seulement en ligne.
  - `host.ts` : la partie du créateur, qui fait autorité. Elle envoie l'état 10 fois par seconde, et à chaque frappe ou événement.
  - `guest.ts` et `replay.ts` : l'invité rejoue ce flux avec un léger décalage, qui dépend de sa connexion. Chaque frappe porte l'instant qu'il voyait en appuyant : elle est jugée sur ce qu'il avait à l'écran.
  - `ticker.ts` : le minuteur qui continue onglet caché.
  - `testing.ts` : un réseau simulé, avec latence et irrégularités, pour les tests.
- `src/render/` : scène Babylon.
  - Personnages (`characters.ts`) : modèles 3D animés. Leurs animations sont lues image par image (`pose.ts`) d'après l'état du jeu, et la frappe suit le tick de contact (`kick.ts`). Les jambes sont ensuite pliées par le calcul pour que le pied ou la cuisse rencontre le ballon là où il est, pied d'appui planté. Les gestes spéciaux sont dans `specials.ts`, les poses du super-tir dans `superShot.ts`. En dernier, `springs.ts` fait suivre les cheveux et le bas des vêtements, avec un temps de retard. Le visage (`face.ts`) cligne des yeux, suit le ballon du regard, sourit après un panier et fait la moue après une balle perdue.
  - Feu du super-tir (`fire.ts`) : flammes, traîne, onde de choc et étincelles. Les traits de vitesse sont dans `src/ui/speedLines.ts`.
  - Décor : construit dans le code, habillé de photos de matières (`src/assets/textures/`). Chaque lieu est décrit dans `venues.ts` (décor, ambiance, poubelle) et construit à son premier affichage. `reception.ts` contient « Le bureau », un couloir reproduit d'après photos. Pour « L'accueil », `room.ts` place les murs, le sol et les meubles de `furniture.ts`, `city.ts` la vue par la fenêtre. Les images (parquet, tapis, écrans, affiches) sont dessinées dans `textures.ts`. `shapes.ts` fusionne les pièces : un seul objet à dessiner par matériau.
  - Lumière et image : les lampes de jeu sont dans `scene.ts`, celles de chaque lieu dans `realism.ts`. La lumière des murs, des plafonds et des sols est calculée d'avance dans Blender (`baked.ts`, `src/assets/light/`), comme celle des meubles : après avoir changé un mur ou un meuble, recalcule-la avec les outils de `tools/`. Les joueurs reçoivent en plus l'ombre des lampes de face et de dos. `cinema.ts` floute l'arrière-plan et le ballon lancé pendant les tirs, les paniers et les super-tirs. `effects.ts` ajoute les reflets, l'ombre des creux et les halos. Si le jeu saccade, `quality.ts` baisse la définition.
  - Ballon (`ball.ts`) : un ballon de foot cousu, peint par le calcul dans `textures.ts` (`leather`). Avec `?stylise`, il garde ses facettes.
  - La caméra (`camera.ts`) se fige si le système demande de réduire les animations, comme le ralenti sur les tirs en solo. En ligne, ce ralenti est le même pour tous.
- `src/assets/characters/` : personnages de [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), MIT ; pour `?stylise`, ceux de [Quaternius](https://quaternius.com), CC0. Détails dans `CREDITS.md`.
- `src/assets/textures/` : photos de matières et vue de la fenêtre, de [Poly Haven](https://polyhaven.com), CC0. Détails dans `CREDITS.md`.
- `tools/` : scripts Blender qui préparent les personnages et la lumière. Voir `tools/README.md`.
- `src/audio/` : les sons.
  - `sounds.ts` : la liste des sons et leur volume. Un fichier déposé dans `src/assets/sounds/` remplace le son du même nom : voir le `README.md` de ce dossier.
  - `synth.ts` : les sons fabriqués par le calcul, sans aucun fichier.
  - `cues.ts` : quel son pour quel événement du jeu, et les chocs que le jeu n'annonce pas (murs, meubles, ballon déjà perdu).
  - `player.ts` : la lecture. Le navigateur n'autorise le son qu'après un premier clic ou une première touche.
- `src/input/` : clavier et souris, traduits en commandes.
- `src/ui/` : affichage du score (`hud.ts`), menu (`menu.ts`), pseudos au-dessus des têtes (`nameTags.ts`), code de partage (`share.ts`) et écran de chargement (`loading.ts`). Ce dernier est écrit dans `index.html`, pour s'afficher avant l'arrivée du code : chaque collègue y apparaît quand son modèle 3D est prêt, et le ballon avance vers la poubelle à chaque étape. Titres et boutons du menu : police [Lilita One](https://fonts.google.com/specimen/Lilita+One), licence OFL. `src/assets/menu/` : une capture du jeu par lieu, et le ballon dessiné.
