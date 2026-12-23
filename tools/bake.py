"""Calcule d'avance la lumière des murs, des plafonds et des sols d'un lieu. Voir tools/README.md.

blender -b --factory-startup -P tools/bake.py -- bake <decor.json> <dossier> [côté] [échantillons] [threads]
blender -b --factory-startup -P tools/bake.py -- furniture <decor.json> <dossier> [échantillons] [threads]
blender -b --factory-startup -P tools/bake.py -- mix <decor.json> <dossier>

`furniture` ne recalcule que les meubles, quand ni les murs ni les lampes n'ont changé. `bake` calcule chaque groupe de lumières à part, et `mix` les dose : régler l'ambiance ne demande pas de tout recalculer.
"""
import base64
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils.kdtree import KDTree

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
# Le plafonnier de `scene.ts`.
SUN = (-0.12, -1, 0.14)
# Écart entre deux faces, en pixels : la compression bave un peu, elle ne doit pas atteindre la voisine.
GAP = 8
# Images à plat, dont les seuls sommets sont dans l'ombre de leur cadre : elles gardent l'éclairage simple.
PICTURES = ('decor-board', 'decor-posters')
SMALLEST = 3
BRIGHTEST = 2.5
# Ce qu'on peut voir de la pièce : les faces qui lui tournent le dos ne prennent pas de place.
SEEN = [(x, y, z) for x in (-5.5, 5.5) for y in (0, 3.4) for z in (-10, 6.9)]

# Dose de chaque groupe. `sun` et `direct` : intensité et couleur linéaire du plafonnier de `realism.ts`.
# Les autres multiplient la lumière que l'objet montre à l'écran. `fill` vient d'un plafond invisible en jeu.
MIXES = {
    'room': {
        'sun': [2.6, 2.32, 2.03], 'direct': [2.6, 2.32, 2.03], 'fill': [0.62, 0.62, 0.65],
        'light-#ffbf85': [9, 10, 12], 'light-#ffa765': [7, 9, 13], 'light-#ff5a7d': [2.5, 2.5, 2.5], 'screens': [1, 1, 1],
    },
    'hallway': {
        'sun': [2.2, 2.0, 1.77], 'direct': [2.2, 2.0, 1.77], 'fill': [0, 0, 0],
        'light-#f7f9ff': [6.5, 6.3, 6], 'light-#ffe6cf': [2.5, 2.5, 2.5], 'light-#35e0a0': [1, 1, 1], 'light-#ffb45e': [7, 7, 7],
    },
}


def values(text, kind, width):
    return np.frombuffer(base64.b64decode(text), kind).reshape(-1, width)


def to_blender(points):
    """Babylon a l'axe vertical en y et un repère gauche ; échanger y et z donne le repère droit de Blender."""
    return points[:, [0, 2, 1]]


class Decor:
    def __init__(self, path):
        with open(path) as file:
            data = json.load(file)
        self.venue = data['venue']
        self.meshes = [mesh for mesh in data['meshes'] if mesh['name'] != 'sky']
        for mesh in self.meshes:
            mesh['positions'] = values(mesh['positions'], np.float32, 3)
            mesh['normals'] = values(mesh['normals'], np.float32, 3)
            mesh['uvs'] = values(mesh['uvs'], np.float32, 2)
            mesh['colors'] = values(mesh['colors'], np.float32, 4)
            mesh['indices'] = values(mesh['indices'], np.uint32, 3)
        self.targets = [mesh for mesh in self.meshes if mesh['faces']]
        # Les meubles sont calculés sommet par sommet : ils n'ont pas de place dans l'image.
        self.furniture = [mesh for mesh in self.meshes if not mesh['faces'] and max(mesh['glow']) == 0 and mesh['name'] not in PICTURES]


