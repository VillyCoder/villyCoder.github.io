"""Pasa piezas de Blender al formato del juego (.pack): vértices de 24 bytes comprimidos con gzip.

En Blender: +X es el morro o el frente que mira a la calle, +Y la izquierda y +Z arriba, en metros.
En el juego: x igual, y = z de Blender, z = -y de Blender (la derecha).

Cabecera: «NOCH», tamaño del JSON (uint32), JSON y después vértices e índices (uint32) de cada pieza.
Vértice: posición int16 × 3 (partida por `escala`), material uint16, normal int8 × 3, oclusión uint8,
uv float32 × 2 y color uint8 × 3 más un byte libre.
"""
import gzip
import json
import math
import random
import struct

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

VERTICE = struct.Struct("<3hH3bB2f4B")


def _triangulos(objetos):
    """Vértices sueltos por triángulo con los modificadores ya aplicados."""
    grafo = bpy.context.evaluated_depsgraph_get()
    for objeto in objetos:
        evaluado = objeto.evaluated_get(grafo)
        malla = evaluado.to_mesh()
        malla.calc_loop_triangles()
        matriz = objeto.matrix_world
        normales = matriz.to_3x3().inverted_safe().transposed()
        al_reves = matriz.determinant() < 0
        uv = malla.uv_layers.active
        tinte = malla.color_attributes.get("Tinte")
        for triangulo in malla.loop_triangles:
            ranura = objeto.material_slots[triangulo.material_index].material if objeto.material_slots else None
            esquinas = []
            for indice in triangulo.loops:
                lazo = malla.loops[indice]
                if tinte is None:
                    color = tuple(ranura.diffuse_color[:3]) if ranura else (1, 1, 1)
                else:
                    donde = indice if tinte.domain == "CORNER" else lazo.vertex_index
                    color = tuple(tinte.data[donde].color[:3])
                esquinas.append((
                    matriz @ malla.vertices[lazo.vertex_index].co,
                    (normales @ malla.corner_normals[indice].vector).normalized(),
                    tuple(uv.data[indice].uv) if uv else (0.0, 0.0),
                    color,
                    ranura.name if ranura else "",
                ))
            yield esquinas[::-1] if al_reves else esquinas
        evaluado.to_mesh_clear()


def _oclusion(puntos, estorbos, rayos, alcance):
    """Cuánto cielo ve cada punto, de 0 a 1, lanzando rayos por el hemisferio de su normal."""
    posiciones, caras = [], []
    for triangulo in estorbos:
        base = len(posiciones)
        posiciones.extend(esquina[0] for esquina in triangulo)
        caras.append((base, base + 1, base + 2))
    arbol = BVHTree.FromPolygons(posiciones, caras)
    azar = random.Random(5)
    direcciones = []
    for i in range(rayos):
        z = math.sqrt((i + 0.5) / rayos)  # repartidos con el coseno
        angulo = i * 2.39996 + azar.random() * 0.2
        lado = math.sqrt(1 - z * z)
        direcciones.append(Vector((lado * math.cos(angulo), lado * math.sin(angulo), z)))
    resultado = []
    for punto, normal in puntos:
        giro = normal.to_track_quat("Z", "Y")
        origen = punto + normal * 0.004
        luz = 0.0
        for direccion in direcciones:
            golpe = arbol.ray_cast(origen, giro @ direccion, alcance)
            luz += 1.0 if golpe[0] is None else (golpe[3] / alcance) ** 2 * 0.6
        resultado.append(luz / rayos)
    return resultado


def guardar(ruta, piezas, materiales, datos=None, rayos=32, alcance=1.2, sin_oclusion=()):
    """Escribe `piezas` ({nombre: [objetos]}) en `ruta`. `materiales` es {nombre en Blender: número}.

    `datos` se guarda tal cual en la cabecera. `sin_oclusion` son materiales que no hacen sombra (cristales).
    """
    cabecera = {"piezas": {}, "datos": datos or {}}
    cuerpo = bytearray()
    for nombre, objetos in piezas.items():
        triangulos = list(_triangulos(objetos))
        tope = max((abs(c) for t in triangulos for e in t for c in e[0]), default=1)
        escala = 32000 / max(tope, 0.001)
        unicos, indices, puntos, crudos = {}, [], [], []
        for triangulo in triangulos:
            for posicion, normal, uv, color, material in triangulo:
                if material not in materiales:
                    raise ValueError(f"{nombre}: material sin número: «{material}»")
                clave = (*(round(c * escala) for c in posicion), *(round(c * 126) for c in normal),
                         round(uv[0], 4), round(uv[1], 4), *(round(min(1, max(0, c)) * 255) for c in color), materiales[material])
                if clave not in unicos:
                    unicos[clave] = len(unicos)
                    puntos.append((posicion, normal))
                    crudos.append(clave)
                indices.append(unicos[clave])
        estorbos = [t for t in triangulos if t[0][4] not in sin_oclusion]
        sombra = _oclusion(puntos, estorbos, rayos, alcance) if rayos else [1.0] * len(puntos)
        inicio = len(cuerpo)
        for (x, y, z, nx, ny, nz, u, v, r, g, b, material), luz in zip(crudos, sombra):
            cuerpo += VERTICE.pack(x, z, -y, material, nx, nz, -ny, round(luz * 255), u, v, r, g, b, 0)
        inicio_indices = len(cuerpo)
        cuerpo += struct.pack(f"<{len(indices)}I", *indices)
        cabecera["piezas"][nombre] = {"vertices": inicio, "cuantos": len(crudos), "indices": inicio_indices,
                                      "triangulos": len(indices) // 3, "escala": escala}
        print(f"  {nombre}: {len(indices) // 3} triángulos, {len(crudos)} vértices")
    texto = json.dumps(cabecera, ensure_ascii=False).encode()
    texto += b" " * (-(len(texto) + 8) % 4)  # los datos empiezan alineados a 4
    with open(ruta, "wb") as archivo:
        archivo.write(gzip.compress(b"NOCH" + struct.pack("<I", len(texto)) + texto + bytes(cuerpo), 9))
