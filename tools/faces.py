"""
Donne un visage mobile aux personnages réalistes : deux os pour les yeux, et les déformations `blink`, `joy` et `dismay`.

    python tools/faces.py [nom...]

Demande numpy. À relancer après `characters.py`, dont les fichiers ont le visage figé. Sans effet sur un visage déjà mobile.
"""
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import gltf  # noqa: E402

ASSETS = os.path.join(HERE, '../src/assets/characters')

# Commissures des lèvres : écart au milieu du visage, et hauteur, en mètres.
MOUTHS = {'orange': (0.0295, 1.607), 'yellow': (0.024, 1.5502), 'teal': (0.0255, 1.6132),
          'violet': (0.0245, 1.5492), 'white': (0.0288, 1.6162), 'blue': (0.0258, 1.6182)}


def pieces(spots, triangles):
    """Le numéro du morceau de chaque sommet, une fois les coutures de la texture refermées."""
    _, merged = np.unique(spots.round(4), axis=0, return_inverse=True)
    merged = merged.ravel()
    parent = np.arange(merged.max() + 1)

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for a, b, c in merged[triangles]:
        parent[find(a)] = find(b)
        parent[find(b)] = find(c)
    return np.array([find(a) for a in merged])


def sphere(points):
    """Centre et rayon de la sphère la plus proche des points."""
    system = np.c_[2 * points, np.ones(len(points))]
    x, y, z, rest = np.linalg.lstsq(system, (points ** 2).sum(1), rcond=None)[0]
    return np.array([x, y, z]), np.sqrt(rest + x * x + y * y + z * z)


def front(spots, triangles, xs, ys):
    """Profondeur de ce qu'on voit de face, sur une grille."""
    depth = np.full((len(ys), len(xs)), -np.inf)
    for a, b, c in spots[triangles]:
        area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        columns = np.flatnonzero((xs >= min(a[0], b[0], c[0])) & (xs <= max(a[0], b[0], c[0])))
        rows = np.flatnonzero((ys >= min(a[1], b[1], c[1])) & (ys <= max(a[1], b[1], c[1])))
        if abs(area) < 1e-12 or not len(columns) or not len(rows):
            continue
        x, y = np.meshgrid(xs[columns], ys[rows])
        v = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area
        w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area
        z = np.where((v >= 0) & (w >= 0) & (v + w <= 1), a[2] + v * (b[2] - a[2]) + w * (c[2] - a[2]), -np.inf)
        block = np.ix_(rows, columns)
        depth[block] = np.maximum(depth[block], z)
    return depth


