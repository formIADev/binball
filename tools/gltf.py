"""Lecture et écriture de fichiers .glb, avec numpy seul."""
import json
import struct

import numpy as np

TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDTHS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read(path):
    """Le JSON du fichier et une fonction qui en lit les accesseurs, en flottants s'ils sont normalisés."""
    data = open(path, 'rb').read()
    size = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + size])
    blob = data[28 + size:]

    def accessor(index):
        info = gltf['accessors'][index]
        view = gltf['bufferViews'][info['bufferView']]
        kind, width = TYPES[info['componentType']], WIDTHS[info['type']]
        start = view.get('byteOffset', 0) + info.get('byteOffset', 0)
        stride = view.get('byteStride', kind().nbytes * width)
        rows = np.ndarray((info['count'], width), kind, blob, start, (stride, kind().nbytes))
        return rows / np.iinfo(kind).max if info.get('normalized') else rows.copy()

    return gltf, accessor


class Writer:
    def __init__(self):
        self.gltf = {'asset': {'version': '2.0', 'generator': 'binball tools'}, 'scene': 0, 'bufferViews': [], 'accessors': []}
        self.blob = bytearray()

    def reopen(self, gltf, path):
        """Continue un fichier lu par `read`."""
        data = open(path, 'rb').read()
        self.gltf = gltf
        self.blob = bytearray(data[28 + struct.unpack('<I', data[12:16])[0]:])

    def view(self, data, target=None):
        self.blob += b'\0' * (-len(self.blob) % 4)
        self.gltf['bufferViews'].append({'buffer': 0, 'byteOffset': len(self.blob), 'byteLength': len(data), **({'target': target} if target else {})})
        self.blob += data
        return len(self.gltf['bufferViews']) - 1

    def accessor(self, array, kind, target=None, normalized=False, bounds=False):
        array = np.ascontiguousarray(array)
        component = next(code for code, dtype in TYPES.items() if dtype == array.dtype)
        info = {'bufferView': self.view(array.tobytes(), target), 'componentType': component, 'count': len(array), 'type': kind}
        if normalized:
            info['normalized'] = True
        if bounds:
            flat = array.reshape(len(array), -1)
            info.update(min=flat.min(0).tolist(), max=flat.max(0).tolist())
        self.gltf['accessors'].append(info)
        return len(self.gltf['accessors']) - 1

    def save(self, path):
        self.blob += b'\0' * (-len(self.blob) % 4)
        self.gltf['buffers'] = [{'byteLength': len(self.blob)}]
        text = json.dumps(self.gltf, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        with open(path, 'wb') as file:
            file.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(self.blob)))
            file.write(struct.pack('<I4s', len(text), b'JSON') + text)
            file.write(struct.pack('<I4s', len(self.blob), b'BIN\0') + self.blob)


def turn(q):
    """Matrice de rotation d'un quaternion (x, y, z, w)."""
    x, y, z, w = np.asarray(q, float) / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def quaternion(m):
    """L'inverse de `turn`."""
    k = np.array([[m[0, 0] - m[1, 1] - m[2, 2], 0, 0, 0], [m[0, 1] + m[1, 0], m[1, 1] - m[0, 0] - m[2, 2], 0, 0],
                  [m[0, 2] + m[2, 0], m[1, 2] + m[2, 1], m[2, 2] - m[0, 0] - m[1, 1], 0],
                  [m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1], m[0, 0] + m[1, 1] + m[2, 2]]]) / 3
    values, vectors = np.linalg.eigh(k)
    q = vectors[:, values.argmax()]
    return q if q[3] >= 0 else -q


def rest_pose(gltf):
    """Le squelette d'un fichier : nom, parent, rotation et position de chaque articulation au repos, parents d'abord."""
    nodes = gltf['nodes']
    order, pose = [], {}

    def visit(i, parent):
        node = nodes[i]
        spin, place = turn(node.get('rotation', [0, 0, 0, 1])), np.array(node.get('translation', [0, 0, 0]), float)
        if parent is not None:
            up_spin, up_place = pose[parent]
            spin, place = up_spin @ spin, up_place + up_spin @ place
        name = node['name']
        pose[name] = (spin, place)
        order.append((name, parent))
        for child in node.get('children', []):
            visit(child, name)

    visit(next(i for i, node in enumerate(nodes) if node.get('name') == 'Root'), None)
    return order, pose
