# Multijoueur en ligne, avec un code de partage

## Contexte

Aujourd'hui, une seule personne contrôle tous les joueurs à tour de rôle. On veut jouer à plusieurs, chacun sur son écran avec son propre personnage : un joueur crée une partie et donne un code, les autres rejoignent avec ce code, même en pleine partie.

La simulation (`src/sim/`) est déjà séparée de l'affichage, avec un état sérialisable : c'est la base prévue pour le jeu en ligne. Il manque le réseau, la notion de « mon personnage », et l'arrivée ou le départ d'un joueur en cours de partie.

## Ce qui est décidé

| Sujet | Choix |
|---|---|
| Réseau | Direct entre navigateurs (WebRTC). Le navigateur du créateur fait tourner la partie |
| Connexion | Par Internet, sans compte ni coût |
| Seul en jeu | Entraînement au tir : on lève le ballon et on tire. Aucun point, la cagnotte est vide |
| Joueur inactif | On l'attend, sans limite de temps |
| Score | Commun, comme en solo |
| Arrivée | 6 places fixes. Le nouveau apparaît aussitôt, personne ne bouge |
| Sans ballon | Rien de plus : on regarde et on prépare sa visée |
| Personnage | Attribué selon la place. On saisit seulement un pseudo |

**Choix par défaut, à corriger si besoin**

- 6 joueurs au maximum. Le septième voit « Partie complète ».
- Code de 5 caractères, sans lettres ambiguës (O/0, I/1). Il reste visible en jeu et dans le menu Échap, avec un bouton « Copier ».
- Pseudo de 14 caractères au plus, retenu d'une fois sur l'autre.
- Échap ouvre le menu sans arrêter la partie. « Quitter la partie » remplace « Nouvelle partie ».
- Si le joueur qui a le ballon **quitte** la partie, le ballon passe à un joueur présent, qui engage. La cagnotte est gardée.
- Si le créateur quitte, la partie s'arrête pour tous, avec un message.
- Super-tir inchangé : le jeu décide seul de l'esquive.
- Caméra identique pour tous. Son propre pseudo est mis en évidence.
- « Meilleur score » en ligne séparé de celui du solo.

## Point de départ

Le remaniement mené en parallèle est commité (`da8f6b4`, « fix: simplify »). Dossier propre, types corrects, 258 tests réussis. On crée une branche `multijoueur` à partir de là. Ce qu'il change pour ce plan :

- Les lieux s'appellent maintenant `room` et `hallway` dans le code : ce sont ces noms qui circulent sur le réseau.
- Le rebond permis revient à chaque série (`endRally`). Quand le départ d'un joueur interrompt l'échange, on garde donc la cagnotte **et** l'état du rebond, car la série continue.
- `main.ts` a déjà une fonction `open(settings)` qui prépare une partie : elle sert de base à l'étape 2.
- `sim/testing.ts` fournit `advance`, `strike`, `kickOff` et `FIELD_CASES`, à réutiliser dans les nouveaux tests. `sim/math.ts` fournit `flatDistance`, pour choisir la place libre.

## Étape 1 : la simulation accepte arrivées et départs (`src/sim/`)

- `GameState.players` devient `(Player | null)[]`, un index par place. Le compilateur signale ainsi chaque usage à revoir : `nearestPlayer`, boucles de `step` et de `moveBall`, `stepBack` de la caméra, `snapshot` et `passGauge` de `main.ts`, `markers`, `localController`.
- Invariant : `state.active` désigne toujours un joueur présent.
- Nouveau `roster.ts` :
  - `addPlayer` choisit la place libre la plus éloignée des joueurs présents, le fond d'abord. Les places viennent de `field.places(MAX_PLAYERS)`, dont toutes les passes sont déjà testées dans les deux lieux.
  - `removePlayer` : si le partant attend le ballon, engage, ou participe à un super-tir, on revient à un engagement par un joueur présent. S'il vient de tirer, le tir va au bout.
- `applyCommand` : seul présent, on peut tirer un ballon levé.
- Les frappes portent un `seenAt` facultatif : le tick que le joueur voyait en appuyant. `judgeTiming` et `ignoreAfterKick` s'en servent. Une frappe antérieure au vol en cours est refusée.

## Étape 2 : une session derrière une interface commune (`src/game/session.ts`)

On sort la boucle de ticks de `main.ts`. L'affichage ne connaît plus que : l'état, « moi » (ou `null` en solo), les pseudos, `advance(now)`, les positions interpolées et les événements à montrer. Trois versions : locale (comportement actuel, inchangé), créateur, invité.

