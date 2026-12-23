# Outils

Scripts [Blender](https://www.blender.org/download/) (5.2). Le jeu n'en a pas besoin pour tourner : leurs résultats sont dans `src/assets/`.

## Lumière des lieux

À refaire après avoir changé un mur ou un meuble. La lumière des murs, des plafonds et des sols est dans une image ; celle des meubles est donnée sommet par sommet, dans un fichier `*-furniture.bin`. Si le décor n'est plus celui du calcul, le jeu l'écrit dans la console et revient à un éclairage simple pour ce qui a changé. Un meuble déplacé laisse aussi son ombre au sol à l'ancienne place.

1. Lance `pnpm dev`, puis ouvre `http://localhost:5173/tools/decor.html?lieu=room` et `?lieu=hallway` : chaque page télécharge son décor.
2. Calcule la lumière, dans un dossier de travail. Compte plusieurs minutes par lieu :

   ```sh
   blender -b --factory-startup -P tools/bake.py -- bake decor-room.json /tmp/lumiere
   ```

   Pour un essai rapide, ajoute `512 32` : une image plus petite, avec moins d'échantillons.
   Si seuls des petits meubles ont changé, `furniture` à la place de `bake` ne recalcule qu'eux, dans un dossier de travail vide.
3. Écris les fichiers du jeu, dans `src/assets/light/` :

   ```sh
   blender -b --factory-startup -P tools/bake.py -- mix decor-room.json /tmp/lumiere
   ```

L'intensité de chaque groupe de lampes se règle dans `MIXES`, en haut de `bake.py`. Il suffit alors de refaire l'étape 3.

Sans installer Blender : `pip install "bpy==5.2.*" numpy` (Python 3.13), puis `python tools/bake.py -- bake …`.

## Personnages

`characters.py` convertit des avatars [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) : couleur du haut, squelette, os des cheveux et des vêtements. Tout se règle dans `CAST`.

```sh
blender -b --factory-startup -P tools/characters.py -- <dossier des avatars> orange
```

`faces.py` rend ensuite leur visage mobile : des os pour les yeux, et les déformations `blink`, `joy` et `dismay`. Il ne demande que numpy, et trouve seul les yeux et les paupières. La place des commissures des lèvres se règle dans `MOUTHS`.

```sh
python tools/faces.py orange
```
