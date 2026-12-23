"""
Convertit des avatars Microsoft Rocketbox en personnages du jeu.

    blender -b --factory-startup -P tools/characters.py -- <dossier des avatars> [nom...]

Le dossier contient, par avatar, le FBX (`Export/`) et les images (`Textures/`) de
https://github.com/microsoft/Microsoft-Rocketbox, réunis dans un sous-dossier à son nom.
Tous les avatars d'un même sexe partagent leur squelette. Il est réorganisé et renommé
comme celui d'`animations.glb`, qui sert donc à tout le monde.
"""
import glob
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import gltf  # noqa: E402

ASSETS = os.path.join(HERE, '../src/assets/characters')


def both(*path):
    """Une mèche de côté et son symétrique."""
    return {'Left': path, 'Right': [(-x, y, z) for x, y, z in path]}


# `shirt` : la couleur du joueur dans `SHIRTS`. `tops` : les pièces du haut dans la texture du corps, de la plus grande à la plus petite.
# `hair` : les mèches souples, de la racine à la pointe, en mètres. `hem` : longueur du bas de vêtement qui flotte.
# `plain` : zone de la texture dont on efface le motif (gauche, bas, droite, haut). `strength` : contraste gardé des plis.
CAST = {
    'orange': dict(avatar='Male_Adult_06', shirt='#e4572e', tops=[2, 4, 6], hem=0.17,
                   hair={'Back': [(0, 1.7, -0.07), (0, 1.55, -0.1)], **both((0.09, 1.7, 0), (0.085, 1.56, -0.03))}),
    'yellow': dict(avatar='Business_Female_01', shirt='#f2b134', tops=[5, 6, 7, 10, 11, 12, 13, 16, 17, 24, 25, 30, 31], strength=0.5, hem=0.2,
                   hair={'Back': [(0, 1.66, -0.12), (0, 1.51, -0.15)], **both((0.095, 1.64, -0.02), (0.08, 1.52, -0.08))}),
    'teal': dict(avatar='Male_Adult_09', shirt='#2fa38b', tops=[2, 7, 8], strength=0.6, plain=[(0.42, 0.3, 0.64, 0.47), (0.53, 0.15, 0.64, 0.2)], hem=0.17,
                 hair={'Back': [(0, 1.575, -0.12), (0.005, 1.51, -0.145), (0.005, 1.43, -0.138)]}),
    'violet': dict(avatar='Female_Adult_03', shirt='#8a63c9', tops=[4, 7, 13, 17, 18, 19, 21, 22, 25, 29, 30, 33, 35], hem=0.2,
                   hair={'Back': [(0, 1.54, -0.14), (0.015, 1.44, -0.165), (0.03, 1.32, -0.17)], **both((0.085, 1.57, -0.03), (0.09, 1.49, -0.05), (0.09, 1.41, -0.08))}),
    'white': dict(avatar='Male_Adult_12', shirt='#d9e2ec', tops=[2, 5, 6, 9, 13, 14], strength=0.7, hem=0.14),
    'blue': dict(avatar='Male_Adult_08', shirt='#3d6fd1', tops=[2, 5, 8, 9, 10, 11, 15, 16], hem=0.17),
}

BONES = {'Body': 'Pelvis', 'Abdomen': 'Spine', 'Torso': 'Spine1', 'Chest': 'Spine2', 'Neck': 'Neck', 'Head': 'Head'}
for side in 'LR':
    BONES.update({f'Shoulder.{side}': f'{side} Clavicle', f'UpperArm.{side}': f'{side} UpperArm', f'LowerArm.{side}': f'{side} Forearm', f'Wrist.{side}': f'{side} Hand',
                  f'UpperLeg.{side}': f'{side} Thigh', f'LowerLeg.{side}': f'{side} Calf', f'Foot.{side}': f'{side} Foot', f'Toe.{side}': f'{side} Toe0'})
    for finger, joints in enumerate((('Thumb', 1), ('Index', 2), ('Middle', 2), ('Ring', 2), ('Pinky', 2))):
        for i, end in enumerate(('', '1', '2')):
            BONES[f'{joints[0]}{joints[1] + i}.{side}'] = f'{side} Finger{finger}{end}'

