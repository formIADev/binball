# Personnages

## Rendu stylisé (`?stylise`)

Modèles et animations de [Quaternius](https://quaternius.com), sous licence [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (domaine public). Ils viennent des packs [Ultimate Modular Men](https://quaternius.com/packs/ultimatemodularcharacters.html) et [Ultimate Modular Women](https://quaternius.com/packs/ultimatemodularwomen.html), récupérés sur Poly Pizza :

| Fichier | Modèles d'origine |
|---|---|
| `men.glb` | [Business Man](https://poly.pizza/m/JFrLIKqvCH), [Casual Character](https://poly.pizza/m/kZ3DmIoGip), tête d'[Adventurer](https://poly.pizza/m/5EGWBMpuXq) |
| `women.glb` | Animated Woman, [en robe](https://poly.pizza/m/nIItLV9nxS) et [en t-shirt](https://poly.pizza/m/qJ2gsTUBHL) |

Modifications : pièces réunies sur un seul squelette par fichier, pièces et matériaux renommés, animations inutiles retirées. `cheer` est l'animation `Wave` d'origine, avec le bras levé copié en miroir de l'autre côté.

## Rendu réaliste

Avatars de la bibliothèque [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), sous licence MIT :

| Fichier | Avatar d'origine |
|---|---|
| `orange.glb` | `Male_Adult_06` |
| `yellow.glb` | `Business_Female_01` |
| `teal.glb` | `Male_Adult_09`, motif du t-shirt effacé |
| `violet.glb` | `Female_Adult_03` |
| `white.glb` | `Male_Adult_12` |
| `blue.glb` | `Male_Adult_08` |

Modifications, faites par `tools/characters.py` : squelette réorganisé et renommé comme celui des autres personnages, os du visage fondus dans la tête, os ajoutés pour les cheveux et le bas des vêtements, hauts teints à la couleur du joueur, textures réduites, brillance recalculée à partir de la carte spéculaire. `tools/faces.py` ajoute les os des yeux, les clignements, le sourire et la moue.

`animations.glb` leur est commun. Les attentes viennent de Rocketbox (`f_idle_neutral_01` et `m_idle_neutral_01`), les autres animations de `women.glb`, transférées sur ce squelette. `realistic.glb` est le premier essai, sur `Female_Adult_03` : le jeu ne s'en sert plus.

> MIT License
>
> Copyright (c) 2020 Microsoft
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