En ligne, le ralenti sur les tirs est le même pour tous : la préférence « réduire les animations » ne change plus que la caméra et les effets.

## Étape 3 : le réseau (`src/net/`)

- `transport.ts` : interface minimale (envoyer, recevoir, fermé), et sa version PeerJS 1.5.5, chargée seulement en multijoueur. Identifiant du créateur : préfixe `binball-` + code. On garde la configuration par défaut de PeerJS, qui inclut un relais public gratuit, sans garantie.
- `protocol.ts` : messages, numéro de version, et validation de tout ce qui arrive. Le créateur déduit le joueur de la connexion, jamais du message.
- **Entrée** : connexion → version et pseudo → réglages → chargement du lieu → « prêt » → le joueur apparaît. Personne ne reçoit le ballon pendant son chargement.
- **Créateur** (`host.ts`) : fait autorité. Il envoie l'état, sans `obstacles`, à chaque commande ou événement et 10 fois par seconde.
- **Invité** (`guest.ts`) : rejoue ce flux avec un léger décalage (trajet réseau + environ 30 ms). `step` comble l'intervalle entre deux états, et seuls les événements du créateur déclenchent sons, textes et animations. Sa propre frappe s'affiche tout de suite sur l'anneau.
- **Onglet du créateur caché** : l'affichage s'arrête, mais la partie doit continuer (il ira envoyer le code ailleurs). Un minuteur dans un Worker (`ticker.ts`) prend le relais.
- **Coupures** : signe de vie chaque seconde, départ après 10 s de silence ou dès la fermeture de l'onglet. Le créateur se reconnecte seul au service de mise en relation.
- **Messages distincts** : code inconnu, partie complète, service injoignable, connexion directe impossible (délai de 15 s), versions différentes, créateur parti.

**Limite connue** : l'appui idéal précède le contact de 150 ms, ce qui absorbe le trajet réseau habituel. Un appui très tardif depuis une connexion lente peut arriver trop tard. L'étape 5 mesure cette perte.

## Étape 4 : menu, commandes et affichage

- `ui/menu.ts` : accueil → « Multijoueur » → pseudo, puis « Créer une partie » (écran de réglages existant, sans le nombre de joueurs) ou « Rejoindre une partie » (code).
- `input/localController.ts` : reçoit « moi ». Les appuis sont ignorés si le ballon n'est pas pour moi, la visée reste possible, et ↑/↓ n'engagent que si c'est mon tour.
- `ui/nameTags.ts` (nouveau) : pseudos au-dessus des têtes, placés avec `rig.toScreen` après le rendu, cachés derrière la caméra. Toujours écrits avec `textContent`.
- `ui/hud.ts` : code de partage, arrivées et départs, pseudo devant « Parfait ! » et les autres messages, aide à l'engagement réservée à celui qui engage, pas de « +0 » à l'entraînement.
- `README.md` : section multijoueur et organisation du code.

## Étape 5 : vérification

- **Tests vitest**
  - Arrivée et départ dans chaque phase, tir seul, frappes avec `seenAt`.
  - Créateur et invités reliés par un faux transport, avec latence et gigue : états identiques, et part des frappes parfaites, bonnes et tardives conservée à 40, 80 et 150 ms aller-retour.
  - Messages invalides ignorés.
- Tous les tests, `pnpm typecheck` et `pnpm build`, lancés en parallèle. Les nouveaux tests réseau utilisent une horloge simulée, pour rester rapides.
- **À la main**, avec Chrome et Firefox, dans les deux lieux : créer, rejoindre en plein échange, passes dans les deux sens, onglet du créateur caché plus d'une minute, invité fermé avec le ballon, créateur fermé, mauvais code, septième joueur.
- **Solo** : aucune différence de comportement.

## À prévoir de ton côté

Pour jouer par Internet, tout le monde doit ouvrir la même version du jeu à une adresse publique. Le dépôt n'a pas encore de mise en ligne : un hébergement statique de `dist/` suffit, en HTTPS. En attendant, `pnpm dev --host` permet d'essayer sur le réseau local.

---

# Notes pour reprendre le développement

Plan validé par l'utilisateur le 23 décembre 2026.

## Avancement

- [x] Branche `multijoueur` créée depuis `da8f6b4`
- [x] `peerjs` 1.5.5 installé
- [x] Étape 1 : simulation
- [x] Étape 2 : session
- [x] Étape 3 : réseau
- [x] Étape 4 : menu, commandes, affichage
- [x] Étape 5 : vérification et README

Rien n'est commité.

## Mesures

Part des appuis d'un invité qui donnent bien une frappe, sur un réseau simulé. Le retard est compté depuis l'appui idéal, qui précède le contact de 150 ms.