# De l'axe vertical de Blender (z) à celui du glTF (y).
UP = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)


def luminance(pixels):
    return pixels @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def load(path, size):
    image = bpy.data.images.load(path)
    image.colorspace_settings.name = 'Non-Color'
    image.scale(size, size)
    pixels = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(size, size, 4)


def webp(pixels, quality, alpha=False):
    """Les octets d'une image WebP."""
    size = pixels.shape[0]
    image = bpy.data.images.new('out', size, size, alpha=alpha)
    image.colorspace_settings.name = 'Non-Color'
    image.alpha_mode = 'CHANNEL_PACKED'
    out = np.ones((size, size, 4), np.float32)
    out[..., :pixels.shape[2]] = np.clip(pixels, 0, 1)
    image.pixels.foreach_set(out.ravel())
    image.file_format = 'WEBP'
    image.filepath_raw = path = os.path.join(bpy.app.tempdir, 'out.webp')
    image.save(quality=quality)
    bpy.data.images.remove(image)
    with open(path, 'rb') as file:
        return file.read()


class Avatar:
    """Le maillage et le squelette d'un FBX, dans les axes du glTF."""

    def __init__(self, folder):
        self.folder = folder
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.fbx(filepath=glob.glob(f'{folder}/*.fbx')[0])
        armature = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
        body = next(o for o in bpy.data.objects if o.type == 'MESH')
        self.bones = {}
        for bone in armature.data.bones:
            world = armature.matrix_world @ bone.matrix_local
            self.bones[bone.name.removeprefix('Bip01 ')] = (UP @ np.array(world.to_quaternion().to_matrix()), UP @ np.array(world.translation))

        mesh = body.data
        mesh.calc_loop_triangles()
        count = len(mesh.loops)
        place = np.array(body.matrix_world)
        spots = np.empty(len(mesh.vertices) * 3, np.float32)
        mesh.vertices.foreach_get('co', spots)
        self.positions = (spots.reshape(-1, 3) @ place[:3, :3].T + place[:3, 3]) @ UP.T
        normals = np.empty(count * 3, np.float32)
        mesh.corner_normals.foreach_get('vector', normals)
        normals = normals.reshape(-1, 3) @ np.linalg.inv(place[:3, :3]) @ UP.T
        self.normals = normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
        uvs = np.empty(count * 2, np.float32)
        mesh.uv_layers[0].data.foreach_get('uv', uvs)
        self.uvs = uvs.reshape(-1, 2)
        self.vertex = np.empty(count, np.int32)
        mesh.loops.foreach_get('vertex_index', self.vertex)
        self.triangles = np.array([t.loops[:] for t in mesh.loop_triangles])
        self.parts = np.array([mesh.materials[t.material_index].name.split('_')[-1] for t in mesh.loop_triangles])
        self.groups = [group.name.removeprefix('Bip01 ') for group in body.vertex_groups]
        self.influences = [[(self.groups[g.group], g.weight) for g in v.groups] for v in mesh.vertices]

    def texture(self, name, size):
        return load(glob.glob(f'{self.folder}/*_{name}.tga')[0], size)

    def islands(self):
        """Les pièces cousues de la texture du corps, de la plus grande à la plus petite."""
        triangles = self.triangles[self.parts == 'body']
        parent = {}

        def find(a):
            parent.setdefault(a, a)
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a

        corner = lambda loop: (self.vertex[loop], *np.round(self.uvs[loop].astype(float), 4))
        for triangle in triangles:
            a, b, c = (find(corner(loop)) for loop in triangle)
            parent[find(a)] = find(b)
            parent[find(b)] = find(c)
        pieces = {}
        for triangle in triangles:
            pieces.setdefault(find(corner(triangle[0])), []).append(triangle)
        return sorted(pieces.values(), key=lambda piece: -len(piece))