def ramp(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def close_lid(spots, skin, skin_triangles, eye, eye_triangles):
    """Fait glisser la paupière du haut sur l'œil, jusqu'à celle du bas."""
    center, radius = sphere(spots[eye])
    xs = np.linspace(center[0] - 0.02, center[0] + 0.02, 81)
    ys = np.linspace(center[1] - 0.015, center[1] + 0.015, 121)
    seen = front(spots, eye_triangles, xs, ys) > front(spots, skin_triangles, xs, ys)
    open_columns = np.flatnonzero(seen.any(0))
    top = np.array([ys[seen[:, i]].max() for i in open_columns])
    bottom = np.array([ys[seen[:, i]].min() for i in open_columns])
    x, y, z = spots.T
    upper, lower = np.interp(x, xs[open_columns], top), np.interp(x, xs[open_columns], bottom)
    # Rien ne bouge au-delà des coins de l'œil.
    edge = np.minimum(x - xs[open_columns[0]], xs[open_columns[-1]] - x)
    inside = ramp(edge / 0.003 + 0.6)
    near = skin & (z > center[2]) & (y > (upper + lower) / 2 - 0.0005) & (edge > -0.003)
    weight = near * inside * (1 - ramp((y - upper - 0.0012) / 0.009))
    down = weight * (upper - lower + 0.0008)
    # À la même distance de l'œil, et toujours devant lui.
    ball = np.sqrt(np.maximum(radius ** 2 - (x - center[0]) ** 2, 0))
    away = np.maximum(np.hypot(y - center[1], z - center[2]), ball + 0.0009)
    lowered = y - down
    pushed = center[2] + np.sqrt(np.maximum(away ** 2 - (lowered - center[1]) ** 2, 0))
    move = np.zeros_like(spots)
    move[:, 1] = -down
    move[:, 2] = np.where(weight > 0, np.clip(pushed - z, -0.004, 0.01) * np.minimum(1, weight * 2), 0)
    return move, center, xs[open_columns[-1]] - xs[open_columns[0]]


def pull(spots, at, move, reach):
    """Tire le visage vers `move` autour d'un point et de son symétrique, sans toucher à l'arrière du crâne."""
    total = np.zeros_like(spots)
    for side in (-1, 1):
        gap = spots - np.array(at) * [side, 1, 1]
        total += np.exp(-(gap ** 2).sum(1) / reach ** 2)[:, None] * np.array(move) * [side, 1, 1]
    return total


def animate(name):
    path = os.path.join(ASSETS, f'{name}.glb')
    source, read = gltf.read(path)
    if len(source['meshes']) > 1:
        print(f'{name} : visage déjà mobile')
        return
    out = gltf.Writer()
    out.reopen(source, path)
    data = out.gltf
    names = [node.get('name') for node in data['nodes']]
    parts = data['meshes'][0]['primitives']
    face = next(part for part in parts if data['materials'][part['material']]['name'] == 'Head')
    spots = read(face['attributes']['POSITION']).astype(float)
    triangles = read(face['indices']).reshape(-1, 3).astype(int)

    piece = pieces(spots, triangles)
    labels, counts = np.unique(piece[triangles[:, 0]], return_counts=True)
    skin = piece == labels[counts.argmax()]
    eyes = [piece == label for label, count in zip(labels, counts) if count == 126]
    assert len(eyes) == 2, f'{name} : yeux introuvables'
    skin_triangles = triangles[skin[triangles[:, 0]]]

    # Les yeux tournent autour de leur centre. Au repos, leurs axes sont ceux du personnage.
    skeleton = data['skins'][0]
    head = names.index('Head')
    inverse = read(skeleton['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    to_head = inverse[skeleton['joints'].index(head)]
    joints = read(face['attributes']['JOINTS_0']).astype(np.uint8)
    weights = (read(face['attributes']['WEIGHTS_0']) * 255).round().astype(np.uint8)
    blink = np.zeros_like(spots)
    for eye in eyes:
        move, center, width = close_lid(spots, skin, skin_triangles, eye, triangles[eye[triangles[:, 0]]])
        blink += move
        side = 'L' if center[0] > 0 else 'R'
        data['nodes'][head].setdefault('children', []).append(len(data['nodes']))
        joints[eye], weights[eye] = [len(skeleton['joints']), 0, 0, 0], [255, 0, 0, 0]
        skeleton['joints'].append(len(data['nodes']))
        data['nodes'].append({'name': f'Eye.{side}', 'rotation': gltf.quaternion(to_head[:3, :3]).round(6).tolist(),
                              'translation': (to_head[:3, :3] @ center + to_head[:3, 3]).round(5).tolist()})
        bind = np.eye(4)
        bind[:3, 3] = -center
        inverse = np.concatenate([inverse, bind[None]])
        print(f'{name} : œil {side}, ouvert sur {1000 * width:.0f} mm, paupière abaissée de {-1000 * move[:, 1].min():.1f} mm')
        eye_height, eye_side = center[1], abs(center[0])
    skeleton['inverseBindMatrices'] = out.accessor(inverse.transpose(0, 2, 1).reshape(-1, 16).astype(np.float32), 'MAT4')

    corner, height = MOUTHS[name]
    lips = spots[skin & (np.abs(spots[:, 1] - height) < 0.006) & (np.abs(np.abs(spots[:, 0]) - corner) < 0.005)][:, 2].max()
    joy = pull(spots, (corner + 0.002, height, lips), (0.0055, 0.0065, -0.003), 0.014)
    joy += pull(spots, (corner + 0.014, height + 0.03, lips), (0.001, 0.004, 0.003), 0.016)
    dismay = pull(spots, (corner, height, lips), (0.001, -0.0055, -0.001), 0.014)
    # Les sourcils : leur bout intérieur remonte.
    dismay += pull(spots, (eye_side - 0.016, eye_height + 0.02, lips), (-0.002, 0.005, 0), 0.013)
    front_only = ramp((spots[:, 2] - lips + 0.06) / 0.04) * skin
    targets = {'blink': blink, 'joy': joy * front_only[:, None], 'dismay': dismay * front_only[:, None]}

    # Les cils sont des bandes transparentes, rangées avec les cheveux : ils suivent la paupière.
    lashes = {}
    for part in parts:
        if data['materials'][part['material']]['name'] != 'Hair':
            continue
        hair = read(part['attributes']['POSITION']).astype(float)
        gaps = np.linalg.norm(hair[:, None] - spots[None], axis=2)
        gaps[:, ~skin] = np.inf
        near = gaps.min(1) < 0.006
        move = blink[gaps.argmin(1)] * near[:, None]
        if np.abs(move).max() > 0.001:
            lashes = {'part': part, 'moves': [move, np.zeros_like(hair), np.zeros_like(hair)]}
            print(f'{name} : {(np.abs(move).max(1) > 0.001).sum()} sommets de cils')

    # À part du corps : seule la tête paie le prix des déformations.
    parts.remove(face)
    face['attributes'].update(JOINTS_0=out.accessor(joints, 'VEC4', 34962), WEIGHTS_0=out.accessor(weights, 'VEC4', 34962, normalized=True))
    moving = [(face, targets.values())]
    if lashes:
        parts.remove(lashes['part'])
        moving.append((lashes['part'], lashes['moves']))
    for part, moves in moving:
        part['targets'] = [{'POSITION': out.accessor(move.astype(np.float32), 'VEC3', 34962, bounds=True)} for move in moves]
    data['meshes'].append({'name': f'{name}-face', 'primitives': [part for part, _ in moving], 'weights': [0] * len(targets), 'extras': {'targetNames': list(targets)}})
    data['scenes'][0]['nodes'].append(len(data['nodes']))
    data['nodes'].append({'name': f'{name}-face', 'mesh': 1, 'skin': 0})
    out.save(path)
    print(f'{name} : {os.path.getsize(path) // 1024} Ko')


for name in sys.argv[1:] or MOUTHS:
    animate(name)
