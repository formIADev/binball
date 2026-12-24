# Sons

Le jeu fabrique ses sons lui-même (`src/audio/synth.ts`). Pour en mettre un vrai, dépose ici un fichier `.mp3`, `.ogg`, `.wav` ou `.m4a` au nom du son : il est joué à la place, sans rien changer dans le code.

| Fichier | Quand | Sans fichier |
|---|---|---|
| `missed.mp3` | Tir loupé, dès qu'on le voit | Muet |
| `flub.mp3` | Passe complètement ratée | Muet |
| `lost.mp3` | Série perdue, ballon au sol, sauf après un super-tir | Muet |
| `gasp.mp3` | « Oh ! » : un tir joue avec le rebord avant d'entrer | Muet |
| `ouch.mp3` | « Aïe ! » : cri de celui qui prend le super-tir dans le ventre | Muet |
| `perfect.mp3` | Appui parfait | Fabriqué |
| `kick.mp3` | Frappe du pied | Fabriqué |
| `touch.mp3` | Ballon joué de la cuisse, du genou ou de la tête, ou levé pour engager | Fabriqué |
| `kiss.mp3` | Bisou de la « bijou » | Fabriqué |
| `bounce.mp3` | Rebond au sol, sur un meuble, un mur ou au plafond | Fabriqué |
| `rim.mp3` | Ballon contre la poubelle | Fabriqué |
| `basket.mp3` | Panier | Fabriqué |
| `applause.mp3` | Coup spécial demandé avec E et réussi | Fabriqué |
| `charge.mp3` | Élan du super-tir | Fabriqué |
| `strike.mp3` | Frappe du super-tir | Fabriqué |
| `super.mp3` | Frappe du super-tir, en même temps que `strike` | Muet |
| `hit.mp3` | Super-tir pris dans le ventre | Fabriqué |
| `dodge.mp3` | Super-tir esquivé | Fabriqué |
| `turn.mp3` | En ligne : le ballon est pour toi | Fabriqué |
| `join.mp3` | En ligne : un joueur arrive | Fabriqué |
| `leave.mp3` | En ligne : un joueur part | Fabriqué |

- **Plusieurs variantes** : numérote-les (`missed-1.mp3`, `missed-2.mp3`…), le jeu en tire une au hasard à chaque fois.
- **Volume** : il se règle son par son dans `src/audio/sounds.ts`.
- **Nom mal écrit** : le fichier est ignoré, avec un avertissement dans la console, et `pnpm test` échoue.

`super.mp3` est fourni par l'auteur du jeu : le silence du début est coupé, pour partir pile à la frappe, et le volume monté de 10 dB.