def paint_mask(uvs, pieces, size):
    """Le numéro de la pièce sous chaque pixel, étendu dans les marges, ou -1."""
    mask = np.full((size, size), -1, np.int16)
    for number, piece in enumerate(pieces):
        for triangle in piece:
            p = uvs[triangle] * size
            low = np.maximum(np.floor(p.min(0)).astype(int), 0)
            high = np.minimum(np.ceil(p.max(0)).astype(int) + 1, size)
            area = (p[1] - p[0])[0] * (p[2] - p[0])[1] - (p[2] - p[0])[0] * (p[1] - p[0])[1]
            if (high <= low).any() or abs(area) < 1e-9:
                continue
            x, y = np.meshgrid(np.arange(low[0], high[0]) + 0.5, np.arange(low[1], high[1]) + 0.5)
            a = ((p[1][0] - x) * (p[2][1] - y) - (p[2][0] - x) * (p[1][1] - y)) / area
            b = ((p[2][0] - x) * (p[0][1] - y) - (p[0][0] - x) * (p[2][1] - y)) / area
            inside = (a > -0.01) & (b > -0.01) & (a + b < 1.01)
            mask[low[1]:high[1], low[0]:high[0]][inside] = number
    for _ in range(size // 90):
        for axis in (0, 1):
            for shift in (1, -1):
                near = np.roll(mask, shift, axis)
                mask = np.where(mask < 0, near, mask)
    return mask


def smoothed(values, radius):
    size = values.shape[0]
    y, x = np.fft.fftfreq(size)[:, None], np.fft.rfftfreq(size)[None]
    return np.fft.irfft2(np.fft.rfft2(values) * np.exp(-2 * (np.pi * radius) ** 2 * (x * x + y * y)), s=values.shape)


def dye(color, mask, shirt, tops, strength=1.0, plain=()):
    """Teint les pièces du haut, en gardant l'ombre des plis et la trame du tissu."""
    size = len(mask)
    chosen = np.isin(mask, tops)
    shade = luminance(color)
    base = np.median(shade[chosen])
    # Sous un motif effacé, la trame du tissu vient d'un peu plus bas.
    weave = np.roll(shade - smoothed(shade, size / 100), round(0.18 * size), 0)
    soft = smoothed(np.where(chosen, shade, base), size / 24)
    for left, bottom, right, top in plain:
        area = np.s_[round(bottom * size):round(top * size), round(left * size):round(right * size)]
        shade[area] = np.minimum(soft[area], base) + (weave if bottom > 0.2 else np.roll(weave, round(-0.28 * size), 0))[area]
    folds = np.clip(1 + strength * (shade / base - 1), 0.35, 1.45)
    target = np.array([int(shirt[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)
    dyed = color.copy()
    dyed[chosen] = np.clip(target * folds[chosen][:, None], 0, 1)
    return dyed


def skeleton(avatar, reference, order, woman):
    """Les articulations du jeu, placées sur les os de l'avatar. `woman` : les os du squelette de référence."""
    pose = {}
    for name, _ in order:
        spin, place = reference[name]
        bone = BONES.get(name) or (f'{name[9]} Calf' if name.endswith('_end') else None)
        if bone:
            from_spin, from_place = woman[bone]
            to_spin, to_place = avatar.bones[bone]
            change = to_spin @ from_spin.T
            place = to_place + change @ (place - from_place)
            spin = change @ spin
            if name.endswith('_end'):
                place = avatar.bones[f'{name[9]} Foot'][1]
        pose[name] = (spin, place)
    return pose


def ramp(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def soften_hair(avatar, chains, head_color):
    """Pour chaque os de mèche : son nom, sa racine, sa pointe et sa part de chaque sommet."""
    # Les cheveux : les bandes transparentes, et ce qui est sombre sur la tête, hors du visage.
    hairy = np.zeros(len(avatar.positions), bool)
    hairy[avatar.vertex[avatar.triangles[avatar.parts == 'opacity']]] = True
    loops = avatar.triangles[avatar.parts == 'head'].ravel()
    size = len(head_color)
    x, y = (np.clip(avatar.uvs[loops] % 1 * size, 0, size - 1).astype(int)).T
    dark = luminance(head_color)[y, x] < 0.16
    behind = avatar.positions[avatar.vertex[loops]][:, 2] < avatar.bones['Head'][1][2] - 0.04
    hairy[avatar.vertex[loops[dark & behind]]] = True

    spots = avatar.positions
    gaps, along = {}, {}
    for label, path in chains.items():
        path = np.array(path, float)
        best, where = np.full(len(spots), np.inf), np.zeros(len(spots))
        for i, (start, end) in enumerate(zip(path, path[1:])):
            t = np.clip((spots - start) @ (end - start) / ((end - start) @ (end - start)), 0, 1)
            gap = np.linalg.norm(spots - start - t[:, None] * (end - start), axis=1)
            where, best = np.where(gap < best, i + t, where), np.minimum(gap, best)
        gaps[label], along[label] = best, where
    pull = {label: np.exp(-(gap / 0.035) ** 2) + 1e-9 for label, gap in gaps.items()}
    total = sum(pull.values())
    bones = []
    for label, path in chains.items():
        share = hairy * (gaps[label] < 0.1) * pull[label] / total
        for i in range(len(path) - 1):
            # Le premier os prend la main peu à peu depuis la racine, le suivant autour de leur jonction.
            weight = ramp(along[label] / 0.6) if i == 0 else ramp((along[label] - i) / 0.5 + 0.5)
            if i + 2 < len(path):
                weight = weight * (1 - ramp((along[label] - i - 1) / 0.5 + 0.5))
            bones.append((f'Hair.{label}.{i}', 'Head' if i == 0 else f'Hair.{label}.{i - 1}', path[i], path[i + 1], share * weight))
    return bones


HEM_BONES = 8


def soften_hem(avatar, pieces, length):
    """Une couronne d'os autour du bas du vêtement, pendus au bassin."""
    cloth = np.zeros(len(avatar.positions), bool)
    for piece in pieces:
        cloth[avatar.vertex[np.array(piece).ravel()]] = True
    spots = avatar.positions
    cloth &= np.abs(spots[:, 0]) < 0.23
    low = spots[cloth][:, 1].min()
    high = low + length
    cloth &= spots[:, 1] < high

    def ring(y):
        near = spots[cloth & (np.abs(spots[:, 1] - y) < 0.06)]
        middle = (near[:, 2].min() + near[:, 2].max()) / 2
        return middle, np.abs(near[:, 0]).max(), near[:, 2].max() - middle

    (top, wide, deep), (bottom, wide_low, deep_low) = ring(high), ring(low)
    turns = np.arctan2(spots[:, 0] / wide_low, (spots[:, 2] - bottom) / deep_low) / (2 * np.pi) * HEM_BONES % HEM_BONES
    drop = 0.85 * ramp((high - spots[:, 1]) / (0.6 * length)) * cloth
    bones = []
    for i in range(HEM_BONES):
        angle = 2 * np.pi * i / HEM_BONES
        gap = np.abs((turns - i + HEM_BONES / 2) % HEM_BONES - HEM_BONES / 2)
        root = (wide * np.sin(angle), high, top + deep * np.cos(angle))
        tip = (wide_low * np.sin(angle), low, bottom + deep_low * np.cos(angle))
        bones.append((f'Hem.{i}.0', 'Body', root, tip, drop * np.clip(1 - gap, 0, 1)))
    return bones


def build(name, plan, source, reference, order, woman):
    avatar = Avatar(os.path.join(source, plan['avatar']))
    pose = skeleton(avatar, reference, order, woman)
    names = [joint for joint, _ in order]
    index = {joint: i for i, joint in enumerate(names)}

    # Poids : les os du visage suivent la tête.
    joint_of = {bone: joint for joint, bone in BONES.items()}
    weights = np.zeros((len(avatar.positions), len(names)))
    for vertex, influences in enumerate(avatar.influences):
        for bone, weight in influences:
            weights[vertex, index[joint_of.get(bone, 'Head')]] += weight

    # Les os souples s'ajoutent au squelette, que `springs.ts` anime. Un nœud `.end` marque leur pointe.
    islands = avatar.islands()
    soft = soften_hair(avatar, plan.get('hair', {}), avatar.texture('head_color', 1024)[..., :3])
    soft += soften_hem(avatar, [islands[i] for i in plan['tops']], plan['hem'])
    order = list(order)
    for bone, parent, root, _, _ in soft:
        pose[bone] = (np.eye(3), np.array(root, float))
        order.append((bone, parent))
    names = [joint for joint, _ in order]
    share = np.stack([bone[4] for bone in soft], 1)
    weights = np.concatenate([weights * (1 - share.sum(1, keepdims=True)), share], 1)
    parents = {parent for _, parent, *_ in soft}
    for bone, _, _, tip, _ in soft:
        if bone not in parents:
            pose[f'{bone[:-2]}.end'] = (np.eye(3), np.array(tip, float))
            order.append((f'{bone[:-2]}.end', bone))
    index = {joint: i for i, (joint, _) in enumerate(order)}

    out = gltf.Writer()
    nodes = []
    for joint, parent in order:
        spin, place = pose[joint]
        if parent:
            up_spin, up_place = pose[parent]
            spin, place = up_spin.T @ spin, up_spin.T @ (place - up_place)
        nodes.append({'name': joint, 'rotation': gltf.quaternion(spin).round(6).tolist(), 'translation': place.round(5).tolist()})
    for joint, parent in order:
        if parent:
            nodes[index[parent]].setdefault('children', []).append(index[joint])
    inverse = np.zeros((len(names), 4, 4), np.float32)
    for i, joint in enumerate(names):
        spin, place = pose[joint]
        inverse[i, :3, :3], inverse[i, :3, 3], inverse[i, 3, 3] = spin.T, -spin.T @ place, 1
    body = len(nodes)
    nodes.append({'name': name, 'mesh': 0, 'skin': 0})
    out.gltf.update(
        nodes=nodes, scenes=[{'nodes': [0, body]}], extensionsUsed=['EXT_texture_webp'], extensionsRequired=['EXT_texture_webp'],
        skins=[{'joints': list(range(len(names))), 'skeleton': 0, 'inverseBindMatrices': out.accessor(inverse.transpose(0, 2, 1).reshape(-1, 16), 'MAT4')}],
        images=[], textures=[], samplers=[{'magFilter': 9729, 'minFilter': 9987}], materials=[], meshes=[{'name': name, 'primitives': []}])

    def picture(label, pixels, quality, alpha=False):
        out.gltf['images'].append({'name': label, 'mimeType': 'image/webp', 'bufferView': out.view(webp(pixels, quality, alpha))})
        out.gltf['textures'].append({'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': len(out.gltf['images']) - 1}}})
        return {'index': len(out.gltf['textures']) - 1}

    for part in ('body', 'head', 'opacity'):
        chosen = avatar.parts == part
        if not chosen.any():
            continue
        if part == 'opacity':
            material = {'name': 'Hair', 'doubleSided': True, 'alphaMode': 'MASK', 'alphaCutoff': 0.45,
                        'pbrMetallicRoughness': {'baseColorTexture': picture('hair', avatar.texture('opacity_color', 1024), 88, True), 'metallicFactor': 0, 'roughnessFactor': 0.75}}
        else:
            color = avatar.texture(f'{part}_color', 1024)[..., :3]
            if part == 'body':
                mask = paint_mask(avatar.uvs, islands, 1024)
                color = dye(color, mask, plan['shirt'], plan['tops'], plan.get('strength', 1.0), plan.get('plain', ()))
            # La carte spéculaire donne la brillance : ce qui reflète fort est aussi plus lisse.
            shine = luminance(avatar.texture(f'{part}_specular', 512)[..., :3])
            rough = np.clip((0.86 if part == 'body' else 0.7) - 0.5 * shine, 0.42, 1)
            orm = np.stack([np.ones_like(rough), rough, np.zeros_like(rough)], -1)
            material = {'name': part.capitalize(), 'normalTexture': picture(f'{part}_normal', avatar.texture(f'{part}_normal', 1024)[..., :3], 84),
                        'pbrMetallicRoughness': {'baseColorTexture': picture(f'{part}_color', color, 86), 'metallicFactor': 0,
                                                 'metallicRoughnessTexture': picture(f'{part}_orm', orm, 80)}}
        out.gltf['materials'].append(material)

        loops = avatar.triangles[chosen].ravel()
        normals = avatar.normals
        if part == 'opacity':
            # Les mèches sont des bandes plates : éclairées comme un volume autour du crâne, elles se fondent entre elles.
            around = avatar.positions[avatar.vertex] - (pose['Head'][1] + [0, 0.09, 0.02])
            around /= np.linalg.norm(around, axis=1, keepdims=True)
            outward = normals * np.sign((normals * around).sum(1, keepdims=True))
            normals = around * 0.6 + outward * 0.4
            normals /= np.linalg.norm(normals, axis=1, keepdims=True)
        corners = np.concatenate([avatar.vertex[loops][:, None], (normals[loops] * 500).round(), (avatar.uvs[loops] * 8192).round()], 1).astype(np.int32)
        _, first, faces = np.unique(corners, axis=0, return_index=True, return_inverse=True)
        loops = loops[first]
        vertex = avatar.vertex[loops]
        strongest = np.argsort(-weights[vertex], axis=1)[:, :4]
        shares = np.take_along_axis(weights[vertex], strongest, 1)
        shares = (shares / shares.sum(1, keepdims=True) * 255).round().astype(int)
        shares[:, 0] += 255 - shares.sum(1)
        uvs = avatar.uvs[loops] * [1, -1] + [0, 1]
        out.gltf['meshes'][0]['primitives'].append({
            'material': len(out.gltf['materials']) - 1,
            'indices': out.accessor(faces.ravel().astype(np.uint16), 'SCALAR', 34963),
            'attributes': {
                'POSITION': out.accessor(avatar.positions[vertex].astype(np.float32), 'VEC3', 34962, bounds=True),
                'NORMAL': out.accessor(normals[loops].astype(np.float32), 'VEC3', 34962),
                'TEXCOORD_0': out.accessor(uvs.astype(np.float32), 'VEC2', 34962),
                'JOINTS_0': out.accessor(strongest.astype(np.uint8), 'VEC4', 34962),
                'WEIGHTS_0': out.accessor(shares.astype(np.uint8), 'VEC4', 34962, normalized=True),
            }})
    path = os.path.join(ASSETS, f'{name}.glb')
    out.save(path)
    print(f'{name} : {os.path.getsize(path) // 1024} Ko, {len(avatar.triangles)} triangles, {len(names)} articulations')


def main():
    source, *only = sys.argv[sys.argv.index('--') + 1:]
    animations, _ = gltf.read(os.path.join(ASSETS, 'animations.glb'))
    order, reference = gltf.rest_pose(animations)
    woman = Avatar(os.path.join(source, CAST['violet']['avatar'])).bones
    for joint, bone in BONES.items():
        assert np.linalg.norm(reference[joint][1] - woman[bone][1]) < 0.02, f'{joint} est loin de {bone}'
    for name, plan in CAST.items():
        if not only or name in only:
            build(name, plan, source, reference, order, woman)


main()