def layout(decor, size):
    """Range les faces visibles dans l'image. Renvoie, par objet, `[x, y, largeur, hauteur, coins…]` ou rien."""
    seen = np.array(SEEN, float)
    pieces = []
    for mesh in decor.targets:
        for i, face in enumerate(mesh['faces']):
            points = mesh['positions'][face['first']:face['first'] + face['count']]
            if len(mesh['faces']) == 1:
                span = points.max(0) - points.min(0)
                pieces.append((mesh['name'], i, span[0], span[2]))
                continue
            side = math.isqrt(face['count'])
            across, along = points[side - 1] - points[0], points[-side] - points[0]
            normal = mesh['normals'][face['first'] + side * (side // 2) + side // 2]
            if ((seen - points.mean(0)) @ normal).max() < 0.02:
                continue
            pieces.append((mesh['name'], i, np.linalg.norm(across), np.linalg.norm(along)))

    def pack(density):
        sizes = [(max(SMALLEST, round(w * density)), max(SMALLEST, round(h * density))) for _, _, w, h in pieces]
        places, x, y, shelf = {}, GAP // 2, GAP // 2, 0
        for k in sorted(range(len(pieces)), key=lambda k: (-sizes[k][1], -sizes[k][0], k)):
            w, h = sizes[k]
            if x + w + GAP // 2 > size:
                x, y, shelf = GAP // 2, y + shelf + GAP, 0
            if x + w + GAP // 2 > size or y + h + GAP // 2 > size:
                return None
            places[k] = (x, y, w, h)
            x, shelf = x + w + GAP, max(shelf, h)
        return places

    density = 200.0
    while not (places := pack(density)):
        density *= 0.985
    plan = {mesh['name']: [None] * len(mesh['faces']) for mesh in decor.targets}
    for k, place in places.items():
        name, i, _, _ = pieces[k]
        corners = next(mesh for mesh in decor.targets if mesh['name'] == name)['faces'][i]['corners']
        plan[name][i] = [*place, *(round(c) for c in corners)]
    print(f'{decor.venue} : {len(places)} faces, {density:.0f} pixels par mètre')
    return plan


def light_uvs(mesh, plan, size):
    """Le même calcul que `lightCoordinates`, dans `baked.ts`."""
    out = np.zeros((len(mesh['positions']), 2))
    for face, place in zip(mesh['faces'], plan):
        if not place:
            continue
        part = slice(face['first'], face['first'] + face['count'])
        if len(plan) == 1:
            uv = mesh['uvs'][part].astype(float)
        else:
            points = mesh['positions'][part].astype(float)
            side = math.isqrt(face['count'])
            across, along = points[side - 1] - points[0], points[-side] - points[0]
            uv = np.stack([(points - points[0]) @ axis / (axis @ axis) for axis in (across, along)], 1)
        out[part] = (np.array(place[:2]) + 0.5 + uv * (np.array(place[2:4]) - 1)) / size
    return out


def material(mesh, image):
    made = bpy.data.materials.new(mesh['material'])
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    glowing = max(mesh['glow']) > 0
    shader = nodes.new('ShaderNodeEmission' if glowing else 'ShaderNodeBsdfDiffuse')
    # Le métal renvoie autant de lumière qu'une peinture grise.
    level = np.array(mesh['glow'] if glowing else mesh['albedo']) * (0.7 if mesh['metallic'] else 1)
    tint = nodes.new('ShaderNodeVectorMath')
    tint.operation = 'MULTIPLY'
    tint.inputs[1].default_value = tuple(level)
    if len(mesh['colors']) and not glowing:
        colors = nodes.new('ShaderNodeAttribute')
        colors.attribute_name = 'tint'
        links.new(colors.outputs['Vector'], tint.inputs[0])
    else:
        tint.inputs[0].default_value = (1, 1, 1)
    links.new(tint.outputs[0], shader.inputs['Color'])
    links.new(shader.outputs[0], out.inputs['Surface'])
    if image and mesh['faces']:
        target = nodes.new('ShaderNodeTexImage')
        target.image = image
        nodes.active = target
    return made, shader if glowing else None


def add(mesh, image=None, uvs=None):
    data = bpy.data.meshes.new(mesh['name'])
    spots = mesh['positions']
    if mesh.get('soft'):
        # Un pot ou un tissu a deux faces au même endroit : écartées, elles ne se font plus d'ombre.
        spots = spots + 0.0006 * mesh['normals']
    points, triangles = to_blender(spots), mesh['indices'].astype(int)
    # Les triangles doivent regarder du même côté que les normales du jeu, sinon c'est l'intérieur des murs qui serait éclairé.
    corners = points[triangles]
    facing = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    away = np.einsum('ij,ij->i', facing, to_blender(mesh['normals'])[triangles].sum(1)) < 0
    triangles[away] = triangles[away][:, ::-1]
    data.from_pydata(points.tolist(), [], triangles.tolist())
    if len(mesh['colors']):
        tint = data.attributes.new('tint', 'FLOAT_VECTOR', 'POINT')
        tint.data.foreach_set('vector', mesh['colors'][:, :3].astype(np.float32).ravel())
    if uvs is not None:
        layer = data.uv_layers.new(name='light')
        loops = np.empty(len(data.loops), int)
        data.loops.foreach_get('vertex_index', loops)
        layer.data.foreach_set('uv', uvs[loops].astype(np.float32).ravel())
    if mesh.get('soft'):
        data.shade_smooth()
        data.color_attributes.active_color = data.color_attributes.new('baked', 'FLOAT_COLOR', 'POINT')
    made, shader = material(mesh, image)
    data.materials.append(made)
    thing = bpy.data.objects.new(mesh['name'], data)
    bpy.context.scene.collection.objects.link(thing)
    return thing, shader


def panel(name, corners, albedo, glow=0.0):
    """Plan qui n'existe que pour le calcul, tourné vers la pièce."""
    mesh = dict(name=name, material=name, faces=None, metallic=0, albedo=[albedo] * 3, glow=[glow] * 3, colors=[], uvs=[],
                positions=np.array(corners, np.float32), normals=np.zeros((4, 3), np.float32), indices=np.array([[0, 1, 2], [0, 2, 3]]))
    return add(mesh)


def denoise(pixels):
    """Le débruiteur de Cycles, appliqué à l'image calculée."""
    size = pixels.shape[0]
    scene = bpy.data.scenes.new('denoise')
    image = bpy.data.images.new('noisy', size, size, float_buffer=True, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.dstack([pixels, np.ones((size, size))]).astype(np.float32).ravel())
    tree = bpy.data.node_groups.new('denoise', 'CompositorNodeTree')
    tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    source, clean, out = (tree.nodes.new(kind) for kind in ('CompositorNodeImage', 'CompositorNodeDenoise', 'NodeGroupOutput'))
    source.image = image
    tree.links.new(source.outputs['Image'], clean.inputs['Image'])
    tree.links.new(clean.outputs['Image'], out.inputs[0])
    scene.compositing_node_group = tree
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'Raw'
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    scene.camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    scene.collection.objects.link(scene.camera)
    path = scene.render.filepath = os.path.join(bpy.app.tempdir, 'clean.exr')
    bpy.ops.render.render(write_still=True, scene=scene.name)
    result = bpy.data.images.load(path)
    result.colorspace_settings.name = 'Non-Color'
    flat = np.empty(size * size * result.channels, np.float32)
    result.pixels.foreach_get(flat)
    for trash in (image, result):
        bpy.data.images.remove(trash)
    bpy.data.scenes.remove(scene)
    return flat.reshape(size, size, -1)[..., :3]


def bake(decor, folder, size, samples, threads, only_furniture=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.diffuse_bounces = scene.cycles.max_bounces = 8
    scene.cycles.sample_clamp_indirect = 12
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = threads
    scene.render.bake.margin = GAP // 2
    scene.render.bake.margin_type = 'EXTEND'
    scene.world = bpy.data.worlds.new('dark')
    image = bpy.data.images.new('light', size, size, float_buffer=True, alpha=False)
    image.colorspace_settings.name = 'Non-Color'

    plan = layout(decor, size)
    for mesh in decor.furniture:
        mesh['soft'] = True
    furniture = []
    targets, glows = [], {}
    for mesh in decor.meshes:
        uvs = light_uvs(mesh, plan[mesh['name']], size) if mesh['faces'] else None
        thing, glow = add(mesh, image, uvs)
        if mesh['faces']:
            targets.append(thing)
        if mesh.get('soft'):
            furniture.append((mesh['name'], thing))
        if glow:
            glows[mesh['material']] = glow
    walls = [thing for thing in targets if len(plan[thing.name]) > 1]
    # Le jeu laisse la pièce ouverte vers la caméra, et le bureau sans plafond : la lumière s'y perdrait.
    near = panel('near', [(-5.8, 0, -10), (5.8, 0, -10), (5.8, 8, -10), (-5.8, 8, -10)], 0.5)[0]
    roof = [near]
    if decor.venue == 'room':
        lid, glows['fill'] = panel('lid', [(-5.8, 7.9, -10), (5.8, 7.9, -10), (5.8, 7.9, 5.3), (-5.8, 7.9, 5.3)], 0, 1.0)
        roof.append(lid)

    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy = 0
    sun.cycles.use_multiple_importance_sampling = False
    lamp = bpy.data.objects.new('sun', sun)
    scene.collection.objects.link(lamp)
    direction = bpy.context.scene.objects['sun'].location.copy()
    direction[:] = (SUN[0], SUN[2], SUN[1])
    lamp.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

    def run(name, things, passes):
        image.pixels.foreach_set(np.zeros(size * size * 4, np.float32))
        for thing in scene.objects:
            thing.select_set(thing in things)
        bpy.context.view_layer.objects.active = things[0]
        bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, margin=GAP // 2, margin_type='EXTEND', use_clear=False)
        flat = np.empty(size * size * 4, np.float32)
        image.pixels.foreach_get(flat)
        np.save(os.path.join(folder, f'{decor.venue}-{name}.npy'), denoise(flat.reshape(size, size, 4)[..., :3]))
        print(f'{decor.venue} : {name} calculé', flush=True)

    def run_furniture(name, passes):
        """La même lumière, reçue par les sommets des meubles. Sans débruiteur, il faut plus d'échantillons."""
        scene.render.bake.target = 'VERTEX_COLORS'
        scene.cycles.samples = 4 * samples
        parts = []
        for _, thing in furniture:
            for other in scene.objects:
                other.select_set(other == thing)
            bpy.context.view_layer.objects.active = thing
            bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, target='VERTEX_COLORS', use_clear=True)
            flat = np.empty(len(thing.data.vertices) * 4, np.float32)
            thing.data.attributes['baked'].data.foreach_get('color', flat)
            parts.append(flat.reshape(-1, 4)[:, :3])
        scene.render.bake.target = 'IMAGE_TEXTURES'
        scene.cycles.samples = samples
        np.save(os.path.join(folder, f'{decor.venue}-furniture-{name}.npy'), np.concatenate(parts))
        print(f'{decor.venue} : {name} calculé pour les meubles', flush=True)

    for glow in glows.values():
        glow.inputs['Strength'].default_value = 0
    for name, glow in glows.items():
        glow.inputs['Strength'].default_value = 1
        if not only_furniture:
            run(name, targets, {'DIRECT', 'INDIRECT'})
        run_furniture(name, {'DIRECT', 'INDIRECT'})
        glow.inputs['Strength'].default_value = 0
    # Comme dans le jeu, ni les murs ni les plafonds n'arrêtent le plafonnier.
    for thing in walls + roof:
        thing.visible_shadow = False
    sun.energy = 1
    sun.angle = 0
    # Les meubles aussi le reçoivent en direct dans le jeu, avec l'ombre des joueurs.
    run_furniture('sun', {'INDIRECT'})
    if only_furniture:
        return
    run('sun', targets, {'INDIRECT'})
    # Les sols le reçoivent en direct dans le jeu. Sur les murs, il est calculé ici, avec des ombres douces.
    sun.angle = math.radians(12)
    run('direct', walls, {'DIRECT'})
    with open(os.path.join(folder, f'{decor.venue}-plan.json'), 'w') as file:
        json.dump({'size': size, 'meshes': plan}, file)


def settle(mesh, light, reach=0.1):
    """Débruite la lumière d'un meuble : chaque sommet prend la moyenne de ses voisins tournés du même côté."""
    points, normals = mesh['positions'].astype(float), mesh['normals'].astype(float)
    tree = KDTree(len(points))
    for i, point in enumerate(points):
        tree.insert(point, i)
    tree.balance()
    # Les sommets superposés, nombreux aux arêtes, ne sont calculés qu'une fois.
    keys, first, back = np.unique(np.c_[points, normals].round(3), axis=0, return_index=True, return_inverse=True)
    out = np.empty((len(first), 3))
    for k, i in enumerate(first):
        found = tree.find_range(points[i], 2 * reach)
        near = np.array([j for _, j, _ in found])
        gaps = np.array([gap for _, _, gap in found])
        share = np.exp(-(gaps / reach) ** 2) * np.clip((normals[near] @ normals[i] - 0.85) / 0.15, 0, 1)
        out[k] = share @ light[near] / share.sum() if share.sum() > 0 else light[i]
    return out[back.ravel()]


def furniture_light(decor, folder):
    """Écrit la lumière des meubles, trois octets par sommet, et renvoie la part de chacun."""
    total = 0
    for name, dose in MIXES[decor.venue].items():
        path = os.path.join(folder, f'{decor.venue}-furniture-{name}.npy')
        if any(dose) and os.path.exists(path):
            total = total + np.load(path) * dose
    first = 0
    for mesh in decor.furniture:
        part = slice(first, first + len(mesh['positions']))
        total[part] = settle(mesh, total[part])
        first = part.stop
    scale = min(BRIGHTEST, float(np.percentile(total, 99.5)))
    encoded = (np.clip(total / scale, 0, 1) ** (1 / 2.2) * 255).round().astype(np.uint8)
    encoded.tofile(os.path.join(ROOT, 'src/assets/light', f'{decor.venue}-furniture.bin'))
    meshes, first = {}, 0
    for mesh in decor.furniture:
        count = len(mesh['positions'])
        meshes[mesh['name']] = {'first': first, 'count': count, 'center': (mesh['positions'].astype(float).mean(0) * 100).round(3).tolist()}
        first += count
    print(f'{decor.venue} : {first} sommets de meubles, blanc à {scale:.2f}, moyenne {total.mean():.3f}')
    return {'scale': round(scale, 4), 'meshes': meshes}


def mix(decor, folder):
    sheet = os.path.join(ROOT, 'src/assets/light', f'{decor.venue}.json')
    if not os.path.exists(os.path.join(folder, f'{decor.venue}-plan.json')):
        # Seuls les meubles ont été recalculés : l'image des murs reste.
        with open(sheet) as file:
            light = json.load(file)
        light['furniture'] = furniture_light(decor, folder)
        with open(sheet, 'w') as file:
            json.dump(light, file, separators=(',', ':'))
            file.write('\n')
        return
    with open(os.path.join(folder, f'{decor.venue}-plan.json')) as file:
        plan = json.load(file)
    size = plan['size']
    total = np.zeros((size, size, 3))
    used = np.zeros((size, size), bool)
    for places in plan['meshes'].values():
        for place in filter(None, places):
            x, y, w, h = place[:4]
            used[y:y + h, x:x + w] = True
    for name, dose in MIXES[decor.venue].items():
        path = os.path.join(folder, f'{decor.venue}-{name}.npy')
        if any(dose) and os.path.exists(path):
            part = np.load(path) * dose
            total += part
            print(f'{decor.venue} {name} : {part[used].mean():.3f}')
    # Au-delà, tout est blanc à l'écran ; garder ces écarts ferait des paliers dans les tons moyens.
    scale = min(BRIGHTEST, float(np.percentile(total[used], 99.9)))
    # Même courbe que `toLinearSpace` dans Babylon : les ombres gardent leurs nuances.
    encoded = np.clip(total / scale, 0, 1) ** (1 / 2.2)
    out = os.path.join(ROOT, 'src/assets/light')
    os.makedirs(out, exist_ok=True)
    image = bpy.data.images.new('out', size, size, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.dstack([encoded, np.ones((size, size))]).astype(np.float32).ravel())
    image.file_format = 'WEBP'
    image.filepath_raw = os.path.join(out, f'{decor.venue}.webp')
    image.save(quality=92)
    with open(os.path.join(out, f'{decor.venue}.json'), 'w') as file:
        json.dump({'size': size, 'scale': round(scale, 4), 'meshes': plan['meshes'], 'furniture': furniture_light(decor, folder)}, file, separators=(',', ':'))
        file.write('\n')
    print(f'{decor.venue} : {os.path.getsize(image.filepath_raw) // 1024} Ko, blanc à {scale:.2f}')


if __name__ == '__main__':
    step, path, folder, *options = sys.argv[sys.argv.index('--') + 1:]
    if step == 'bake':
        size, samples, threads = (int(value) for value in (options + ['2048', '256', '8'][len(options):]))
        bake(Decor(path), folder, size, samples, threads)
    elif step == 'furniture':
        samples, threads = (int(value) for value in (options + ['256', '8'][len(options):]))
        bake(Decor(path), folder, 2048, samples, threads, only_furniture=True)
    else:
        mix(Decor(path), folder)
