# Outils

Scripts [Blender](https://www.blender.org/download/) (5.2). Le jeu n'en a pas besoin pour tourner : leurs résultats sont dans `src/assets/`.

## Lumière des lieux

À refaire après avoir déplacé un mur ou un gros meuble. Si un mur, un plafond ou un sol a bougé, le jeu l'écrit dans la console et revient à un éclairage simple ; un meuble déplacé, lui, laisse son ombre à l'ancienne place.

1. Lance `pnpm dev`, puis ouvre `http://localhost:5173/tools/decor.html?lieu=room` et `?lieu=hallway` : chaque page télécharge son décor.
2. Calcule la lumière, dans un dossier de travail. Compte plusieurs minutes par lieu :

   ```sh
   blender -b --factory-startup -P tools/bake.py -- bake decor-room.json /tmp/lumiere
   ```

   Pour un essai rapide, ajoute `512 32` : une image plus petite, avec moins d'échantillons.
3. Écris l'image du jeu, dans `src/assets/light/` :

   ```sh
   blender -b --factory-startup -P tools/bake.py -- mix decor-room.json /tmp/lumiere
   ```

L'intensité de chaque groupe de lampes se règle dans `MIXES`, en haut de `bake.py`. Il suffit alors de refaire l'étape 3.

## Personnages

`characters.py` convertit des avatars [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) : couleur du haut, squelette, os des cheveux et des vêtements. Tout se règle dans `CAST`.

```sh
blender -b --factory-startup -P tools/characters.py -- <dossier des avatars> orange
```