| Aller-retour | Appui idéal | + 42 ms | + 75 ms | + 100 ms | + 133 ms |
|---|---|---|---|---|---|
| Sans réseau | 100 % | 100 % | 97 % | 95 % | 74 % |
| 40 ms ± 10 | 100 % | 100 % | 98 % | 96 % | 68 % |
| 80 ms ± 20 | 100 % | 100 % | 96 % | 73 % | 43 % |
| 150 ms ± 30 | 100 % | 77 % | 32 % | 10 % | 0 % |

Au-delà de ce que montre la première ligne, la perte vient des appuis qui arrivent trop tard chez le créateur. Une frappe reçue à temps garde la qualité que l'invité a vue en appuyant.

Onglet du créateur caché 66 s, dans Chrome et dans Firefox : la partie garde ses 120 ticks par seconde. Le minuteur d'un Worker n'est pas freiné.

## Reste à essayer

Tous les essais ont été faits sur une seule machine. Il manque : deux réseaux différents (dont un passage par le relais), un téléphone, et des parties entre vraies personnes.

## Simulation

- `createGame` appelle `startService`, qui a besoin d'un joueur actif présent. Pour une partie en ligne : créer 6 places vides, ajouter le créateur, puis lancer le service.
- `applyCommand` refuse tout sauf une passe quand `flight.kind === 'lift'` : lever ce refus pour un tir quand le joueur est seul. Une passe ou un super-tir sans cible valide est déjà refusé.
- Départ d'un joueur :
  - En phase `shot`, il est encore `active` : donner `active` à un présent, sans toucher au tir. `flight.from` peut donc désigner un absent (`passGauge` et le nom affiché au panier doivent l'accepter).
  - S'il est tireur ou cible, mettre `superShot` à `null`, même en phase `pause` : `superDirection`, `superFraming` et `poseSuper` lisent ces deux joueurs jusqu'au service suivant.
  - S'il est la cible d'une passe déjà demandée (`buffered`), annuler cette frappe, sinon `passGoal` échoue sur un joueur inconnu.
  - S'il vient de passer et n'est pas `active`, rien à faire : la passe continue.
- `characters.update` cache déjà un personnage dont la position est `undefined`. `previous` n'a pas de position pour un nouveau venu : prendre sa position actuelle.
- `markers.update` place l'anneau du joueur actif même quand il est caché : `positions[state.active]` doit exister.

## Réseau

- Le flux de l'invité est en retard sur celui du créateur, donc un état reçu remplace simplement l'état local quand la lecture atteint son tick. Pas de retour en arrière ni de dédoublonnage d'événements. Les événements de `step` côté invité sont ignorés.
- Chaque état porte le `clock` du créateur (instant réel de ce tick) : l'invité en déduit sa vitesse de lecture, ralenti compris.
- Le créateur borne `seenAt` (environ 250 ms de retard au plus), vérifie que `power` est un nombre fini et que la cible est présente.
- Frappe de l'invité en attente : l'afficher comme `buffered` jusqu'à la confirmation, pour l'anneau et l'élan de la jambe.
- `MAX_LAG_MS = 100` empêcherait de rattraper le temps si le minuteur est ralenti onglet caché : à assouplir dans ce cas. Vérifier en vrai que le minuteur d'un Worker n'est pas freiné dans Chrome et Firefox.
- PeerJS : `peer-unavailable` = code inconnu, `unavailable-id` = code déjà pris (en tirer un autre), `disconnected` = rappeler `reconnect()`. Sa configuration par défaut contient un STUN de Google et les relais `eu-0` et `us-0.turn.peerjs.com`.
- Copier le code demande un contexte sécurisé (HTTPS ou localhost) : prévoir que `navigator.clipboard` soit absent.

## Commandes et affichage

- `localController` : `teammates` exclut « moi » plutôt que `state.active`, et les places vides. Seul en jeu, il n'y a pas de cible : ne pas dessiner de visée.
- `isServing` doit aussi exiger que ce soit mon tour, sinon ↑/↓ sont avalées pendant l'engagement d'un autre.
- `#hud` a `pointer-events: none` : le bouton « Copier » doit le rétablir.
- `rig.toScreen` ne dit pas si le point est derrière la caméra : à ajouter pour les pseudos. La flèche de visée est à 2,12 m, placer les pseudos au-dessus.

## Vérifications

- Les tests durent environ 20 s. Les lancer tous, mais répartis en plusieurs commandes indépendantes, en même temps que `pnpm typecheck` et `pnpm build`. Un script de mesure doit durer une minute au plus.
- Ne pas commiter sans demande de l'utilisateur.
