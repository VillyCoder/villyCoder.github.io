"""Modela los coches del juego y los guarda en assets/juego/coches.pack.

    Blender -b --factory-startup --python herramientas/coches.py -- [coche …] [--salida ruta]

Cada carrocería sale de una jaula de control subdividida (medio coche con espejo). Sobre la malla fina se
recortan ventanas, faros, bocas y pasos de rueda; después se aligera y se le copian las normales de la fina,
así la chapa refleja limpio con pocos triángulos. Ejes: +X morro, +Y izquierda, +Z arriba, en metros.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import empaquetar  # noqa: E402

RADIO = 0.335  # rueda
ANCHO_RUEDA = 0.255
PASO = 0.372  # radio del hueco de la aleta

# nombre: (número en el juego, color lineal)
MATERIALES = {
    "pintura": (0, (1, 1, 1)), "plastico": (1, (0.012, 0.012, 0.014)), "goma": (2, (0.010, 0.010, 0.011)),
    "llanta": (3, (1, 1, 1)), "neon": (4, (1, 1, 1)), "disco": (5, (0.32, 0.32, 0.34)), "cromo": (6, (0.75, 0.76, 0.78)),
    "cristal": (7, (0.02, 0.025, 0.03)), "carbono": (8, (0.022, 0.023, 0.026)), "interior": (9, (0.022, 0.022, 0.025)),
    "faro": (10, (0.9, 0.95, 1.0)), "piloto": (11, (0.55, 0.01, 0.012)), "intermitente": (12, (0.85, 0.28, 0.02)),
    "matricula": (13, (0.85, 0.84, 0.78)), "rejilla": (14, (0.015, 0.015, 0.017)), "bajos": (15, (0.004, 0.004, 0.004)),
    "escape": (16, (0.01, 0.008, 0.007)), "casco": (17, (0.8, 0.8, 0.8)),
}
NOMBRES = list(MATERIALES)


# ---------------------------------------------------------------- curvas y formas planas

def curva(puntos):
    """Spline cúbico natural por [(x, valor)…]; fuera de los extremos sigue recto."""
    p = np.array(sorted(puntos), float)
    x, y = p[:, 0], p[:, 1]
    n, h = len(x), np.diff(p[:, 0])
    a, b = np.eye(n), np.zeros(n)
    for i in range(1, n - 1):
        a[i, i - 1:i + 2] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        b[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1])
    m = np.linalg.solve(a, b)

    def f(q):
        q = np.asarray(q, float)
        c = np.clip(q, x[0], x[-1])
        i = np.clip(np.searchsorted(x, c) - 1, 0, n - 2)
        s, t, w = x[i + 1] - c, c - x[i], h[i]
        valor = (m[i] * s**3 + m[i + 1] * t**3) / (6 * w) + (y[i] / w - m[i] * w / 6) * s + (y[i + 1] / w - m[i + 1] * w / 6) * t
        pendiente = np.where(q < x[0], (y[1] - y[0]) / h[0] - h[0] * m[1] / 6, (y[-1] - y[-2]) / h[-1] + h[-1] * m[-2] / 6)
        return valor + (q - c) * pendiente
    return f


def escalon(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def redondear(puntos, radio=0.02, pasos=5):
    """Polígono cerrado con las esquinas en arco. Un tercer número en un punto es su propio radio."""
    salida, n = [], len(puntos)
    for i, p in enumerate(puntos):
        r = p[2] if len(p) > 2 else radio
        c, a, b = (np.array(q[:2], float) for q in (p, puntos[i - 1], puntos[(i + 1) % n]))
        u, v = a - c, b - c
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u, v = u / lu, v / lv
        medio = math.acos(np.clip(u @ v, -1, 1)) / 2
        corte = min(r / max(math.tan(medio), 1e-4), lu * 0.48, lv * 0.48)
        for k in range(pasos + 1):
            t = k / pasos
            salida.append((1 - t)**2 * (c + u * corte) + 2 * t * (1 - t) * c + t * t * (c + v * corte))
    return np.array(salida)


def circulo(a, b, r, lados=28, rb=None):
    t = np.arange(lados) / lados * 2 * math.pi
    return np.stack([a + r * np.cos(t), b + (rb or r) * np.sin(t)], 1)


VISTAS = {"lado": (0, 2), "frente": (1, 2), "detras": (1, 2), "arriba": (0, 1)}


class Forma:
    """Polígono en una vista que sirve para recortar la chapa que mira hacia ella."""

    def __init__(self, vista, poligono, zona=None):
        self.vista, self.poligono, self.zona = vista, np.asarray(poligono, float), zona

    def distancia(self, v):
        """Negativa dentro del polígono."""
        p = v[:, VISTAS[self.vista]]
        q = self.poligono
        d = np.full(len(p), 9.0)
        cerca = np.all((p > q.min(0) - 0.12) & (p < q.max(0) + 0.12), 1)
        s = p[cerca]
        if len(s) == 0:
            return d
        a, b = q, np.roll(q, -1, 0)
        e = b - a
        w = s[:, None] - a[None]
        t = np.clip((w * e).sum(2) / np.maximum((e * e).sum(1), 1e-12), 0, 1)
        lejos = np.linalg.norm(w - t[..., None] * e, axis=2).min(1)
        cruza = (a[:, 1] <= s[:, None, 1]) != (b[:, 1] <= s[:, None, 1])
        corte = a[:, 0] + (s[:, None, 1] - a[:, 1]) / np.where(e[:, 1] == 0, 1e-12, e[:, 1]) * e[:, 0]
        dentro = (cruza & (s[:, None, 0] < corte)).sum(1) % 2 == 1
        d[cerca] = np.where(dentro, -lejos, lejos)
        return d

    def mira(self, m):
        c, n = m.V[m.F].mean(1), m.caras()
        if self.zona:
            return self.zona(c, n, m.E)
        return {"lado": n[:, 1] > 0.15, "frente": (c[:, 0] > 0.6) & (n[:, 0] > 0.08),
                "detras": (c[:, 0] < -0.6) & (n[:, 0] < -0.08), "arriba": n[:, 2] > 0.3}[self.vista]


# ---------------------------------------------------------------- mallas

class Malla:
    """Triángulos con material, color, etiqueta y normal por esquina."""

    def __init__(self, v, f, mat="pintura", color=None, normales=None, etiqueta=None, uv=None):
        self.V = np.asarray(v, float)  # puede llevar columnas de más mientras se corta
        self.F = np.asarray(f, int).reshape(-1, 3)
        n = len(self.F)
        self.M = np.full(n, NOMBRES.index(mat)) if isinstance(mat, str) else np.asarray(mat)
        self.C = np.tile(np.array(color if color is not None else MATERIALES[mat][1], float), (n, 1)) if color is None or np.ndim(color) == 1 else color
        self.E = np.zeros(n, int) if etiqueta is None else np.asarray(etiqueta)
        self.N, self.UV = normales, uv

    def caras(self):
        a, b, c = (self.V[self.F[:, i]] for i in range(3))
        n = np.cross(b - a, c - a)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-15)

    def elegir(self, cuales):
        f = self.F[cuales]
        usados, inverso = np.unique(f, return_inverse=True)
        return Malla(self.V[usados], inverso.reshape(-1, 3), self.M[cuales], self.C[cuales],
                     None if self.N is None else self.N[cuales], self.E[cuales], None if self.UV is None else self.UV[cuales])

    def suavizar(self, grados=35):
        """Normales por esquina: promedia las caras vecinas que no pasan del ángulo."""
        a, b, c = (self.V[self.F[:, i]] for i in range(3))
        bruto = np.cross(b - a, c - a)
        cara = bruto / np.maximum(np.linalg.norm(bruto, axis=1, keepdims=True), 1e-15)
        _, vid = np.unique(np.round(self.V, 5), axis=0, return_inverse=True)
        vid = vid.reshape(-1)
        esquina = vid[self.F].reshape(-1)
        orden = np.argsort(esquina, kind="stable")
        _, inicio, cuantos = np.unique(esquina[orden], return_index=True, return_counts=True)
        por = np.repeat(cuantos, cuantos)
        i = np.repeat(np.arange(len(orden)), por)
        base = np.repeat(np.repeat(inicio, cuantos), por)
        salto = np.concatenate([[0], np.cumsum(por)[:-1]])
        j = base + np.arange(len(i)) - np.repeat(salto, por)
        ci, cj = orden[i], orden[j]
        fi, fj = ci // 3, cj // 3
        vale = (cara[fi] * cara[fj]).sum(1) > math.cos(math.radians(grados))
        suma = np.stack([np.bincount(ci[vale], bruto[fj[vale], k], len(esquina)) for k in range(3)], 1)
        largo = np.linalg.norm(suma, axis=1, keepdims=True)
        self.N = np.where(largo > 1e-14, suma / np.maximum(largo, 1e-15), np.repeat(cara, 3, 0)).reshape(-1, 3, 3)
        return self

    def por_vertice(self):
        """Una normal por vértice."""
        a, b, c = (self.V[self.F[:, i]] for i in range(3))
        bruto = np.cross(b - a, c - a)
        n = np.zeros_like(self.V)
        for k in range(3):
            np.add.at(n, self.F[:, k], bruto)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-15)

    def voltear(self):
        self.F = self.F[:, ::-1]
        if self.N is not None:
            self.N = -self.N[:, ::-1]
        if self.UV is not None:
            self.UV = self.UV[:, ::-1]
        return self

    def orientar(self, hacia_fuera=True, desde=None):
        c = self.V[self.F].mean(1)
        a, b, d = (self.V[self.F[:, i]] for i in range(3))
        desde = self.V.mean(0) if desde is None else np.asarray(desde, float)
        if ((np.cross(b - a, d - a) * (c - desde)).sum() > 0) != hacia_fuera:
            self.voltear()
        return self

    def mover(self, matriz=None, a=(0, 0, 0)):
        if matriz is not None:
            matriz = np.asarray(matriz, float)
            self.V = self.V @ matriz.T
            if self.N is not None:
                self.N = self.N @ matriz.T
        self.V = self.V + np.asarray(a, float)
        return self

    def copia(self):
        return Malla(self.V.copy(), self.F.copy(), self.M.copy(), self.C.copy(), None if self.N is None else self.N.copy(),
                     self.E.copy(), None if self.UV is None else self.UV.copy())

    def pintar(self, mat, color=None):
        self.M[:] = NOMBRES.index(mat)
        self.C[:] = MATERIALES[mat][1] if color is None else color
        return self

    def reflejo(self):
        m = self.copia()
        m.V[:, 1] *= -1
        m.F = m.F[:, ::-1]
        if m.N is not None:
            m.N = m.N[:, ::-1] * (1, -1, 1)
        if m.UV is not None:
            m.UV = m.UV[:, ::-1]
        return m


def unir(mallas):
    mallas = [m for m in mallas if len(m.F)]
    v, f, base = [], [], 0
    for m in mallas:
        if m.N is None:
            m.suavizar()
        v.append(m.V)
        f.append(m.F + base)
        base += len(m.V)
    uv = np.concatenate([m.UV if m.UV is not None else np.full((len(m.F), 3, 2), np.nan) for m in mallas])
    return Malla(np.concatenate(v), np.concatenate(f), np.concatenate([m.M for m in mallas]), np.concatenate([m.C for m in mallas]),
                 np.concatenate([m.N for m in mallas]), np.concatenate([m.E for m in mallas]), uv)


def giro(eje, grados):
    c, s = math.cos(math.radians(grados)), math.sin(math.radians(grados))
    return np.array({"x": [[1, 0, 0], [0, c, -s], [0, s, c]], "y": [[c, 0, s], [0, 1, 0], [-s, 0, c]], "z": [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[eje])


def pares_unicos(e):
    """np.unique por filas de dos enteros, mucho más rápido con una sola clave."""
    base = int(e.max()) + 1 if len(e) else 1
    clave, inverso = np.unique(e[:, 0] * base + e[:, 1], return_inverse=True)
    return np.stack([clave // base, clave % base], 1), inverso.reshape(-1)


def _aristas(f):
    """Aristas únicas y, para cada triángulo, el índice de (01, 12, 20)."""
    e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1)
    unicas, inverso = pares_unicos(e)
    return unicas, inverso.reshape(3, -1).T


def refinar(m, marcados):
    """Parte por la mitad las aristas de los triángulos marcados sin dejar grietas con los vecinos."""
    unicas, de = _aristas(m.F)
    parte = np.zeros(len(unicas), bool)
    parte[de[marcados].reshape(-1)] = True
    nuevo = np.full(len(unicas), -1)
    nuevo[parte] = len(m.V) + np.arange(parte.sum())
    v = np.concatenate([m.V, m.V[unicas[parte]].mean(1)])
    caras, origen = [], []
    codigo = parte[de] @ np.array([1, 2, 4])
    for c in range(8):
        t = np.nonzero(codigo == c)[0]
        if not len(t):
            continue
        a, b, d = m.F[t].T
        x, y, z = nuevo[de[t]].T  # medios de ab, bd, da
        juegos = {0: [(a, b, d)], 1: [(a, x, d), (x, b, d)], 2: [(a, b, y), (a, y, d)], 4: [(a, b, z), (z, b, d)],
                  3: [(x, b, y), (a, x, y), (a, y, d)], 6: [(y, d, z), (a, b, y), (a, y, z)], 5: [(a, x, z), (x, b, d), (x, d, z)],
                  7: [(a, x, z), (x, b, y), (z, y, d), (x, y, z)]}[c]
        for j in juegos:
            caras.append(np.stack(j, 1))
            origen.append(t)
    o = np.concatenate(origen)
    return Malla(v, np.concatenate(caras), m.M[o], m.C[o], None, m.E[o])


def partir(m, campo, zona=None, finura=0):
    """Corta por campo(V) = 0. Devuelve (parte negativa, resto)."""
    for _ in range(finura):
        d = campo(m.V)[m.F]
        lado = np.linalg.norm(m.V[m.F[:, 0]] - m.V[m.F[:, 1]], axis=1)
        toca = np.abs(d).min(1) < lado
        if zona:
            toca &= zona(m)
        m = refinar(m, toca)
    d = campo(m.V)
    d = np.where(np.abs(d) < 1e-6, 1e-6, d)
    vale = zona(m) if zona else np.ones(len(m.F), bool)
    dentro = d[m.F] < 0
    n = dentro.sum(1)
    todo, mezcla = vale & (n == 3), vale & (n > 0) & (n < 3)
    f = m.F[mezcla]
    signo = dentro[mezcla]
    sola = np.where(n[mezcla] == 1, signo.argmax(1), (~signo).argmax(1))
    fila = np.arange(len(f))
    a, b, c = f[fila, sola], f[fila, (sola + 1) % 3], f[fila, (sola + 2) % 3]
    pares = np.sort(np.concatenate([np.stack([a, b], 1), np.stack([a, c], 1)]), 1)
    if len(pares):
        unicos, inverso = pares_unicos(pares)
        p, q = unicos.T
        t = (d[p] / (d[p] - d[q]))[:, None]
        nuevos = m.V[p] * (1 - t) + m.V[q] * t
        inverso = inverso.reshape(-1) + len(m.V)
        ab, ac = inverso[:len(f)], inverso[len(f):]
    else:
        nuevos, ab, ac = np.zeros((0, 3)), a, a
    v = np.concatenate([m.V, nuevos])
    pico, resto = np.stack([a, ab, ac], 1), np.concatenate([np.stack([ab, b, c], 1), np.stack([ab, c, ac], 1)])
    quien = np.nonzero(mezcla)[0]
    pico_dentro = n[mezcla] == 1

    def montar(enteros, si_pico):
        doble = np.concatenate([~si_pico, ~si_pico])
        caras = np.concatenate([m.F[enteros], pico[si_pico], resto[doble]])
        o = np.concatenate([np.nonzero(enteros)[0], quien[si_pico], np.concatenate([quien, quien])[doble]])
        ab_ = v[caras][..., :3]
        area = np.linalg.norm(np.cross(ab_[:, 1] - ab_[:, 0], ab_[:, 2] - ab_[:, 0]), axis=1)
        s = area > 1e-10
        return Malla(v, caras[s], m.M[o[s]], m.C[o[s]], None, m.E[o[s]]).elegir(slice(None))
    return montar(todo, pico_dentro), montar(~todo & ~mezcla, ~pico_dentro)


def recortar(m, forma, crece=0.0, finura=1):
    return partir(m, lambda v: forma.distancia(v) - crece, forma.mira, finura)


def a_blender(m, nombre="tmp", cuidado=False):
    malla = bpy.data.meshes.new(nombre)
    malla.from_pydata(m.V.tolist(), [], m.F.tolist())
    objeto = bpy.data.objects.new(nombre, malla)
    bpy.context.scene.collection.objects.link(objeto)
    return objeto


def _leer(objeto):
    grafo = bpy.context.evaluated_depsgraph_get()
    e = objeto.evaluated_get(grafo)
    malla = e.to_mesh()
    malla.calc_loop_triangles()
    v = np.empty(len(malla.vertices) * 3)
    malla.vertices.foreach_get("co", v)
    f = np.empty(len(malla.loop_triangles) * 3, int)
    malla.loop_triangles.foreach_get("vertices", f)
    p = np.empty(len(malla.loop_triangles), int)
    malla.loop_triangles.foreach_get("polygon_index", p)
    mi = np.empty(len(malla.polygons), int)
    malla.polygons.foreach_get("material_index", mi)
    e.to_mesh_clear()
    vieja = objeto.data
    bpy.data.objects.remove(objeto)
    bpy.data.meshes.remove(vieja)
    return v.reshape(-1, 3), f.reshape(-1, 3), mi[p]


def subdividir(v, caras, pliegues, nivel, etiquetas=None, mat="pintura"):
    """Catmull-Clark. `pliegues` es {(a, b): dureza}."""
    malla = bpy.data.meshes.new("jaula")
    malla.from_pydata([tuple(p) for p in v], [], caras)
    objeto = bpy.data.objects.new("jaula", malla)
    bpy.context.scene.collection.objects.link(objeto)
    if etiquetas is not None:
        for _ in range(max(etiquetas) + 1):
            malla.materials.append(None)
        malla.polygons.foreach_set("material_index", etiquetas)
    dureza = malla.attributes.new("crease_edge", "FLOAT", "EDGE")
    for arista in malla.edges:
        dureza.data[arista.index].value = pliegues.get(tuple(sorted(arista.vertices)), 0)
    mod = objeto.modifiers.new("s", "SUBSURF")
    mod.levels = nivel
    v2, f2, e2 = _leer(objeto)
    return Malla(v2, f2, mat, etiqueta=e2)


def aligerar(m, objetivo, fina=None):
    """Reduce a `objetivo` triángulos y, si se da, copia las normales de la malla fina."""
    if len(m.F) <= objetivo:
        if fina:
            copiar_normales(m, fina)
        return m
    objeto = a_blender(m)
    mod = objeto.modifiers.new("d", "DECIMATE")
    if fina:  # donde la chapa se dobla mucho se quitan menos triángulos: ahí se ven los reflejos
        unicas, _ = _aristas(m.F)
        n = m.por_vertice()
        a, b = unicas.T
        dobla = np.linalg.norm(n[a] - n[b], axis=1) / np.maximum(np.linalg.norm(m.V[a] - m.V[b], axis=1), 0.008)
        peso = np.zeros(len(m.V))
        np.maximum.at(peso, a, dobla)
        np.maximum.at(peso, b, dobla)
        np.maximum.at(peso, a, peso[b] * 0.8)
        peso = np.clip(peso / 9, 0, 1)
        grupo = objeto.vertex_groups.new(name="dobla")
        cubos = np.round(peso * 20).astype(int)
        for c in range(21):
            grupo.add(np.nonzero(cubos == c)[0].tolist(), 1 - c / 20 * 0.9, "REPLACE")
        mod.vertex_group = "dobla"
        mod.vertex_group_factor = 1.0
    mod.ratio = objetivo / len(m.F)
    mod.use_collapse_triangulate = True
    v, f, _ = _leer(objeto)
    centro = np.abs(m.V[:, 1]).min() < 1e-6
    if centro:
        v[np.abs(v[:, 1]) < 1.5e-3, 1] = 0
    s = Malla(v, f, NOMBRES[m.M[0]], m.C[0])
    if fina:
        copiar_normales(s, fina)
    return s


def copiar_normales(s, m):
    if not hasattr(m, "arbol"):
        m.arbol = BVHTree.FromPolygons(m.V.tolist(), m.F.tolist())
    arbol = m.arbol
    caras = s.caras()
    medio = s.V[s.F].mean(1)
    s.N = np.repeat(caras[:, None], 3, 1)
    for i, t in enumerate(s.F):
        for k in range(3):
            q = s.V[t[k]] * 0.94 + medio[i] * 0.06
            donde, _, cual, _ = arbol.find_nearest(Vector(q))
            a, b, c = m.V[m.F[cual]]
            u, w, r = b - a, c - a, np.array(donde) - a
            uu, uw, ww, ru, rw = u @ u, u @ w, w @ w, r @ u, r @ w
            det = uu * ww - uw * uw
            if det < 1e-18:
                continue
            y, z = (ww * ru - uw * rw) / det, (uu * rw - uw * ru) / det
            n = m.N[cual].T @ np.array([1 - y - z, y, z])
            if abs(s.V[t[k], 1]) < 1e-6:
                n[1] = 0
            if n @ caras[i] > 0.2:
                s.N[i, k] = n / np.linalg.norm(n)


def bordes(m, elegir):
    """Aristas abiertas (a, b), en el sentido de su triángulo, cuyos dos extremos cumplen `elegir(V)`."""
    e = np.concatenate([m.F[:, [0, 1]], m.F[:, [1, 2]], m.F[:, [2, 0]]])
    _, inverso = pares_unicos(np.sort(e, 1))
    libre = e[np.bincount(inverso)[inverso] == 1]
    si = elegir(m.V)
    return libre[si[libre].all(1)]


def extruir(v, aristas, pasos, mat, color=None, grados=50):
    """Prolonga un borde abierto por una lista de funciones V → V. Devuelve la malla y el último borde."""
    usados, inv = np.unique(aristas, return_inverse=True)
    inv = inv.reshape(-1, 2)
    niveles = [v[usados]]
    for paso in pasos:
        niveles.append(paso(niveles[-1]))
    n, f = len(usados), []
    for k in range(len(pasos)):
        a, b = inv[:, 0] + k * n, inv[:, 1] + k * n
        f += [np.stack([b, a, a + n], 1), np.stack([b, a + n, b + n], 1)]
    m = Malla(np.concatenate(niveles), np.concatenate(f) if f else np.zeros((0, 3), int), mat, color).suavizar(grados)
    return m, (niveles[-1], inv)


def tapar(v, aristas, mat, color=None, centro=None):
    """Cierra un borde con un abanico."""
    c = v[np.unique(aristas)].mean(0) if centro is None else np.array(centro, float)
    if v[:, 1].min() < 1e-4:
        c[1] = 0
    n = len(v)
    return Malla(np.concatenate([v, [c]]), np.stack([aristas[:, 1], aristas[:, 0], np.full(len(aristas), n)], 1), mat, color).suavizar(20)


# ---------------------------------------------------------------- piezas sueltas

def torno(perfil, lados, mat, color=None, eje="x", grados=40):
    """Gira [(radio, avance)…] alrededor del eje."""
    p = np.array(perfil, float)
    t = np.arange(lados) / lados * 2 * math.pi
    v = np.stack([np.repeat(p[:, 1], lados), np.outer(p[:, 0], np.cos(t)).ravel(), np.outer(p[:, 0], np.sin(t)).ravel()], 1)
    f = []
    for k in range(len(p) - 1):
        for i in range(lados):
            a, b = k * lados + i, k * lados + (i + 1) % lados
            c, d = a + lados, b + lados
            if p[k, 0] > 1e-9:
                f.append((a, b, c if p[k + 1, 0] < 1e-9 else d))
            if p[k + 1, 0] > 1e-9:
                f.append((a, d, c))
    m = Malla(v, f, mat, color)
    if eje == "y":
        m.V = m.V[:, [1, 0, 2]] * (1, 1, -1)
    elif eje == "z":
        m.V = m.V[:, [1, 2, 0]]
    return m.suavizar(grados)


def barrido(secciones, mat, color=None, cerrada=True, tapas=True, grados=40):
    """Une secciones iguales de puntos 3D; se orienta sola hacia fuera."""
    s = np.array(secciones, float)
    n, k = s.shape[:2]
    f = []
    for i in range(n - 1):
        for j in range(k if cerrada else k - 1):
            a, b = i * k + j, i * k + (j + 1) % k
            f += [(a, b, b + k), (a, b + k, a + k)]
    v = s.reshape(-1, 3)
    if tapas and cerrada:
        v = np.concatenate([v, [s[0].mean(0), s[-1].mean(0)]])
        for j in range(k):
            f += [((j + 1) % k, j, n * k), ((n - 1) * k + j, (n - 1) * k + (j + 1) % k, n * k + 1)]
    m = Malla(v, f, mat, color)
    if cerrada:
        a, b, c = (m.V[m.F[:, i]] for i in range(3))
        if (np.cross(a, b) * c).sum() < 0:
            m.voltear()
    return m.suavizar(grados)


def tubo(camino, r, mat, color=None, lados=8, tapas=True):
    p = np.array(camino, float)
    t = np.gradient(p, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    u = np.eye(3)[np.abs(t[0]).argmin()]
    a = np.arange(lados) / lados * 2 * math.pi
    s = []
    for q, d in zip(p, t):  # el marco se arrastra de un punto al siguiente: nunca se retuerce ni degenera
        u = u - d * (u @ d)
        u /= np.linalg.norm(u)
        w = np.cross(d, u)
        s.append([q + r * (math.cos(x) * u + math.sin(x) * w) for x in a])
    return barrido(s, mat, color, tapas=tapas, grados=60)


def doblar(puntos, radio=0.06, pasos=4):
    """Camino abierto con los codos en curva."""
    p = [np.array(q, float) for q in puntos]
    s = [p[0]]
    for a, c, b in zip(p, p[1:], p[2:]):
        u, w = a - c, b - c
        r = min(radio, np.linalg.norm(u) / 2, np.linalg.norm(w) / 2)
        i, f = c + u / np.linalg.norm(u) * r, c + w / np.linalg.norm(w) * r
        s += [(1 - t)**2 * i + 2 * t * (1 - t) * c + t * t * f for t in np.linspace(0, 1, pasos)]
    return s + [p[-1]]


def bloque(tam, mat, color=None, bisel=0.006, conico=(1, 1)):
    """Caja con las aristas en chaflán; `conico` encoge la cara +X en Y y Z."""
    x, y, z = (np.array(tam) / 2).tolist()
    b = min(bisel, x * 0.9, y * 0.9, z * 0.9)
    def anillo(px, gy, gz, k):
        ky, kz = 1 + (conico[0] - 1) * k, 1 + (conico[1] - 1) * k
        return [(px, sy * a * ky, sz * c * kz) for sy, sz, a, c in
                [(1, -1, gy, gz - b), (1, 1, gy, gz - b), (1, 1, gy - b, gz), (-1, 1, gy - b, gz),
                 (-1, 1, gy, gz - b), (-1, -1, gy, gz - b), (-1, -1, gy - b, gz), (1, -1, gy - b, gz)]]
    return barrido([anillo(-x, y - b, z - b, 0) if min(y, z) > 2 * b else anillo(-x, y, z, 0),
                    anillo(-x + b, y, z, 0), anillo(x - b, y, z, 1),
                    anillo(x, y - b, z - b, 1) if min(y, z) > 2 * b else anillo(x, y, z, 1)], mat, color, grados=30)


def suave(tam, mat, color=None, nivel=2, pliegue=0.5, deformar=None):
    """Caja subdividida: sale un canto rodado con más o menos arista."""
    x, y, z = np.array(tam) / 2
    v = np.array([(a * x, b * y, c * z) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)], float)
    if deformar:
        v = np.array([deformar(*p) for p in v])
    caras = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    pl = {tuple(sorted((c[i], c[(i + 1) % 4]))): pliegue for c in caras for i in range(4)}
    m = subdividir(v, caras, pl, nivel, mat=mat)
    if color is not None:
        m.pintar(mat, color)
    return m.orientar().suavizar(50)


# ---------------------------------------------------------------- jaula de la carrocería

def jaula(c):
    """Malla fina de medio coche (Y ≥ 0): etiquetas 0 costado y paragolpes, 1 capó y maletero, 2 cabina."""
    J, jc, K = 6, 4, len(c["filas"]) - 1
    ancho, bajo, hombro, centro = (curva(c[k]) for k in ("ancho", "bajo", "hombro", "centro"))
    angulos = np.radians([0, 17, 33, 47, 58, 66, 73])
    extra = np.radians([81, 90])
    centros, costados = np.array(c["estaciones"]).T  # del morro a la cola, sin las esquinas
    I = len(centros) + 1 + 2 * len(extra)
    delante, detras = c["delante"], c["detras"]

    def fila(k):
        frac, mete = c["filas"][k]
        w = lambda x: ancho(x) - mete
        z = lambda x: bajo(x) + frac * (hombro(x) - bajo(x))
        puntas = []
        for (xn, zn), largo, n, signo in ((delante[k], c["morro"][0], c["morro"][1], 1), (detras[k], c["cola"][0], c["cola"][1], -1)):
            xc = xn - signo * largo
            t = np.concatenate([angulos, extra])
            x = xc + signo * largo * np.cos(t).clip(0)**(2 / n)
            y = w(xc) * np.sin(t)**(2 / n)
            m = escalon(0.15, 1.45, t)
            puntas.append(np.stack([x, y, zn * (1 - m) + z(x) * m], 1))
        (f, r) = puntas
        s = (costados - c["costado"][0]) / (c["costado"][1] - c["costado"][0])
        x = f[-1, 0] + (r[-1, 0] - f[-1, 0]) * s
        lado = np.stack([x, w(x), z(x)], 1)
        return f[:J + 1], np.concatenate([f[J:], lado, r[J:][::-1]]), r[:J + 1]

    filas = [fila(k) for k in range(K + 1)]
    f, s, r = filas[K]
    xs = np.concatenate([[f[0, 0]], c["centro_morro"], centros, c["centro_cola"], [r[0, 0]]])
    assert len(xs) == I + 1 == len(s), (len(xs), I + 1, len(s))
    cols = np.array([0, 0.24, 0.47, 0.68, 0.845, 0.93, 1.0])
    perfil = 1 - cols**c.get("bombeo", 2.4)
    u = np.linspace(0, 1, I + 1)
    bf, br = (1 - u)**5, u**5
    linea = np.stack([xs, np.zeros(I + 1), centro(xs)], 1)
    linea[0], linea[-1] = f[0], r[0]
    T = np.zeros((I + 1, J + 1, 3))
    def loft(ce, co):
        g = np.zeros((J + 1, 3))
        g[:, 0] = ce[0] + (co[0] - ce[0]) * cols**2
        g[:, 1] = co[1] * cols
        g[:, 2] = co[2] + (ce[2] - co[2]) * perfil
        return g
    lf, lr = loft(linea[0], s[0]), loft(linea[-1], s[-1])
    for i in range(I + 1):
        T[i] = loft(linea[i], s[i]) + bf[i] * (f - lf) + br[i] * (r - lr)

    # cabina: la base es un trozo de esa tapa que sube hasta el techo
    cab = c["cabina"]
    ia, ib = (1 + len(extra) + cab[k] for k in ("desde", "hasta"))
    cintura, techo_y, techo_z = curva(cab["cintura"]), curva(cab["techo_ancho"]), curva(cab["techo"])
    v2 = cols[:jc + 1] / cols[jc]
    for i in range(ia, ib + 1):
        y = cintura(T[i, jc, 0])
        T[i, :jc + 1, 1] = y * v2
        T[i, jc + 1, 1] = y + cab.get("repisa", 0.022)
    xf, xr = cab["techo_x"]
    tt = np.array(cab.get("reparto") or np.linspace(0, 1, ib - ia + 1))
    R = np.zeros((ib - ia + 1, jc + 1, 3))
    for n, t in enumerate(tt):
        xm = xf + (xr - xf) * t
        pandeo = (1 - t) * cab["pandeo"][0] - t * cab["pandeo"][1]
        R[n, :, 0] = xm - pandeo * v2**2
        R[n, :, 1] = techo_y(R[n, :, 0]) * v2
        R[n, :, 2] = techo_z(xm) - cab["caida"] * v2**2.6
    alturas = cab.get("alturas", [0.05, 0.36, 0.7, 0.93])

    v, indice, caras, etiq, pl = [], {}, [], [], {}
    def punto(clave, p):
        if clave not in indice:
            indice[clave] = len(v)
            v.append(p)
        return indice[clave]
    # perímetro: (tramo, n) con las esquinas compartidas
    aro = [("f", j) for j in range(J)] + [("s", i) for i in range(I + 1)] + [("r", j) for j in range(J - 1, -1, -1)]
    def pared(k, q):
        tramo, n = q
        if k == K:
            i, j = {"f": (0, n), "s": (n, J), "r": (I, n)}[tramo]
            return punto(("t", i, j), T[i, j])
        return punto((k, *q), {"f": filas[k][0], "s": filas[k][1], "r": filas[k][2]}[tramo][n])
    for k in range(K):
        for a, b in zip(aro, aro[1:]):
            caras.append((pared(k, a), pared(k, b), pared(k + 1, b), pared(k + 1, a)))
            etiq.append(0)
    for k, dureza in c.get("pliegues", {}).items():
        for a, b in zip(aro, aro[1:]):
            pl[tuple(sorted((pared(k, a), pared(k, b))))] = dureza(a, b) if callable(dureza) else dureza
    for i in range(I):
        for j in range(J):
            if ia <= i < ib and j < jc:
                continue
            caras.append(tuple(punto(("t", *q), T[q]) for q in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))))
            etiq.append(1)
    anillo = [(ia, j) for j in range(jc + 1)] + [(i, jc) for i in range(ia + 1, ib)] + [(ib, j) for j in range(jc, -1, -1)]
    def cabina(m, q):
        if m == 0:
            return punto(("t", *q), T[q])
        b, a = T[q], R[q[0] - ia, q[1]]
        if m == len(alturas) + 1:
            return punto(("c", *q), a)
        t = alturas[m - 1]
        p = b + (a - b) * t
        panza = 4 * t * (1 - t)
        lat = v2[q[1]]
        p = p + np.array([(cab["panza"][1] if q[0] == ia else -cab["panza"][2] if q[0] == ib else 0) * panza * (1 - 0.6 * lat**2), cab["panza"][0] * panza * lat, 0])
        return punto(("p", m, *q), p)
    M = len(alturas) + 1
    for m in range(M):
        for a, b in zip(anillo, anillo[1:]):
            caras.append((cabina(m, a), cabina(m, b), cabina(m + 1, b), cabina(m + 1, a)))
            etiq.append(2)
    for i in range(ia, ib):
        for j in range(jc):
            caras.append(tuple(cabina(M, q) if q in anillo else punto(("c", *q), R[q[0] - ia, q[1]]) for q in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))))
            etiq.append(2)
    for a, b in zip(anillo, anillo[1:]):
        pl[tuple(sorted((cabina(0, a), cabina(0, b))))] = 0.5
    # montante delantero y luneta
    for q, d in (((ia, jc), cab.get("arista", (0.45, 0.2))[0]), ((ib, jc), cab.get("arista", (0.45, 0.2))[1])):
        for m in range(M):
            pl[tuple(sorted((cabina(m, q), cabina(m + 1, q))))] = d

    # el otro medio, para que el centro salga liso
    v = np.array(v)
    v[np.abs(v[:, 1]) < 1e-9, 1] = 0
    espejo, todos = {}, list(v)
    for i, p in enumerate(v):
        if p[1] == 0:
            espejo[i] = i
        else:
            espejo[i] = len(todos)
            todos.append(p * (1, -1, 1))
    n = len(caras)
    caras += [tuple(espejo[i] for i in reversed(q)) for q in caras[:n]]
    pl.update({tuple(sorted((espejo[a], espejo[b]))): d for (a, b), d in list(pl.items())})
    fina = subdividir(todos, caras, pl, c.get("nivel", 3), etiq + etiq)
    fina = fina.elegir(fina.V[fina.F].mean(1)[:, 1] > 0)
    fina.V[np.abs(fina.V[:, 1]) < 1e-6, 1] = 0
    arriba = fina.V[fina.F].mean(1)[:, 2].argmax()
    if fina.caras()[arriba, 2] < 0:
        fina.voltear()
    return fina



# ---------------------------------------------------------------- piezas comunes de la carrocería

class Posador:
    """Busca puntos de la chapa lanzando rayos."""

    def __init__(self, m):
        self.arbol = BVHTree.FromPolygons(m.V.tolist(), m.F.tolist())

    def __call__(self, vista, a, b):
        origen, rayo = {"lado": ((a, 3, b), (0, -1, 0)), "frente": ((4, a, b), (-1, 0, 0)), "detras": ((-4, a, b), (1, 0, 0)),
                        "arriba": ((a, b, 3), (0, 0, -1))}[vista]
        p, n, _, _ = self.arbol.ray_cast(Vector(origen), Vector(rayo))
        if p is None:
            raise ValueError(f"no hay chapa en {vista} {a} {b}")
        return np.array(p), np.array(n)


def empuje(d):
    return lambda v: v + np.array(d)


def embudo(d, escala, centro=None):
    """Empuja y encoge hacia el centro: paredes de faros y tomas de aire."""
    def f(v):
        c = v.mean(0) if centro is None else np.array(centro, float)
        if v[:, 1].min() < 1e-4:  # el hueco cruza el centro del coche
            c[1] = 0
        return c + (v - c) * escala + np.array(d)
    return f


def abultar(m, campo, direccion=None):
    """Desplaza la chapa por campo(V, N) a lo largo de la normal o de una dirección fija."""
    n, centro = m.por_vertice(), np.abs(m.V[:, 1]) < 1e-6
    d = campo(m.V, n)[:, None]
    m.V = m.V + d * (n if direccion is None else np.array(direccion, float))
    m.V[centro, 1] = 0  # el centro no se mueve de lado o las dos mitades se separan


def aletin(m, x0, labio, plano=0.03, caida=0.17, z0=RADIO, r0=PASO, tope=9.0):
    """Saca la aleta hasta y = labio alrededor de la rueda; `caida` es lo que tarda en volver a la chapa."""
    n = m.por_vertice()
    r = np.hypot(m.V[:, 0] - x0, m.V[:, 2] - z0)
    peso = (1 - escalon(r0 + plano, r0 + plano + caida, r)) * escalon(0.15, 0.6, n[:, 1])
    m.V[:, 1] += np.clip(labio - m.V[:, 1], 0, tope) * peso


def encadenar(v, aristas):
    """Ordena un borde abierto en caminos de puntos."""
    sig = {int(a): int(b) for a, b in aristas}
    inicios = [a for a in sig if a not in set(sig.values())] or [next(iter(sig))]
    caminos = []
    for a in inicios:
        c = [a]
        while c[-1] in sig and sig[c[-1]] != a:
            c.append(sig.pop(c[-1]))
        caminos.append(v[c])
    return caminos


def remuestrear(p, n):
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, p[:, k]) for k in range(3)], 1)


def faldon(camino, n, seccion, mat, color=None):
    """Barre `seccion(t)` = [(hacia fuera, altura)…] por el borde bajo de la carrocería."""
    p = remuestrear(camino, n)
    d = np.gradient(p[:, :2], axis=0)
    fuera = np.stack([d[:, 1], -d[:, 0]], 1)
    fuera /= np.linalg.norm(fuera, axis=1, keepdims=True)
    if (fuera[:, 1].sum() < 0):
        fuera = -fuera
    if p[0, 1] < 1e-3:  # en el centro del coche mira recto
        fuera[0] = (math.copysign(1, p[0, 0]), 0)
    if p[-1, 1] < 1e-3:
        fuera[-1] = (math.copysign(1, p[-1, 0]), 0)
    s = []
    for i, (q, o) in enumerate(zip(p, fuera)):
        s.append([(q[0] + o[0] * a, max(0, q[1] + o[1] * a) if q[1] < 1e-3 else q[1] + o[1] * a, z) for a, z in seccion(i / (n - 1))])
    return barrido(s, mat, color, grados=30)


def matricula(centro, inclina, delante):
    """Placa con su marco; la cara mira a +X o a -X."""
    marco = bloque((0.012, 0.345, 0.178), "plastico", bisel=0.004)
    y, z = 0.165, 0.0825
    cara = Malla([(0.0075, -y, -z), (0.0075, y, -z), (0.0075, y, z), (0.0075, -y, z)], [(0, 1, 2), (0, 2, 3)], "matricula",
                 uv=np.array([[(0, 0), (1, 0), (1, 1)], [(0, 0), (1, 1), (0, 1)]], float)).suavizar()
    m = unir([marco, cara]).mover(giro("y", -inclina))
    if not delante:
        m.mover(giro("z", 180))
    return m.mover(a=centro)


def proyector(p, r, lados, fondo=0.03):
    """Óptica redonda de faro: corona cromada y lente que emite."""
    return unir([
        torno([(r * 1.32, 0.010), (r * 1.22, 0.016), (r * 1.08, 0.008), (r * 1.0, -0.006), (r * 0.98, -fondo)], lados, "cromo").voltear(),
        torno([(0, 0.004), (r * 0.5, 0.000), (r * 0.85, -0.010), (r, -0.022)], lados, "faro").voltear(),
    ]).mover(a=p)


def piloto_redondo(p, r, lados):
    """Piloto de anillo: aro exterior, corona que luce, foso oscuro y centro que luce."""
    piezas = [
        torno([(r * 1.0, -0.002), (r * 0.94, 0.002), (r * 0.90, -0.012)], lados, "cromo", (0.12, 0.12, 0.13)).voltear(),
        torno([(r * 0.90, -0.012), (r * 0.84, 0.002), (r * 0.72, 0.006), (r * 0.60, 0.002), (r * 0.55, -0.014)], lados, "piloto").voltear(),
        torno([(r * 0.55, -0.014), (r * 0.42, -0.020), (r * 0.38, -0.012)], lados, "piloto", (0.09, 0.004, 0.005)).voltear(),
        torno([(r * 0.38, -0.012), (r * 0.30, -0.002), (0, 0.004)], lados, "piloto").voltear(),
    ]
    return unir(piezas).mover(giro("z", 180)).mover(a=p)


def escape(p, r, lados, largo=0.22, color=(0.42, 0.40, 0.40)):
    """Cola de escape hueca con el labio vuelto; sale hacia -X."""
    return unir([
        torno([(r * 0.93, largo), (r * 0.93, 0.02), (r * 1.05, 0.006), (r * 1.06, 0.0), (r * 1.02, -0.004), (r * 0.93, 0.0), (r * 0.88, 0.02)], lados, "cromo", color),
        torno([(r * 0.88, 0.02), (r * 0.86, largo * 0.8), (0, largo * 0.8)], lados, "escape"),
    ]).mover(a=p)


def perfil_ala(cuerda, grueso=0.11, curva_=0.07, n=9):
    """Perfil de alerón invertido: (avance, altura), con el borde de ataque en +."""
    t = (1 - np.cos(np.linspace(0, math.pi, n))) / 2
    g = 5 * grueso * (0.2969 * np.sqrt(t) - 0.126 * t - 0.3516 * t**2 + 0.2843 * t**3 - 0.1015 * t**4)
    c = -4 * curva_ * t * (1 - t)
    arriba, debajo = np.stack([0.5 - t, c + g], 1), np.stack([0.5 - t, c - g], 1)
    return np.concatenate([arriba, debajo[1:-1][::-1]]) * cuerda


def ala(x, z, media, cuerda, angulo, tramos=7, flecha=0.0, giro_punta=0.0, **k):
    p = perfil_ala(cuerda, **k)
    s = []
    for y in np.linspace(-media, media, tramos):
        a = math.radians(angulo + giro_punta * abs(y / media)**3)
        s.append([(x - flecha * abs(y / media)**2 + u * math.cos(a) - w * math.sin(a), y, z + u * math.sin(a) + w * math.cos(a)) for u, w in p])
    return barrido(s, "carbono", grados=40)


def placa(contorno, grosor, plano, mat, color=None):
    """Plancha recortada: contorno en (x, z), (y, z) o (x, y) y grosor en el eje que falta."""
    c = np.array(contorno, float)
    ejes = {"xz": (0, 2, 1), "yz": (1, 2, 0), "xy": (0, 1, 2)}[plano]
    s = []
    for d in (-grosor / 2, grosor / 2):
        q = np.zeros((len(c), 3))
        q[:, ejes[0]], q[:, ejes[1]], q[:, ejes[2]] = c[:, 0], c[:, 1], d
        s.append(q)
    return barrido(s, mat, color, grados=30)


# ---------------------------------------------------------------- pintura: mismas vistas que VIEWS en carbody.js

VISTA_UV = {"left": (0, 0, 1024, 304), "right": (0, 304, 1024, 304), "top": (0, 608, 1024, 432), "front": (0, 1040, 432, 304), "rear": (512, 1040, 432, 304)}


def campo_vista(n):
    """>0 donde manda la vista de arriba, y >0 donde mandan el frontal o la trasera."""
    x, y, z = np.abs(n[..., 0]), np.abs(n[..., 1]), np.abs(n[..., 2])
    return np.minimum(z - 0.95 * y, z - 0.6 * x), x - 1.1 * y


def uv_pintura(m, vista=None):
    """`vista` por triángulo: 1 arriba, 2 frontal o trasera, 3 lateral."""
    if vista is None:
        arriba, punta = campo_vista(m.caras())
        vista = np.where(arriba > 0, 1, np.where(punta > 0, 2, 3))
    p, c = m.V[m.F], m.V[m.F].mean(1)
    a_lo_largo, de_pie, de_lado = 0.5 - p[..., 0] / (1024 / 222), 1 - p[..., 2] * 222 / 304, 0.5 - p[..., 1] / (432 / 222)
    uv = np.zeros((len(m.F), 3, 2))
    for nombre, cual, a, b in (("top", vista == 1, a_lo_largo, de_lado), ("front", (vista == 2) & (c[:, 0] > 0), de_lado, de_pie),
                               ("rear", (vista == 2) & (c[:, 0] <= 0), de_lado, de_pie), ("left", (vista == 3) & (c[:, 1] > 0), a_lo_largo, de_pie),
                               ("right", (vista == 3) & (c[:, 1] <= 0), a_lo_largo, de_pie)):
        x, y, w, h = VISTA_UV[nombre]
        uv[cual] = np.stack([(x + 2 + a * (w - 4)) / 1024, (y + 2 + b * (h - 4)) / 1344], -1)[cual]
    return uv


def uv_metros(m):
    """Carbono, rejilla y demás: metros en el plano que más mira la cara."""
    n, p = np.abs(m.caras()), m.V[m.F]
    eje = n.argmax(1)
    return np.where((eje == 0)[:, None, None], p[..., [1, 2]], np.where((eje == 1)[:, None, None], p[..., [0, 2]], p[..., [0, 1]]))



# ---------------------------------------------------------------- habitáculo

def baquet():
    """Asiento de competición: una sección en U que recorre banqueta y respaldo."""
    camino = [(0.27, 0.13, 0.20, 0.05), (0.18, 0.12, 0.23, 0.09), (0.0, 0.08, 0.24, 0.10), (-0.10, 0.09, 0.24, 0.11), (-0.17, 0.20, 0.24, 0.12),
              (-0.23, 0.40, 0.25, 0.13), (-0.27, 0.56, 0.25, 0.11), (-0.29, 0.64, 0.19, 0.07), (-0.31, 0.74, 0.14, 0.06), (-0.33, 0.83, 0.11, 0.03)]
    c = np.array(camino)
    t = np.gradient(c[:, :2], axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    s = []
    for (x, z, w, h), (tx, tz) in zip(camino, t):
        nx, nz = tz, -tx  # hacia el ocupante
        if nz < 0 and nx < 0:
            nx, nz = -nx, -nz
        u = [(-w, h), (-w * 0.82, h), (-w * 0.62, 0.015), (0, 0), (w * 0.62, 0.015), (w * 0.82, h), (w, h), (w * 0.9, -0.045), (0, -0.06), (-w * 0.9, -0.045)]
        s.append([(x + nx * b, a, z + nz * b) for a, b in u])
    return barrido(s, "interior", (0.035, 0.035, 0.04), grados=45)


def casco(p):
    """Integral con visera ahumada."""
    n, k = 18, 12
    v, f = [], []
    for i in range(k + 1):
        a = math.pi * i / k
        for j in range(n):
            b = 2 * math.pi * j / n
            x, y, z = math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), math.cos(a)
            menton = max(0, -z - 0.1) * max(0, x) * 0.22
            v.append((0.145 * x + menton * 0.4, 0.122 * y, 0.142 * z * (0.92 if z < 0 else 1)))
    for i in range(k):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            f += [(a, a + n, b + n), (a, b + n, b)]
    m = Malla(v, f, "casco").orientar()
    visera, resto = partir(m, lambda q: np.maximum(np.abs(q[:, 2] - 0.008) - 0.040, 0.035 - q[:, 0]))
    copiar_normales(visera, m.suavizar(60))
    copiar_normales(resto, m)
    m = unir([visera.pintar("plastico", (0.01, 0.01, 0.012)), resto])
    return m.mover(a=p)


def piloto(x, y, z, volante):
    """Conductor sentado con las manos en el volante; (x, y, z) es la cadera."""
    ropa = (0.05, 0.05, 0.06)
    def elipse(px, pz, a, b, n=10):
        t = np.arange(n) / n * 2 * math.pi
        return [(px + b * math.cos(q), y + a * math.sin(q), pz) for q in t]
    torso = barrido([elipse(x, z, 0.15, 0.10), elipse(x - 0.04, z + 0.2, 0.15, 0.11), elipse(x - 0.09, z + 0.36, 0.20, 0.10),
                     elipse(x - 0.11, z + 0.43, 0.15, 0.08), elipse(x - 0.11, z + 0.50, 0.06, 0.06)], "interior", ropa, grados=70)
    piezas = [torso, casco((x - 0.075, y, z + 0.625))]
    for s in (-1, 1):
        mano = (volante[0] - 0.01, volante[1] + s * 0.155, volante[2] + 0.03)
        codo = (x + 0.14, y + s * 0.25, z + 0.16)
        piezas += [tubo(doblar([(x - 0.09, y + s * 0.18, z + 0.36), codo, mano], 0.08), 0.042, "interior", ropa, 7),
                   suave((0.07, 0.05, 0.08), "interior", (0.02, 0.02, 0.02), 1, 0.2).mover(a=mano)]
    return unir(piezas)


def volante(p, inclina=24):
    r = 0.165
    aro = [(0, r * math.cos(a), r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 21)]
    piezas = [tubo(aro, 0.014, "interior", (0.02, 0.02, 0.022), 6, tapas=False), torno([(0.045, 0.02), (0.045, -0.012), (0, -0.018)], 12, "interior")]
    for g in (90, 210, 330):
        piezas.append(bloque((0.006, 0.135, 0.028), "disco", (0.25, 0.25, 0.27), 0.002).mover(a=(0.012, 0.09, 0)).mover(giro("x", g + 90)))
    piezas.append(tubo([(0.01, 0, 0), (0.35, 0, 0)], 0.022, "interior"))
    return unir(piezas).mover(giro("y", inclina)).mover(a=p)


def habitaculo(f, fina, ventanas, posar):
    h = f["dentro"]
    cab = fina.elegir(fina.E == 2)
    aro = cab.V[np.unique(bordes(cab, lambda v: v[:, 1] > 1e-4))]
    base = aro[np.argsort(np.arctan2(aro[:, 1], aro[:, 0] - aro[:, 0].mean()))]  # de delante a detrás
    base = remuestrear(base, 28)
    base[0, 1] = base[-1, 1] = 0
    aristas = np.stack([np.arange(27), np.arange(1, 28)], 1)
    cx = base[:, 0].mean()
    dentro = lambda k, z: lambda v: np.stack([cx + (v[:, 0] - cx) * k, v[:, 1] * k, np.full(len(v), z) if z else v[:, 2] - 0.02], 1)
    cuba, (ult, inv) = extruir(base, aristas, [dentro(0.97, None), dentro(0.93, 0.62), dentro(0.93, 0.26)], "interior", grados=30)
    suelo = tapar(ult, inv, "interior", centro=(cx, 0, 0.26))
    # la cara buena de la cuba es la de dentro
    medio = [q.orientar(False, (cx, 0, 0.6)) for q in (cuba,)] + [suelo if suelo.caras()[:, 2].mean() > 0 else suelo.voltear()]
    x = h["bandeja"]
    trozo = base[base[:, 0] < x] * (1, 0.97, 1)
    if len(trozo) > 2:
        trozo = np.concatenate([[(x, 0, trozo[0, 2])], [(x, trozo[0, 1], trozo[0, 2])], trozo]) - (0, 0, 0.035)
        abanico = Malla(np.concatenate([trozo, [((x + trozo[-1, 0]) / 2, 0, trozo[:, 2].mean())]]),
                        [(i, i + 1, len(trozo)) for i in range(len(trozo) - 1)], "interior").suavizar(60)
        medio.append(abanico if abanico.caras()[:, 2].mean() > 0 else abanico.voltear())
    forro = cab
    for v in ventanas:
        _, forro = recortar(forro, v, 0.012, 0)
    forro = aligerar(forro, 420)
    n = forro.por_vertice()
    forro.V -= n * 0.02
    medio.append(forro.voltear().pintar("interior").suavizar(50))

    # salpicadero de lado a lado, visera de relojes y consola
    sx, sz, sy = h["salpicadero"]
    corte = [(0, 0), (-0.32, 0.035), (-0.41, 0.02), (-0.44, -0.03), (-0.41, -0.10), (-0.36, -0.13), (-0.30, -0.26), (0, -0.30)]
    entero = [barrido([[(sx + a * k, y, sz + b) for a, b in corte] for y, k in ((-sy, 0.8), (-sy * 0.8, 1), (sy * 0.8, 1), (sy, 0.8))], "interior", (0.03, 0.03, 0.033), grados=35)]
    py = -h["asiento"][1]
    entero.append(suave((0.17, 0.30, 0.09), "interior", (0.02, 0.02, 0.022), 1, 0.3).mover(a=(sx - 0.36, py, sz + 0.045)))
    entero.append(bloque((0.75, 0.16, 0.22), "interior", bisel=0.02).mover(a=(sx - 0.65, 0, 0.36)))
    for k in range(3):
        entero.append(torno([(0.026, 0.05), (0.032, 0), (0.028, -0.004)], 10, "plastico").mover(a=(sx - 0.27, -0.09 + 0.09 * k, sz + 0.07)))
        entero.append(torno([(0.028, -0.002), (0, -0.002)], 10, "disco", (0.3, 0.32, 0.35)).mover(a=(sx - 0.27, -0.09 + 0.09 * k, sz + 0.07)))
    ax, ay, az = h["asiento"]
    for lado in (-1, 1):
        entero.append(baquet().mover(a=(ax, lado * ay, az)))
    vol = (sx - 0.50, py, sz - 0.03)
    entero += [volante(vol), piloto(ax - 0.07, py, az + 0.12, vol)]

    # jaula antivuelco
    q = h["jaula"]
    color = f.get("color_jaula", (0.45, 0.45, 0.47))
    t = lambda puntos, r=0.019: tubo(doblar(puntos, 0.09), r, "plastico", color, 7)
    xa, za, ya, yb = q["arco"]
    entero.append(t([(xa, -yb, 0.3), (xa, -yb, 0.78), (xa, -ya, za), (xa, ya, za), (xa, yb, 0.78), (xa, yb, 0.3)]))
    entero.append(t([(xa, -yb * 0.97, 0.76), (xa, yb * 0.97, 0.76)]))
    entero.append(t([(xa, -yb * 0.95, 0.74), (xa, ya * 0.95, za - 0.02)], 0.017))
    for lado in (-1, 1):
        entero.append(t([(xa, lado * ya, za - 0.01), *[(a, lado * b, c) for a, b, c in q["delante"]]]))
        entero.append(t([(xa, lado * ya * 0.95, za - 0.03), (q["atras"][0], lado * ya, q["atras"][1])]))
    return medio, entero


# ---------------------------------------------------------------- carrocería completa

EN_CABINA = {"lado": lambda c, n, e: (e == 2) & (n[:, 1] > 0.3), "frente": lambda c, n, e: (e == 2) & (n[:, 0] > 0.25) & (n[:, 2] > 0.1),
             "detras": lambda c, n, e: (e == 2) & (n[:, 0] < -0.12) & (n[:, 2] > 0.1)}


def espejo(lista):
    return [q for m in lista for q in (m, m.reflejo())]


def carroceria(f, lejos=False):
    """Devuelve (opaco, cristales, datos). `lejos` hace la versión de pocos triángulos."""
    fina = jaula(f)
    for a in f["aletas"]:
        aletin(fina, **a)
    for campo, direccion in f.get("esculpir", []):
        abultar(fina, campo, direccion)
    fina.suavizar(32)
    posar = Posador(fina)
    medio, entero, cristal = [], [], []
    lados = 8 if lejos else 20
    parte = lambda n, minimo=4: max(minimo, n // 5) if lejos else n

    ruedas = [(x, r) for x, r in ((f["front"], f.get("paso", PASO)), (f["rear"], f.get("paso", PASO)))]
    b = fina
    for x, r in ruedas:
        _, b = recortar(b, Forma("lado", circulo(x, RADIO, r, 24 if lejos else 72)), 0, 0 if lejos else 1)
    ventanas = [Forma(v, redondear(p, r), EN_CABINA[v]) for v, p, r in f["ventanas"]]

    def incrustar(forma, crece, hunde, mat, objetivo, color=None, menos=None):
        """Trozo de chapa con otro material, hundido bajo la superficie."""
        q, _ = recortar(fina, forma, crece, 1)
        if menos is not None:
            _, q = recortar(q, forma, menos, 1)
        q = aligerar(q, parte(objetivo, 12), fina)
        q.V = q.V - q.por_vertice() * hunde
        return q.pintar(mat, color)

    # ventanas: junta negra al ras y cristal un poco más hundido
    for forma in ventanas:
        tris = {"lado": 260, "frente": 420, "detras": 300}[forma.vista]
        _, b = recortar(b, forma, 0.015, 1)
        if lejos:
            medio.append(incrustar(forma, 0.02, 0.0015, "cristal", tris))
            continue
        junta = incrustar(forma, 0.021, 0.0012, "goma", tris, menos=0.0)
        borde = bordes(junta, lambda v: np.abs(forma.distancia(v + junta.por_vertice() * 0.0012)) < 0.006)
        n = junta.por_vertice()[np.unique(borde)]
        canto, _ = extruir(junta.V, borde, [lambda v: v - n * 0.007], "goma")
        medio += [junta, canto]
        cristal.append(incrustar(forma, 0.006, 0.0065, "cristal", tris))

    # paneles pintados de negro o carbono (base del parabrisas, molduras…)
    for d in f.get("paneles", []):
        forma = Forma(d["vista"], redondear(d["puntos"], d.get("radio", 0.015)), d.get("zona"))
        _, b = recortar(b, forma, 0, 1)
        medio.append(incrustar(forma, 0.005, d.get("hunde", 0.004), d["mat"], d.get("tris", 160), d.get("color")))

    huecos = []
    for d in f["huecos"]:
        forma = Forma(d["vista"], d["puntos"] if d.get("listo") else redondear(d["puntos"], d.get("radio", 0.02)), d.get("zona"))
        _, b = recortar(b, forma, 0, 0 if lejos else 1 if d.get("grande") else 2)
        huecos.append((d, forma))

    # chapa: se corta por donde cambia la vista de la pintura para que el vinilo no haga dientes
    b = aligerar(b, 1000 if lejos else f.get("tris", 5200))
    copiar_normales(b, fina)
    nv = np.zeros_like(b.V)
    for k in range(3):
        np.add.at(nv, b.F[:, k], b.N[:, k])
    b.V = np.concatenate([b.V, nv / np.maximum(np.linalg.norm(nv, axis=1, keepdims=True), 1e-9)], 1)
    arriba, resto = partir(b, lambda v: -campo_vista(v[:, 3:])[0])
    punta, lado = partir(resto, lambda v: -campo_vista(v[:, 3:])[1])
    trozos = []
    for vista, q in ((1, arriba), (2, punta), (3, lado)):
        q.V = q.V[:, :3]
        copiar_normales(q, fina)
        q.E[:] = vista
        trozos.append(q)
    b = unir(trozos)
    b.UV = None
    _, uno = np.unique(np.round(b.V, 6), axis=0, return_index=True)  # vuelve a soldar los trozos
    _, inv = np.unique(np.round(b.V, 6), axis=0, return_inverse=True)
    b.V, b.F = b.V[uno], inv.reshape(-1)[b.F]
    if "bicolor" in f:  # bajos en negro satinado, como los cupés de los 80
        abajo, encima = partir(b, lambda v: v[:, 2] - f["bicolor"])
        for q in (abajo, encima):
            copiar_normales(q, fina)
        uv = [uv_pintura(q, q.E) for q in (abajo, encima)]
        abajo.UV, encima.UV = uv
        b = unir([abajo.pintar("plastico"), encima])
        _, uno, inv = np.unique(np.round(b.V, 6), axis=0, return_index=True, return_inverse=True)
        b.V, b.F, b.UV = b.V[uno], inv.reshape(-1)[b.F], None
    chapa = [b, b.reflejo()]
    for q in chapa:
        q.UV = uv_pintura(q, q.E)

    # pasos de rueda: dobladillo pintado y cubo oscuro hasta dentro
    for x, r in ruedas:
        borde = bordes(b, lambda v: np.abs(np.hypot(v[:, 0] - x, v[:, 2] - RADIO) - r) < 0.006)
        hacia = lambda k, y: lambda v: np.stack([x + (v[:, 0] - x) * k, np.full(len(v), y) if y else v[:, 1] - 0.012, RADIO + (v[:, 2] - RADIO) * k], 1)
        labio, (v, inv) = extruir(b.V, borde, [hacia(1.0, None), lambda v: hacia(1.03, None)(v)], "pintura")
        cubo, (v, inv) = extruir(v, inv, [hacia(1.0, f.get("fondo_rueda", 0.5))], "bajos")
        medio += [labio, cubo, tapar(v, inv, "bajos", centro=(x, f.get("fondo_rueda", 0.5), RADIO))]
    es_arco = lambda v: np.min([np.abs(np.hypot(v[:, 0] - x, v[:, 2] - RADIO) - r) for x, r in ruedas], 0) < 0.006
    es_hueco = lambda v: np.min([np.abs(h.distancia(v)) for _, h in huecos], 0) < 0.004
    bajo = bordes(b, lambda v: (v[:, 2] < 0.36) & ~(es_arco(v) & (v[:, 2] > 0.21)) & (v[:, 1] >= 0) & ~es_hueco(v))
    medio.append(extruir(b.V, bajo, [lambda v: np.stack([v[:, 0], v[:, 1] * 0, v[:, 2] - 0.01], 1)], "bajos")[0])
    entero.append(bloque((f["front"] - f["rear"] + 1.0, 1.02, 0.03), "bajos").mover(a=((f["front"] + f["rear"]) / 2, 0, 0.165)))

    # huecos: faros, bocas, pilotos y tomas
    for d, forma in huecos:
        borde = bordes(b, lambda v: np.abs(forma.distancia(v)) < 0.007)
        if not len(borde):
            raise ValueError(f"hueco sin borde: {d['puntos'][:2]}")
        rumbo = np.array({"frente": (-1, 0, 0), "detras": (1, 0, 0), "lado": (0, -1, 0), "arriba": (0, 0, -1)}[d["vista"]], float)
        hondo, k = d["hondo"], d.get("encoge", 0.93)
        labio, (v, inv) = extruir(b.V, borde, [embudo(rumbo * 0.005, 0.992)] if not lejos else [embudo(rumbo * 0.002, 0.999)], "plastico" if v_media(b, borde) < f.get("bicolor", 0) else "pintura")
        pared, (v, inv) = extruir(v, inv, [embudo(rumbo * hondo, k)], d.get("pared", "plastico"), d.get("color_pared"))
        medio += [labio, pared, tapar(v, inv, d.get("fondo", "rejilla"), d.get("color_fondo"))]
        if "lente" in d and not lejos:  # de lejos el cristal es opaco y taparía las luces
            cristal.append(incrustar(forma, 0.001, 0.0035, "cristal", d.get("tris_lente", 200), d["lente"]))
        for mat, puntos, color in d.get("zonas", []):  # secciones de piloto: trozos de la propia chapa hundidos
            medio.append(incrustar(Forma(d["vista"], redondear(puntos, 0.012)), 0, 0.004 if lejos else 0.014, mat, 60, color))
        for op in d.get("opticas", []):
            tipo, y, z, r = op[:4]
            p, _ = posar(d["vista"], y, z)
            p = p + rumbo * (op[4] if len(op) > 4 else 0.03)
            if tipo == "proyector":
                medio.append(proyector(p, r, lados) if not lejos else torno([(r, 0), (0, 0.01)], 8, "faro").orientar(True, (0, 0, 0.5)).mover(a=p))
            elif tipo == "redondo":
                medio.append(piloto_redondo(p, r, 24) if not lejos else torno([(r, 0), (r * 0.5, 0), (0, 0)], 12, "piloto").voltear().mover(giro("z", 180)).mover(a=p))
        for mat, puntos, saca in d.get("barras", []):  # tiras de luz siguiendo la chapa
            c = np.array([posar(d["vista"], *q)[0] + rumbo * saca for q in puntos])
            medio.append(tubo(c, 0.0075, mat, lados=4 if lejos else 6))

    datos = {"faros": [], "pilotos": [], "escapes": []}
    for d, _ in huecos:
        centros = [("piloto", *np.mean(puntos, 0)) for mat, puntos, _ in d.get("zonas", []) if mat == "piloto"]
        for op in [*d.get("opticas", []), *centros]:
            p, _ = posar(d["vista"], op[1], op[2])
            for s in (1, -1):
                datos["faros" if op[0] == "proyector" else "pilotos"].append([float(p[0]), float(p[2]), float(-s * p[1])])

    camino = max(encadenar(fina.V, bordes(fina, lambda v: v[:, 2] < 0.36)), key=len)
    camino = camino if camino[0, 0] > 0 else camino[::-1]
    centro = np.nonzero(camino[:, 1] < 1e-6)[0]  # el corte por el centro del coche no es borde bajo
    camino = camino[max([i for i in centro if camino[i, 0] > 0], default=0):min([i for i in centro if camino[i, 0] < 0], default=len(camino)) + 1]
    f["equipar"](f, fina, posar, camino, medio, entero, cristal, datos, lejos)
    if not lejos:
        a, c = habitaculo(f, fina, ventanas, posar)
        medio += a
        entero += c
    opaco = chapa + espejo(medio) + entero
    return opaco, espejo(cristal), datos


def v_media(m, aristas):
    return m.V[np.unique(aristas), 2].mean()


def bajos_carbono(f, camino, medio, lejos, labio=None, talon=None, luz=True):
    """Labio delantero y taloneras que siguen el borde de la carrocería, con la tira de neón debajo."""
    n = (lambda k: max(4, k // 3)) if lejos else (lambda k: k)
    paso = f.get("paso", PASO)
    delante = camino[camino[:, 0] > f["front"] + paso + 0.015]
    lado = camino[(camino[:, 0] < f["front"] - paso - 0.01) & (camino[:, 0] > f["rear"] + paso + 0.01)]
    atras = camino[camino[:, 0] < f["rear"] - paso - 0.015]
    medio.append(faldon(delante, n(18), labio, "carbono"))
    medio.append(faldon(lado, n(10), talon, "carbono"))
    if luz:
        tira = lambda z, a: lambda t: [(a, z), (a + 0.02, z), (a + 0.02, z + 0.014), (a, z + 0.014)]
        medio.append(faldon(delante[4:], n(12), tira(0.078, -0.035), "neon"))
        medio.append(faldon(lado, n(6), tira(0.082, -0.03), "neon"))
        medio.append(faldon(atras, n(10), tira(0.16, -0.06), "neon"))


def retrovisor(p, tam, medio, base, color=None, lejos=False):
    x, y, z = tam
    m = suave((x, y, z), "pintura", nivel=1 if lejos else 2, pliegue=0.35, deformar=lambda a, b, c: (a * (1 if a < 0 else 0.55), b, c * (1 if a < 0 else 0.7)))
    m.UV = None
    medio.append(m.mover(giro("z", -8)).mover(a=p))
    if not lejos:
        medio.append(suave((0.006, y * 0.84, z * 0.78), "cromo", (0.25, 0.27, 0.3), 1, 0.6).mover(giro("z", -8)).mover(a=np.array(p) - (x * 0.47, 0, 0)))
        medio.append(tubo([base, (np.array(base) + p) / 2 + (0, 0, -0.012), np.array(p) + (0.01, -y * 0.3, -z * 0.25)], 0.016, "plastico", lados=6))


def manilla(posar, x, z, medio, largo=0.15):
    p, n = posar("lado", x, z)
    g = math.degrees(math.asin(np.clip(n[2], -1, 1)))
    medio.append(bloque((largo + 0.03, 0.006, 0.042), "plastico", bisel=0.002).mover(giro("x", g)).mover(a=p))
    medio.append(bloque((largo, 0.022, 0.022), "pintura", bisel=0.006).mover(giro("x", g)).mover(a=p + n * 0.012 + (0, 0, 0.004)))


def intercooler(x, y, z0, z1, filas, entero):
    """Panal de aluminio detrás de la boca, con sus depósitos a los lados."""
    entero.append(bloque((0.03, y * 2, z1 - z0), "rejilla").mover(a=(x - 0.03, 0, (z0 + z1) / 2)))
    paso = (z1 - z0) / filas
    for i in range(filas):
        entero.append(bloque((0.045, y * 2, paso * 0.45), "cromo", (0.42, 0.43, 0.45), 0.003).mover(a=(x - 0.012, 0, z0 + (i + 0.5) * paso)))
    for s in (-1, 1):
        entero.append(suave((0.08, 0.09, (z1 - z0) * 1.06), "cromo", (0.42, 0.43, 0.45), 1, 0.4).mover(a=(x - 0.015, s * (y + 0.035), (z0 + z1) / 2)))


def lamas(posar, vista, puntos, largo, medio, giro_=35, ancho=0.05, hundir=0.012):
    """Persianas de las salidas de aire, [(a, b)…] en la vista."""
    for a, b in puntos:
        p, n = posar(vista, a, b)
        if vista == "arriba":
            m = bloque((ancho, largo, 0.004), "plastico", bisel=0.001).mover(giro("y", giro_))
        else:
            m = bloque((ancho, 0.004, largo), "plastico", bisel=0.001).mover(giro("z", giro_))
        medio.append(m.mover(a=p - n * hundir))


def limpias(posar, pares, entero):
    """Limpiaparabrisas: brazo y escobilla posados en el cristal, [(pie, punta)…] en (y, z)."""
    for (y0, z0), (y1, z1) in pares:
        def en(y, z, s):
            p, n = posar("frente", abs(y), z)
            return p * (1, math.copysign(1, y), 1) + n * (1, math.copysign(1, y), 1) * s
        c = [en(y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, 0.012) for t in np.linspace(0, 1, 5)]
        entero.append(tubo(c, 0.007, "plastico", lados=5))
        entero.append(tubo([en(y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, 0.004) for t in np.linspace(0.3, 1.25, 6)], 0.006, "goma", lados=4))


# ---------------------------------------------------------------- ruedas: eje en Y, cara buena hacia -Y

R_LLANTA = 0.243


def neumatico(lados, lejos=False):
    h = ANCHO_RUEDA / 2
    if lejos:
        perfil = [(R_LLANTA - 0.008, -h + 0.02), (0.29, -h), (RADIO, -h + 0.03), (RADIO, h - 0.03), (0.29, h), (R_LLANTA - 0.008, h - 0.02)]
        return torno(perfil, lados, "goma", eje="y", grados=60)
    flanco = [(R_LLANTA - 0.010, -h + 0.020), (R_LLANTA + 0.004, -h + 0.010), (0.262, -h + 0.0035), (0.266, -h + 0.0005), (0.274, -h + 0.0005),
              (0.278, -h + 0.002), (0.302, -h + 0.003), (0.318, -h + 0.010), (0.3295, -h + 0.024), (0.3335, -h + 0.038)]
    surco = lambda y: [(0.3345, y - 0.0055), (0.3265, y - 0.004), (0.3265, y + 0.004), (0.3345, y + 0.0055)]
    banda = [q for y in (-0.05, 0.0, 0.05) for q in surco(y)]
    m = torno(flanco + banda + [(r, -y) for r, y in flanco[::-1]], lados, "goma", eje="y", grados=32)
    # tacos del hombro: muescas alternas
    r, giro_ = np.hypot(m.V[:, 0], m.V[:, 2]), np.arange(len(m.V)) % lados
    borde = (r > 0.329) & (np.abs(m.V[:, 1]) > 0.08) & (giro_ % 3 == 0)
    m.V[borde] *= np.array([1, 1, 1]) - np.array([1, 0, 1]) * 0.016
    return m.suavizar(32)


def radio_llanta(angulo, estaciones, bisel=0.3, torcer=0.0):
    """Un radio: [(radio, ancho, cara, grueso)…] con la cara en y y los cantos matados."""
    s = []
    for r, w, y, g in estaciones:
        a = w / 2
        c = min(a * bisel, 0.006)
        t = torcer * (r - 0.05)
        s.append([(r, y + g, -a * 1.05 + t), (r, y + c, -a + t), (r, y, -a + c + t), (r, y, a - c + t), (r, y + c, a + t), (r, y + g, a * 1.05 + t)])
    m = barrido(np.array(s)[..., [0, 1, 2]], "llanta", cerrada=False, grados=35)
    c = m.V[m.F].mean(1)
    if (m.caras()[:, 1][np.abs(m.caras()[:, 1]) > 0.9]).mean() > 0:
        m.voltear()
    return m.suavizar(35).mover(giro("y", math.degrees(angulo)))


def rueda(estilo, lejos=False):
    h = ANCHO_RUEDA / 2
    n = 18 if lejos else 48
    piezas = [neumatico(n, lejos)]
    hondo = {"multi": 0.045, "doble": 0.055, "malla": 0.06, "estrella": 0.095}[estilo]  # garganta
    yc = -h + hondo
    if lejos:
        piezas.append(torno([(0.247, -h + 0.008), (0.232, -h + 0.02), (0.222, yc + 0.03)], n, "llanta", eje="y").orientar(False, (0, 0.5, 0)))
    else:
        piezas.append(torno([(R_LLANTA + 0.001, -h + 0.016), (R_LLANTA + 0.006, -h + 0.007), (R_LLANTA + 0.002, -h + 0.002), (R_LLANTA - 0.006, -h + 0.004),
                             (R_LLANTA - 0.010, -h + 0.012), (0.2275, -h + 0.022), (0.224, yc + 0.006), (0.215, yc + 0.018), (0.208, 0.0), (0.208, h - 0.03)],
                            n, "llanta", eje="y"))
    llanta = piezas[-1]
    c = llanta.V[llanta.F].mean(1)
    if ((llanta.caras() * (c * (-1, 0, -1) + (0, -0.05, 0))).sum(1)).sum() < 0:
        llanta.voltear()
        llanta.suavizar(40)
    disco = [(0.03, -0.02), (0.085, -0.02), (0.088, 0.0), (0.168, 0.0), (0.170, 0.004)]
    d = torno([(r, y + 0.012) for r, y in disco], 16 if lejos else 40, "disco", eje="y")
    if d.caras()[:, 1].mean() > 0:
        d.voltear()
    piezas.append(d)
    # fondo negro para que no se vea el otro lado
    f = torno([(0.150 if not lejos else 0.1, 0.05), (0.215, 0.05)], 16 if lejos else 24, "bajos", eje="y")
    piezas.append(f if f.caras()[:, 1].mean() < 0 else f.voltear())
    radios = []
    if estilo == "multi":
        N = 7 if lejos else 10
        for i in range(N):
            est = [(0.045, 0.036, yc + 0.022, 0.03), (0.09, 0.021, yc + 0.016, 0.03), (0.15, 0.0165, yc + 0.006, 0.026), (0.20, 0.018, yc - 0.004, 0.024), (0.2265, 0.030, yc - 0.012, 0.022)]
            radios.append((i / N, est, 0))
    elif estilo == "doble":
        N = 6
        for i in range(N):
            for s in (-1, 1):
                est = [(0.05, 0.034, yc + 0.012, 0.035), (0.10, 0.020, yc + 0.008, 0.032), (0.16, 0.018, yc + 0.002, 0.028), (0.225, 0.024, yc - 0.012, 0.024)]
                radios.append((i / N + s * 0.034, est, s * 0.035))
    elif estilo == "malla":
        N = 6 if lejos else 10
        for i in range(N):
            for s in (-1, 1):
                est = [(0.05, 0.022, yc + 0.018, 0.028), (0.11, 0.013, yc + 0.010, 0.026), (0.17, 0.012, yc + 0.002, 0.022), (0.226, 0.016, yc - 0.010, 0.02)]
                radios.append((i / N, est, s * 0.36))
    else:
        N = 4
        for i in range(N):
            est = [(0.04, 0.085, yc + 0.012, 0.04), (0.10, 0.092, yc + 0.006, 0.036), (0.16, 0.105, yc + 0.003, 0.03), (0.224, 0.150, yc + 0.002, 0.022)]
            radios.append((i / N, est, 0))
    for vuelta, est, tuerce in radios:
        if lejos:
            est = [est[0], est[-1]]
            a, z = est
            tr = lambda e: tuerce * (e[0] - 0.05)
            q = [(a[0], a[2], -a[1] / 2 + tr(a)), (z[0], z[2], -z[1] / 2 + tr(z)), (z[0], z[2], z[1] / 2 + tr(z)), (a[0], a[2], a[1] / 2 + tr(a))]
            m = Malla(q, [(0, 1, 2), (0, 2, 3)], "llanta")
            piezas.append((m if m.caras()[0, 1] < 0 else m.voltear()).suavizar().mover(giro("y", vuelta * 360)))
        else:
            piezas.append(radio_llanta(vuelta * 2 * math.pi, est, torcer=tuerce))
    if estilo == "estrella" and not lejos:  # aligeramientos entre brazos
        for i in range(4):
            m = torno([(0.026, -0.0015), (0, -0.0015)], 14, "bajos", eje="y").mover(a=(0.165, yc + 0.0035, 0))
            piezas.append((m if m.caras()[0, 1] < 0 else m.voltear()).mover(giro("y", i * 90)))
    # buje, tapa y tuercas
    buje = torno([(0.066, yc + 0.045), (0.064, yc + 0.014), (0.058, yc + 0.009), (0.034, yc + 0.009), (0.031, yc + 0.002), (0.026, yc - 0.004), (0, yc - 0.005)],
                 10 if lejos else 24, "llanta", eje="y")
    piezas.append(buje if buje.caras()[:, 1].sum() < 0 else buje.voltear())
    piezas[-1].suavizar(35)
    if not lejos:
        for i in range(5):
            t = torno([(0.0085, 0.012), (0.0085, -0.010), (0.006, -0.013), (0, -0.013)], 6, "cromo", (0.5, 0.5, 0.52), eje="y", grados=25)
            piezas.append(t.orientar(True, (0, 0, 0)).suavizar(25).mover(a=(0.047, yc + 0.009, 0)).mover(giro("y", i * 72 + 18)))
        for k, r in enumerate((0.107, 0.128, 0.149)):  # taladros del disco
            for i in range(14):
                t = torno([(0.0042, 0.0), (0, 0.0)], 5, "goma", eje="y").mover(a=(r, 0.0112, 0))
                piezas.append((t if t.caras()[0, 1] < 0 else t.voltear()).mover(giro("y", (i + k / 3) * 360 / 14)))
        valvula = tubo([(0.216, yc - 0.002, 0), (0.200, yc - 0.022, 0)], 0.0035, "goma", lados=5).mover(giro("y", 12))
        piezas.append(valvula)
    return piezas


def pinza(color):
    """Pinza de freno: arco macizo que abraza el disco."""
    s = []
    for a in np.radians(np.linspace(-27, 27, 7)):
        k = 0.004 if abs(a) > 0.45 else 0
        perfil = [(0.118 + k, -0.026), (0.124 + k, -0.036 + k), (0.170 - k, -0.036 + k), (0.186 - k, -0.024), (0.186 - k, 0.055), (0.118 + k, 0.055)]
        s.append([(r * math.cos(a), y, r * math.sin(a)) for r, y in perfil])
    cuerpo = barrido(s, "plastico", color, grados=35)
    tornillos = [torno([(0.012, 0), (0.012, -0.006), (0, -0.007)], 8, "cromo", (0.5, 0.5, 0.52), eje="y").orientar(True, (0, 0.1, 0)).mover(a=(0.148, -0.034, z)) for z in (-0.036, 0.036)]
    return [unir([cuerpo, *tornillos]).mover(giro("y", -35))]


# ---------------------------------------------------------------- salida

def terminar(mallas):
    """Una sola malla con todas las UV puestas."""
    m = unir(mallas)
    falta = np.isnan(m.UV[:, 0, 0])
    pintura = m.M == 0
    m.UV[falta & pintura] = uv_pintura(m)[falta & pintura]
    m.UV[falta & ~pintura] = uv_metros(m)[falta & ~pintura]
    assert np.isfinite(m.V).all() and np.isfinite(m.N).all() and np.isfinite(m.UV).all(), "vértices sin valor"
    a, b, c = (m.V[m.F[:, i]] for i in range(3))
    return m.elegir(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10)


def materiales_blender():
    for nombre, (_, color) in MATERIALES.items():
        if nombre not in bpy.data.materials:
            bpy.data.materials.new(nombre).diffuse_color = (*color, 1)


def objeto(m, nombre):
    """Malla propia → objeto de Blender con normales, UV y color por esquina."""
    materiales_blender()
    malla = bpy.data.meshes.new(nombre)
    malla.from_pydata(m.V.tolist(), [], m.F.tolist())
    for n in NOMBRES:
        malla.materials.append(bpy.data.materials[n])
    malla.polygons.foreach_set("material_index", m.M.astype(np.int32))
    malla.polygons.foreach_set("use_smooth", np.ones(len(m.F), bool))
    uv = malla.uv_layers.new(name="UV")
    uv.data.foreach_set("uv", m.UV.reshape(-1).astype(np.float32))
    tinte = malla.color_attributes.new("Tinte", "FLOAT_COLOR", "CORNER")
    tinte.data.foreach_set("color", np.repeat(np.concatenate([m.C, np.ones((len(m.C), 1))], 1), 3, 0).reshape(-1).astype(np.float32))
    malla.normals_split_custom_set(m.N.reshape(-1, 3).tolist())
    o = bpy.data.objects.new(nombre, malla)
    bpy.context.scene.collection.objects.link(o)
    return o


def piezas_de(nombre):
    f = FICHAS[nombre]
    opaco, cristal, datos = carroceria(f)
    lejano, _, _ = carroceria(f, True)
    datos.update({k: f[k] for k in ("front", "rear", "track", "juntas")})
    datos["ventanas"] = [np.round(redondear(p, r), 3).tolist() for v, p, r in f["ventanas"] if v == "lado"]
    mallas = {nombre: opaco, f"{nombre}_cristal": cristal, f"{nombre}_lejos": lejano, f"{nombre}_rueda": rueda(f["llanta"]),
              f"{nombre}_rueda_lejos": rueda(f["llanta"], True), f"{nombre}_pinza": pinza(f["pinza"])}
    return {k: objeto(terminar(v), k) for k, v in mallas.items()}, datos


def principal():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    salida = os.path.join(AQUI, "..", "assets", "juego", "coches.pack")
    if "--salida" in args:
        i = args.index("--salida")
        salida = args[i + 1]
        del args[i:i + 2]
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    piezas, datos = {}, {}
    for nombre in args or FICHAS:
        objetos, datos[nombre] = piezas_de(nombre)
        piezas.update({k: [o] for k, o in objetos.items()})
    temporal = salida + ".tmp"
    empaquetar.guardar(temporal, piezas, {k: v[0] for k, v in MATERIALES.items()}, datos, rayos=48, alcance=0.8, sin_oclusion=("cristal",))
    os.replace(temporal, salida)  # el juego nunca ve un paquete a medias
    print(f"{salida}: {os.path.getsize(salida) / 1024:.0f} KB")


# ---------------------------------------------------------------- medidas de cada coche

def nervio_capo(alto, ancho, x0, x1, borde=0.05):
    """Resalte central del capó; ancho(x) es su medio ancho."""
    def campo(v, n):
        x, y = v[:, 0], np.abs(v[:, 1])
        return alto * (1 - escalon(0, borde, y - ancho(x))) * escalon(x0, x0 + 0.12, x) * (1 - escalon(x1 - 0.25, x1, x)) * (n[:, 2] > 0.4)
    return campo, (0, 0, 1)


def hundido_lateral(hondo, bajo, alto, x0, x1, filo=0.03):
    """Escote del costado entre dos líneas bajo(x) y alto(x): por arriba acaba en filo y por abajo muere suave."""
    def campo(v, n):
        x, z = v[:, 0], v[:, 2]
        t = np.clip((z - bajo(x)) / (alto(x) - bajo(x)), 0, 1.5)
        perfil = np.where(t < 1, np.sin(np.clip(t, 0, 1) * math.pi / 2)**2, 1) * (1 - escalon(0, filo, z - alto(x)))
        return -hondo * perfil * escalon(x0, x0 + 0.35, x) * (1 - escalon(x1 - 0.35, x1, x)) * escalon(0.4, 0.8, n[:, 1])
    return campo, (0, 1, 0)


def escalon_paragolpes(saca, z, x, filo=0.022):
    """La chapa de debajo de z sobresale: marca el paragolpes. x > 0 delante, x < 0 detrás."""
    s = math.copysign(1, x)
    def campo(v, n):
        return saca * (1 - escalon(-filo / 2, filo / 2, v[:, 2] - z)) * escalon(abs(x), abs(x) + 0.12, v[:, 0] * s)
    return campo, None


def cola_de_pato(alto, x0, x1):
    def campo(v, n):
        return alto * escalon(x0, x1, -v[:, 0]) * escalon(0.3, 0.8, n[:, 2])
    return campo, (0, 0, 1)


def juntas(lado=(), arriba=(), frente=(), detras=(), derecha=(), izquierda=()):
    """Juntas de chapa de medio coche → las dos mitades, en ejes del juego (z = derecha = -Y)."""
    dos = lambda q: [lin for li in q for lin in (([[-a, b] for a, b in li], [[a, b] for a, b in li]) if min(a for a, b in li) > -1e-6 else ([[a, b] for a, b in li],))]
    dos_a = lambda q: [lin for li in q for lin in (([[x, -y] for x, y in li], [[x, y] for x, y in li]) if any(y > 1e-6 for x, y in li) and min(y for x, y in li) > -1e-6 else ([[x, y] for x, y in li],))]
    l = [[list(p) for p in li] for li in lado]
    return {"left": l + [[list(p) for p in li] for li in izquierda], "right": l + [[list(p) for p in li] for li in derecha],
            "top": dos_a(arriba), "front": dos(frente), "rear": dos(detras)}


def aro_junta(x, y, r, n=14):
    return [(x + r * math.cos(a), y + r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, n + 1)]


def espejar(puntos):
    return [*puntos, *[(-y, *r) for y, *r in reversed(puntos)]]


def equipar_kitsune(f, fina, posar, camino, medio, entero, cristal, datos, lejos):
    bajos_carbono(f, camino, medio, lejos,
                  labio=lambda t: [(-0.12, 0.215), (0.003, 0.205), (0.010, 0.128), (0.038 + 0.02 * t, 0.114), (0.038 + 0.02 * t, 0.102), (-0.12, 0.098)],
                  talon=lambda t: [(-0.10, 0.225), (0.004, 0.215), (0.018, 0.150), (0.046 + 0.012 * t, 0.122), (0.046 + 0.012 * t, 0.106), (-0.10, 0.100)])
    cola = -2.2
    # difusor con aletas
    entero.append(placa([(cola + 0.62, 0.135), (cola - 0.01, 0.262), (cola - 0.01, 0.276), (cola + 0.62, 0.155)], 1.16, "xz", "carbono"))
    for y in (-0.56, -0.28, 0, 0.28, 0.56) if not lejos else (-0.4, 0, 0.4):
        entero.append(placa([(cola + 0.45, 0.115), (cola - 0.035, 0.150), (cola - 0.05, 0.262), (cola + 0.40, 0.19)], 0.010, "xz", "carbono").mover(a=(0, y, 0)))
    for y in (-0.47, -0.345):
        entero.append(escape((cola - 0.045, y, 0.272), 0.052, 8 if lejos else 20))
        datos["escapes"].append([cola - 0.045, 0.272, -y])
    # alerón GT
    x, z = -1.99, 1.275
    entero.append(ala(x, z, 0.80, 0.30, 9, 3 if lejos else 9, giro_punta=-5, n=5 if lejos else 9))
    for s in (-1, 1):
        entero.append(placa(redondear([(x + 0.19, z - 0.10), (x + 0.20, z + 0.045), (x - 0.13, z + 0.085), (x - 0.19, z + 0.03), (x - 0.17, z - 0.10)], 0.02, 2), 0.008, "xz", "carbono").mover(a=(0, s * 0.805, 0)))
        entero.append(placa(redondear([(x + 0.13, 0.90), (x + 0.075, z - 0.05), (x + 0.065, z + 0.0), (x - 0.055, z - 0.03), (x - 0.03, 0.90)], 0.012, 2), 0.010, "xz", "carbono").mover(a=(0, s * 0.40, 0)))
    retrovisor((0.50, 0.835, 0.915), (0.13, 0.19, 0.115), medio, (0.47, 0.70, 0.865), lejos=lejos)
    entero.append(matricula((-2.216, 0, 0.515), 4, False))
    datos["matricula"] = [-2.216, 0.515, 0]
    if lejos:
        return
    intercooler(2.07, 0.43, 0.225, 0.425, 8, entero)
    lamas(posar, "arriba", [(1.20 - 0.055 * k, 0.30 + 0.008 * k) for k in range(5)], 0.22, medio)
    lamas(posar, "lado", [(0.795 - 0.028 * k, 0.545) for k in range(4)], 0.22, medio, 40, 0.035, 0.02)
    for z, g in ((0.33, 0.13), (0.44, 0.10)):  # aletas de las esquinas del paragolpes
        medio.append(placa(redondear([(1.93, 0.80), (2.06, 0.70), (2.03, 0.80), (1.80, 0.80 + g), (1.70, 0.80 + g), (1.70, 0.83)], 0.01, 2), 0.006, "xy", "carbono").mover(giro("y", 9), (0.0, 0, 0)).mover(a=(-z * 0.156, 0, z + 0.29)))
    manilla(posar, -0.42, 0.715, medio)
    limpias(posar, [((0.50, 0.872), (-0.02, 0.885)), ((-0.06, 0.872), (-0.50, 0.90))], entero)


def difusor(cola, media, entero, lejos, subida=0.262, aletas=5):
    entero.append(placa([(cola + 0.60, 0.135), (cola - 0.01, subida), (cola - 0.01, subida + 0.014), (cola + 0.60, 0.155)], media * 2, "xz", "carbono"))
    for y in np.linspace(-media * 0.96, media * 0.96, 3 if lejos else aletas):
        entero.append(placa([(cola + 0.45, 0.115), (cola - 0.03, 0.150), (cola - 0.045, subida), (cola + 0.40, 0.19)], 0.010, "xz", "carbono").mover(a=(0, y, 0)))


def escapes(sitios, r, entero, datos, lejos, color=(0.42, 0.40, 0.40)):
    for x, y, z in sitios:
        entero.append(escape((x, y, z), r, 8 if lejos else 20, color=color))
        datos["escapes"].append([x, z, -y])


def equipar_raijin(f, fina, posar, camino, medio, entero, cristal, datos, lejos):
    bajos_carbono(f, camino, medio, lejos,
                  labio=lambda t: [(-0.12, 0.205), (0.003, 0.198), (0.012, 0.120), (0.050, 0.108), (0.050, 0.094), (-0.12, 0.090)],
                  talon=lambda t: [(-0.10, 0.225), (0.004, 0.215), (0.012, 0.135), (0.034, 0.118), (0.034, 0.100), (-0.10, 0.094)])
    cola = -2.24
    difusor(cola, 0.60, entero, lejos, aletas=7)
    escapes([(cola - 0.05, s * y, 0.262) for s in (-1, 1) for y in (0.36, 0.475)], 0.047, entero, datos, lejos, (0.34, 0.36, 0.44))
    # alerón alto de dos planos con soportes anchos en los extremos
    x, z, n = -2.03, 1.262, 5 if lejos else 9
    entero.append(ala(x, z, 0.80, 0.25, 7, 3 if lejos else 7, n=n))
    if not lejos:
        entero.append(ala(x - 0.12, z + 0.050, 0.79, 0.095, 24, 5, n=6))
    for s in (-1, 1):
        entero.append(placa(redondear([(x + 0.14, z - 0.055), (x + 0.13, z + 0.035), (x - 0.17, z + 0.095), (x - 0.18, z - 0.035)], 0.015, 2), 0.010, "xz", "carbono").mover(a=(0, s * 0.805, 0)))
        entero.append(placa(redondear([(x + 0.20, 0.93), (x + 0.07, z - 0.02), (x - 0.06, z - 0.02), (x - 0.02, 0.93)], 0.012, 2), 0.026, "xz", "pintura").mover(a=(0, s * 0.62, 0)))
    retrovisor((0.56, 0.865, 0.985), (0.13, 0.19, 0.125), medio, (0.52, 0.735, 0.925), lejos=lejos)
    entero.append(matricula((-2.262, 0, 0.50), 2, False))
    datos["matricula"] = [-2.262, 0.50, 0]
    if lejos:
        return
    intercooler(2.13, 0.45, 0.215, 0.42, 7, entero)
    lamas(posar, "arriba", [(1.33 - 0.055 * k, 0.33) for k in range(4)], 0.20, medio, 30, 0.045, 0.026)
    manilla(posar, -0.50, 0.765, medio)
    limpias(posar, [((0.54, 0.925), (-0.02, 0.94)), ((-0.06, 0.925), (-0.54, 0.955))], entero)


def toma_capo(posar, x0, x1, media, alto, medio, lejos):
    """Toma de aire sobre el capó: boca abierta delante y lomo que muere hacia el parabrisas."""
    s = []
    for t in (0, 0.12, 0.35, 0.65, 1.0):
        x = x0 + (x1 - x0) * t
        h = alto * (1 - t**2) + 0.002
        w = media * (1 - 0.10 * t)
        base = [posar("arriba", x, y)[0][2] for y in (0, w * 0.75, w)]
        s.append([(x, 0, base[0] + h), (x, w * 0.75, base[1] + h), (x, w * 0.92, base[2] + h * 0.88), (x, w, base[2] + h * 0.45), (x + 0.012 * (1 - t), w * 1.04, base[2] - 0.004)])
    s = np.array(s)
    lomo = barrido(s, "pintura", cerrada=False, tapas=False, grados=50)
    if lomo.caras()[:, 2].sum() < 0:
        lomo.voltear()
    medio.append(lomo)
    # labio de la boca y garganta negra
    b0 = s[0]
    c = np.array([x0, 0, b0[-1, 2] + alto * 0.45])
    dentro = c + (b0 - c) * (1, 0.90, 0.76)
    aro = barrido([b0, dentro + (0.004, 0, 0)], "pintura", cerrada=False, tapas=False)
    fondo = barrido([dentro + (0.004, 0, 0), dentro * (1, 0.78, 1) + (-0.12, 0, -0.03)], "bajos", cerrada=False, tapas=False)
    for q, d in ((aro, (1, 0, 0)), (fondo, (0, 0, -1))):
        if (q.caras() @ np.array(d)).sum() < 0:
            q.voltear()
        medio.append(q)
    x = x0 - 0.115
    p = [(x, 0, b0[-1, 2] - 0.03), (x, media * 0.8, b0[-1, 2] - 0.03), (x, media * 0.8, b0[0, 2] - 0.012), (x, 0, b0[0, 2] - 0.012)]
    medio.append(Malla(p, [(0, 1, 2), (0, 2, 3)], "rejilla").suavizar())


def equipar_hayabi(f, fina, posar, camino, medio, entero, cristal, datos, lejos):
    bajos_carbono(f, camino, medio, lejos,
                  labio=lambda t: [(-0.12, 0.235), (0.003, 0.228), (0.008, 0.145), (0.040, 0.132), (0.040, 0.118), (-0.12, 0.114)],
                  talon=lambda t: [(-0.10, 0.24), (0.004, 0.23), (0.014, 0.160), (0.030, 0.140), (0.030, 0.118), (-0.10, 0.112)])
    cola = -2.2
    difusor(cola, 0.52, entero, lejos, 0.27)
    escapes([(cola - 0.05, y, 0.275) for y in (-0.47, -0.36)], 0.048, entero, datos, lejos)
    toma_capo(posar, 1.36, 0.98, 0.30, 0.085, medio, lejos)
    # alerón de rally: plano ancho sobre pedestales que siguen hasta los extremos
    x, z = -1.97, 1.345
    entero.append(ala(x, z, 0.74, 0.30, 6, 3 if lejos else 7, n=5 if lejos else 9))
    entero.append(ala(x + 0.02, 1.165, 0.66, 0.17, 4, 3, n=5))
    for s in (-1, 1):
        entero.append(placa(redondear([(x + 0.21, 0.965), (x + 0.17, z + 0.02), (x - 0.13, z + 0.060), (x - 0.175, z + 0.045), (x - 0.10, 0.965)], 0.02, 2), 0.024, "xz", "pintura").mover(giro("x", s * 4)).mover(a=(0, s * 0.78, 0)))
    retrovisor((0.62, 0.85, 1.02), (0.13, 0.18, 0.13), medio, (0.58, 0.725, 0.955), lejos=lejos)
    entero.append(matricula((-2.218, 0, 0.545), 2, False))
    datos["matricula"] = [-2.218, 0.545, 0]
    for x0 in (f["front"], f["rear"]):  # faldillas
        medio.append(placa([(0.70, 0.075), (0.925, 0.075), (0.925, 0.29), (0.70, 0.29)], 0.006, "yz", "goma", (0.35, 0.008, 0.008)).mover(a=(x0 - PASO - 0.045, 0, 0)))
    if lejos:
        return
    intercooler(2.08, 0.40, 0.235, 0.45, 7, entero)
    toma_techo = suave((0.24, 0.30, 0.05), "pintura", nivel=2, pliegue=0.4, deformar=lambda a, b, c: (a, b * (1 if a > 0 else 0.8), c if a > 0 or c < 0 else c * 0.2))
    toma_techo.UV = None
    entero.append(toma_techo.mover(a=(0.10, 0, 1.412)))
    entero.append(bloque((0.01, 0.23, 0.024), "bajos", bisel=0.002).mover(a=(0.212, 0, 1.418)))
    manilla(posar, -0.13, 0.815, medio)
    manilla(posar, -0.93, 0.835, medio)
    limpias(posar, [((0.54, 0.965), (-0.02, 0.98)), ((-0.06, 0.965), (-0.54, 0.99))], entero)
    medio.append(tubo(doblar([(2.12, 0.33, 0.19), (2.225, 0.33, 0.19), (2.225, 0.33, 0.13), (2.12, 0.33, 0.13)], 0.02, 3), 0.007, "plastico", (0.6, 0.02, 0.01), 5))


def aletin_atornillado(posar, x0, sale, medio, lejos, techo, ancho=0.092):
    """Aletín de goma postizo, con su pestaña y sus tornillos."""
    s, tornillos = [], []
    for g in np.linspace(-14, 194, 9 if lejos else 27):
        c, t = math.cos(math.radians(g)), math.sin(math.radians(g))
        fuera = min(PASO + ancho, (techo - RADIO) / max(t, 0.01))  # que no se monte en el capó
        def chapa(r):
            return posar("lado", x0 + r * c, max(RADIO + r * t, 0.225))[0][1]
        y1, y0 = chapa(fuera), chapa(PASO + 0.012)
        en = lambda r, y: (x0 + r * c, y, RADIO + r * t)
        s.append([en(fuera, y1 - 0.004), en(fuera - 0.002, y1 + 0.007), en(PASO + (fuera - PASO) * 0.72, y1 + 0.011), en(PASO + (fuera - PASO) * 0.60, y1 + 0.022),
                  en(PASO + 0.014, sale - 0.004), en(PASO + 0.002, sale), en(PASO - 0.003, sale - 0.006), en(PASO - 0.003, y0 - 0.02), en(PASO + 0.03, y0 - 0.02)])
    medio.append(barrido(s, "plastico", grados=38))
    if not lejos:
        for g in np.linspace(5, 175, 8):
            c, t = math.cos(math.radians(g)), math.sin(math.radians(g))
            fuera = min(PASO + ancho, (techo - RADIO) / max(t, 0.01))
            r = PASO + (fuera - PASO) * 0.85
            y = posar("lado", x0 + fuera * c, max(RADIO + fuera * t, 0.225))[0][1] + 0.009
            medio.append(torno([(0.0085, 0), (0.0085, 0.004), (0.005, 0.0065), (0, 0.0065)], 6, "cromo", (0.5, 0.5, 0.52), eje="y").orientar(True, (0, -0.1, 0)).suavizar(25).mover(a=(x0 + r * c, y, RADIO + r * t)))


def equipar_onibi(f, fina, posar, camino, medio, entero, cristal, datos, lejos):
    bajos_carbono(f, camino, medio, lejos,
                  labio=lambda t: [(-0.12, 0.225), (0.003, 0.218), (0.006, 0.130), (0.048, 0.122), (0.048, 0.110), (-0.12, 0.106)],
                  talon=lambda t: [(-0.10, 0.225), (0.004, 0.215), (0.012, 0.140), (0.030, 0.128), (0.030, 0.108), (-0.10, 0.102)])
    for x0 in (f["front"], f["rear"]):
        aletin_atornillado(posar, x0, 0.905, medio, lejos, 0.775)
    escapes([(-2.14, y, 0.235) for y in (-0.50, -0.40)], 0.043, entero, datos, lejos)
    # cola de pato
    s = []
    for y in np.linspace(-0.715, 0.715, 5 if lejos else 13):
        k = abs(y / 0.715)**4
        z = 0.875 - 0.012 * k
        s.append([(-1.80, y, z + 0.012), (-1.92, y, z + 0.030), (-2.03, y, z + 0.075 - 0.02 * k), (-2.115 + 0.03 * k, y, z + 0.128 - 0.045 * k), (-2.125 + 0.03 * k, y, z + 0.118 - 0.045 * k), (-2.07, y, z + 0.02), (-2.055, y, z - 0.02), (-1.82, y, z - 0.02)])
    entero.append(barrido(s, "carbono", grados=30))
    retrovisor((0.60, 0.80, 0.925), (0.10, 0.16, 0.105), medio, (0.52, 0.70, 0.875), lejos=lejos)
    entero.append(matricula((-2.110, 0, 0.555), 1, False))
    datos["matricula"] = [-2.110, 0.555, 0]
    if lejos:
        return
    intercooler(2.0, 0.36, 0.25, 0.35, 4, entero)
    manilla(posar, -0.36, 0.755, medio, 0.12)
    limpias(posar, [((0.50, 0.90), (0.0, 0.91)), ((-0.05, 0.90), (-0.50, 0.92))], entero)
    medio.append(tubo(doblar([(2.02, 0.42, 0.20), (2.125, 0.42, 0.20), (2.125, 0.42, 0.14), (2.02, 0.42, 0.14)], 0.02, 3), 0.007, "plastico", (0.6, 0.02, 0.01), 5))


FICHAS = {
    "kitsune": dict(
        front=1.3, rear=-1.24, track=0.8, llanta="multi", pinza=(0.6, 0.35, 0.02), equipar=equipar_kitsune,
        ancho=[(2.0, 0.80), (1.6, 0.885), (1.3, 0.905), (0.75, 0.878), (0, 0.868), (-0.7, 0.88), (-1.24, 0.91), (-1.7, 0.893), (-2.1, 0.84)],
        bajo=[(2.1, 0.19), (1.3, 0.175), (0, 0.165), (-1.24, 0.185), (-2.2, 0.25)],
        hombro=[(2.05, 0.60), (1.7, 0.705), (1.3, 0.765), (0.8, 0.79), (0, 0.80), (-0.7, 0.825), (-1.24, 0.865), (-1.7, 0.885), (-2.15, 0.88)],
        centro=[(2.1, 0.60), (1.9, 0.672), (1.5, 0.755), (1.1, 0.812), (0.82, 0.845), (0, 0.87), (-1.0, 0.90), (-1.7, 0.925), (-2.0, 0.935), (-2.2, 0.93)],
        filas=[(0, 0.075), (0.09, 0.035), (0.34, 0.016), (0.56, 0.004), (0.74, 0.0), (0.90, 0.022), (1.0, 0.075)],
        delante=[(2.10, 0.17), (2.155, 0.20), (2.20, 0.29), (2.205, 0.39), (2.185, 0.48), (2.13, 0.56), (2.04, 0.61)],
        detras=[(-2.08, 0.25), (-2.14, 0.29), (-2.20, 0.39), (-2.215, 0.52), (-2.19, 0.66), (-2.165, 0.82), (-2.14, 0.925)],
        morro=(0.62, 2.45), cola=(0.42, 2.9), costado=(1.42, -1.72),
        centro_morro=[1.84, 1.60], centro_cola=[-2.0, -2.075],
        estaciones=[(1.35, 1.2), (1.08, 0.93), (0.86, 0.68), (0.55, 0.42), (0.2, 0.12), (-0.2, -0.22), (-0.6, -0.57), (-1.0, -0.92), (-1.4, -1.26), (-1.74, -1.5), (-1.9, -1.62)],
        pliegues={4: 0.55, 6: 0.15},
        esculpir=[nervio_capo(0.013, curva([(0.8, 0.50), (1.5, 0.44), (2.1, 0.30)]), 0.72, 2.12),
                  hundido_lateral(0.020, curva([(-0.8, 0.26), (0.8, 0.22)]), curva([(-0.8, 0.60), (0.8, 0.50)]), -0.80, 0.95),
                  escalon_paragolpes(0.010, 0.585, -1.62), cola_de_pato(0.024, 1.93, 2.14)],
        cabina=dict(desde=2, hasta=9, cintura=[(0.9, 0.70), (0.3, 0.735), (-0.6, 0.735), (-1.2, 0.70), (-1.7, 0.62)],
                    techo_x=(0.03, -0.62), techo_ancho=[(0.05, 0.535), (-0.3, 0.555), (-0.7, 0.53)],
                    techo=[(0.1, 1.215), (-0.25, 1.24), (-0.7, 1.205)], caida=0.055, pandeo=(0.11, 0.09), panza=(0.022, 0.012, 0.03)),
        aletas=[dict(x0=1.3, labio=0.945), dict(x0=-1.24, labio=0.955, caida=0.22)],
        ventanas=[("lado", [(0.50, 0.885), (0.02, 1.135), (-0.20, 1.158), (-0.52, 1.142), (-1.10, 0.955), (-1.02, 0.905, 0.04)], 0.03),
                  ("frente", espejar([(0.60, 0.885), (0.455, 1.165)]), 0.05), ("detras", espejar([(0.47, 0.965), (0.40, 1.165)]), 0.05)],
        paneles=[dict(vista="arriba", puntos=[(0.925, -0.2), (0.925, 0.1), (0.88, 0.38), (0.75, 0.66), (0.60, 0.66), (0.60, -0.2)],
                      mat="plastico", hunde=0.012, zona=lambda c, n, e: (e == 1) & (n[:, 2] > 0.3))],
        huecos=[
            dict(vista="frente", puntos=[(-0.2, 0.445), (0.38, 0.445), (0.50, 0.405), (0.45, 0.212), (-0.2, 0.212)], radio=0.03, hondo=0.17, grande=True),
            dict(vista="frente", puntos=[(0.585, 0.40), (0.80, 0.445), (0.795, 0.27), (0.61, 0.225)], radio=0.03, hondo=0.10),
            dict(vista="arriba", puntos=[(1.245, 0.185), (1.245, 0.40), (0.955, 0.44), (0.955, 0.225)], radio=0.02, hondo=0.05, fondo="bajos"),
            dict(vista="lado", puntos=[(0.815, 0.67), (0.705, 0.645), (0.700, 0.46), (0.810, 0.42)], radio=0.02, hondo=0.05, fondo="bajos"),
            dict(vista="frente", puntos=[(0.38, 0.565), (0.60, 0.53), (0.83, 0.545), (0.885, 0.63), (0.80, 0.675), (0.56, 0.635)], radio=0.03, hondo=0.075, pared="plastico",
                 fondo="cromo", color_fondo=(0.10, 0.10, 0.11), lente=(0.6, 0.65, 0.7), opticas=[("proyector", 0.56, 0.59, 0.034), ("proyector", 0.70, 0.60, 0.038)]),
            dict(vista="detras", puntos=[(0.34, 0.80), (0.86, 0.80), (0.86, 0.65), (0.36, 0.64)], radio=0.05, hondo=0.035, fondo="plastico", lente=(0.25, 0.02, 0.02),
                 opticas=[("redondo", 0.46, 0.725, 0.066, 0.022), ("redondo", 0.66, 0.728, 0.066, 0.022)]),
            dict(vista="detras", puntos=[(-0.2, 0.40), (0.60, 0.36), (0.66, 0.20), (-0.2, 0.20)], radio=0.03, hondo=0.10, fondo="bajos", grande=True),
        ],
        dentro=dict(bandeja=-0.95, salpicadero=(0.74, 0.82, 0.66), asiento=(-0.42, 0.34, 0.20),
                    jaula=dict(arco=(-0.66, 1.125, 0.42, 0.62), delante=[(0.02, 0.44, 1.135), (0.55, 0.62, 0.86), (0.58, 0.63, 0.4)], atras=(-1.35, 0.80))),
        juntas=juntas(
            lado=[[(0.60, 0.845), (0.645, 0.70), (0.64, 0.42), (0.58, 0.235), (0.50, 0.215), (-0.52, 0.215), (-0.62, 0.30), (-0.72, 0.55), (-0.74, 0.70), (-0.70, 0.86)],
                  [(1.655, 0.60), (1.74, 0.655)], [(-1.60, 0.585), (-1.80, 0.59), (-2.02, 0.60), (-2.03, 0.65)], [(-1.93, 0.80), (-1.90, 0.90)]],
            arriba=[[(0.90, 0.64), (1.30, 0.665), (1.70, 0.62), (1.93, 0.50), (2.04, 0.30), (2.075, 0)], [(-1.76, 0), (-1.75, 0.52), (-1.82, 0.62), (-2.10, 0.60)]],
            detras=[[(0.31, 0.60), (0.31, 0.84), (0.33, 0.88)], [(0, 0.60), (0.88, 0.60)]], derecha=[aro_junta(-1.30, 0.775, 0.065)]),
    ),
    "raijin": dict(
        front=1.36, rear=-1.33, track=0.82, nivel=4, llanta="doble", pinza=(0.55, 0.40, 0.03), equipar=equipar_raijin,
        ancho=[(2.1, 0.86), (1.7, 0.915), (1.36, 0.925), (0.75, 0.90), (0, 0.89), (-0.7, 0.90), (-1.33, 0.93), (-1.8, 0.925), (-2.15, 0.895)],
        bajo=[(2.2, 0.185), (1.36, 0.17), (0, 0.16), (-1.33, 0.18), (-2.24, 0.24)],
        hombro=[(2.1, 0.665), (1.75, 0.745), (1.36, 0.80), (0.8, 0.82), (0, 0.835), (-0.7, 0.86), (-1.33, 0.90), (-1.8, 0.915), (-2.2, 0.91)],
        centro=[(2.2, 0.675), (1.9, 0.75), (1.5, 0.82), (1.1, 0.868), (0.88, 0.895), (0, 0.92), (-1, 0.94), (-1.6, 0.955), (-2.0, 0.962), (-2.25, 0.955)],
        filas=[(0, 0.06), (0.09, 0.028), (0.34, 0.012), (0.56, 0.004), (0.76, 0.0), (0.92, 0.012), (1.0, 0.05)],
        delante=[(2.17, 0.16), (2.225, 0.19), (2.26, 0.28), (2.265, 0.40), (2.255, 0.50), (2.23, 0.605), (2.17, 0.675)],
        detras=[(-2.12, 0.23), (-2.18, 0.27), (-2.235, 0.37), (-2.25, 0.52), (-2.24, 0.66), (-2.225, 0.82), (-2.20, 0.95)],
        morro=(0.50, 3.0), cola=(0.32, 3.5), costado=(1.67, -1.88), centro_morro=[1.97, 1.77], centro_cola=[-2.02, -2.12],
        estaciones=[(1.5, 1.4), (1.2, 1.1), (0.90, 0.74), (0.6, 0.46), (0.25, 0.15), (-0.15, -0.2), (-0.55, -0.58), (-0.95, -0.94), (-1.30, -1.24), (-1.60, -1.48), (-1.83, -1.72)],
        pliegues={4: 0.7, 5: 0.25, 6: 0.35}, bombeo=3.0,
        esculpir=[nervio_capo(0.016, curva([(0.8, 0.52), (1.5, 0.47), (2.2, 0.36)]), 0.75, 2.25),
                  hundido_lateral(0.018, curva([(-0.9, 0.24), (0.9, 0.22)]), curva([(-0.9, 0.52), (0.9, 0.50)]), -0.9, 0.95),
                  escalon_paragolpes(0.012, 0.60, -1.72)],
        cabina=dict(desde=2, hasta=9, cintura=[(0.9, 0.735), (0.3, 0.765), (-0.6, 0.765), (-1.2, 0.745), (-1.6, 0.71)], arista=(0.5, 0.35),
                    techo_x=(0.10, -0.80), techo_ancho=[(0.1, 0.575), (-0.3, 0.595), (-0.8, 0.575)], techo=[(0.15, 1.30), (-0.3, 1.33), (-0.85, 1.295)],
                    caida=0.048, pandeo=(0.09, 0.07), panza=(0.022, 0.012, 0.012)),
        aletas=[dict(x0=1.36, labio=0.968, plano=0.05, caida=0.10), dict(x0=-1.33, labio=0.975, plano=0.06, caida=0.12)],
        ventanas=[("lado", [(0.56, 0.930), (0.10, 1.215), (-0.15, 1.243), (-0.66, 1.235), (-1.06, 1.02), (-1.06, 0.955)], 0.03),
                  ("frente", espejar([(0.645, 0.940), (0.505, 1.250)]), 0.05), ("detras", espejar([(0.58, 1.005), (0.48, 1.245)]), 0.05)],
        paneles=[dict(vista="arriba", puntos=[(0.965, -0.2), (0.965, 0.1), (0.93, 0.38), (0.82, 0.69), (0.64, 0.69), (0.64, -0.2)], mat="plastico", hunde=0.012,
                      zona=lambda c, n, e: (e == 1) & (n[:, 2] > 0.3))],
        huecos=[
            dict(vista="frente", puntos=[(-0.2, 0.435), (0.45, 0.435), (0.55, 0.40), (0.50, 0.203), (-0.2, 0.203)], radio=0.025, hondo=0.17, grande=True),
            dict(vista="frente", puntos=[(0.635, 0.415), (0.865, 0.435), (0.86, 0.235), (0.66, 0.215)], radio=0.025, hondo=0.10),
            dict(vista="frente", puntos=[(-0.2, 0.618), (0.375, 0.618), (0.355, 0.535), (-0.2, 0.530)], radio=0.012, hondo=0.05),
            dict(vista="frente", puntos=[(0.43, 0.625), (0.875, 0.625), (0.885, 0.520), (0.415, 0.515)], radio=0.018, hondo=0.07, fondo="cromo", color_fondo=(0.10, 0.10, 0.11),
                 lente=(0.6, 0.65, 0.7), opticas=[("proyector", 0.52, 0.570, 0.036), ("proyector", 0.68, 0.570, 0.036)], zonas=[("intermitente", [(0.79, 0.612), (0.865, 0.612), (0.87, 0.53), (0.79, 0.53)], None)]),
            dict(vista="arriba", puntos=[(1.375, 0.225), (1.375, 0.44), (1.11, 0.44), (1.11, 0.225)], radio=0.015, hondo=0.05, fondo="bajos"),
            dict(vista="detras", puntos=circulo(0.405, 0.755, 0.096, 40), listo=True, hondo=0.035, encoge=0.97, fondo="plastico", lente=(0.3, 0.02, 0.02), opticas=[("redondo", 0.405, 0.755, 0.089, 0.016)]),
            dict(vista="detras", puntos=circulo(0.665, 0.755, 0.110, 40), listo=True, hondo=0.035, encoge=0.97, fondo="plastico", lente=(0.3, 0.02, 0.02), opticas=[("redondo", 0.665, 0.755, 0.102, 0.016)]),
            dict(vista="detras", puntos=[(-0.2, 0.37), (0.62, 0.34), (0.68, 0.19), (-0.2, 0.19)], radio=0.025, hondo=0.10, fondo="bajos", grande=True),
        ],
        dentro=dict(bandeja=-1.0, salpicadero=(0.76, 0.875, 0.68), asiento=(-0.42, 0.35, 0.24),
                    jaula=dict(arco=(-0.72, 1.21, 0.46, 0.65), delante=[(0.08, 0.48, 1.22), (0.60, 0.65, 0.91), (0.62, 0.66, 0.4)], atras=(-1.35, 0.85))),
        juntas=juntas(
            lado=[[(0.64, 0.895), (0.70, 0.75), (0.70, 0.42), (0.62, 0.225), (0.54, 0.205), (-0.56, 0.205), (-0.72, 0.32), (-0.80, 0.55), (-0.82, 0.72), (-0.78, 0.93)],
                  [(1.82, 0.50), (1.80, 0.75)], [(-1.79, 0.60), (-2.10, 0.60)], [(-1.98, 0.62), (-1.95, 0.91)]],
            arriba=[[(0.94, 0.68), (1.40, 0.71), (1.85, 0.68), (2.13, 0.62), (2.18, 0.40), (2.19, 0)], [(-1.64, 0), (-1.63, 0.58), (-1.70, 0.68), (-2.17, 0.68)]],
            detras=[[(0, 0.605), (0.92, 0.605)], [(0.80, 0.605), (0.80, 0.93)]], derecha=[aro_junta(-1.45, 0.80, 0.065)]),
    ),
    "hayabi": dict(
        front=1.3, rear=-1.27, track=0.79, nivel=4, llanta="malla", pinza=(0.5, 0.02, 0.015), equipar=equipar_hayabi,
        ancho=[(2.0, 0.82), (1.6, 0.875), (1.3, 0.885), (0.7, 0.87), (0, 0.865), (-0.7, 0.87), (-1.27, 0.885), (-1.8, 0.875), (-2.1, 0.845)],
        bajo=[(2.1, 0.21), (1.3, 0.195), (0, 0.185), (-1.27, 0.205), (-2.2, 0.26)],
        hombro=[(2.05, 0.705), (1.7, 0.79), (1.3, 0.845), (0.9, 0.865), (0, 0.885), (-0.7, 0.905), (-1.27, 0.93), (-1.8, 0.94), (-2.15, 0.935)],
        centro=[(2.12, 0.725), (1.8, 0.805), (1.4, 0.87), (0.96, 0.925), (0, 0.95), (-1, 0.965), (-1.5, 0.982), (-2.0, 0.995), (-2.2, 0.985)],
        filas=[(0, 0.055), (0.09, 0.025), (0.34, 0.010), (0.56, 0.002), (0.74, 0.0), (0.92, 0.010), (1.0, 0.042)],
        delante=[(2.10, 0.185), (2.16, 0.215), (2.195, 0.30), (2.205, 0.43), (2.195, 0.55), (2.17, 0.655), (2.10, 0.725)],
        detras=[(-2.08, 0.25), (-2.14, 0.285), (-2.19, 0.38), (-2.205, 0.54), (-2.195, 0.68), (-2.185, 0.85), (-2.165, 0.98)],
        morro=(0.46, 3.1), cola=(0.30, 3.6), costado=(1.64, -1.865), centro_morro=[1.91, 1.73], centro_cola=[-1.97, -2.07],
        estaciones=[(1.5, 1.38), (1.22, 1.12), (0.96, 0.80), (0.62, 0.5), (0.25, 0.17), (-0.12, -0.15), (-0.5, -0.52), (-0.88, -0.88), (-1.2, -1.18), (-1.5, -1.42), (-1.78, -1.68)],
        pliegues={4: 0.75, 5: 0.35, 6: 0.55}, bombeo=3.2,
        esculpir=[nervio_capo(0.014, curva([(0.8, 0.50), (1.5, 0.46), (2.1, 0.38)]), 0.8, 2.15),
                  hundido_lateral(0.014, curva([(-0.8, 0.27), (0.8, 0.25)]), curva([(-0.8, 0.50), (0.8, 0.48)]), -0.85, 0.9),
                  escalon_paragolpes(0.012, 0.635, -1.68)],
        cabina=dict(desde=2, hasta=9, cintura=[(0.95, 0.725), (0.3, 0.755), (-0.6, 0.755), (-1.1, 0.74), (-1.5, 0.70)], arista=(0.6, 0.5),
                    techo_x=(0.24, -0.84), techo_ancho=[(0.2, 0.575), (-0.3, 0.595), (-0.85, 0.575)], techo=[(0.25, 1.385), (-0.25, 1.42), (-0.9, 1.375)],
                    caida=0.045, pandeo=(0.075, 0.06), panza=(0.022, 0.010, 0.010)),
        aletas=[dict(x0=1.3, labio=0.938, plano=0.045, caida=0.11), dict(x0=-1.27, labio=0.940, plano=0.045, caida=0.12)],
        ventanas=[("lado", [(0.62, 0.965, 0.015), (0.22, 1.300), (-0.05, 1.328), (-0.222, 1.333, 0.008), (-0.245, 0.975, 0.008)], 0.03),
                  ("lado", [(-0.285, 0.975, 0.008), (-0.262, 1.333, 0.008), (-0.70, 1.315), (-0.99, 1.09), (-1.04, 1.000)], 0.03),
                  ("frente", espejar([(0.645, 0.975), (0.51, 1.335)]), 0.045), ("detras", espejar([(0.58, 1.035), (0.49, 1.325)]), 0.045)],
        paneles=[dict(vista="arriba", puntos=[(1.025, -0.2), (1.025, 0.1), (0.99, 0.38), (0.88, 0.68), (0.70, 0.68), (0.70, -0.2)], mat="plastico", hunde=0.012,
                      zona=lambda c, n, e: (e == 1) & (n[:, 2] > 0.3))],
        huecos=[
            dict(vista="frente", puntos=[(-0.2, 0.468), (0.42, 0.468), (0.48, 0.43), (0.44, 0.225), (-0.2, 0.225)], radio=0.02, hondo=0.17, grande=True),
            dict(vista="frente", puntos=[(0.585, 0.460), (0.835, 0.490), (0.825, 0.270), (0.61, 0.245)], radio=0.02, hondo=0.09),
            dict(vista="frente", puntos=[(-0.2, 0.668), (0.345, 0.668), (0.305, 0.575), (-0.2, 0.568)], radio=0.012, hondo=0.05),
            dict(vista="frente", puntos=[(0.40, 0.655), (0.64, 0.690), (0.846, 0.722), (0.846, 0.632), (0.70, 0.575), (0.415, 0.555)], radio=0.014, hondo=0.07, fondo="cromo", color_fondo=(0.10, 0.10, 0.11),
                 lente=(0.6, 0.65, 0.7), opticas=[("proyector", 0.495, 0.612, 0.033), ("proyector", 0.635, 0.630, 0.035)], zonas=[("intermitente", [(0.735, 0.695), (0.83, 0.708), (0.83, 0.636), (0.735, 0.605)], None)]),
            dict(vista="detras", puntos=[(0.44, 0.880), (0.838, 0.880), (0.838, 0.705), (0.49, 0.695)], radio=0.018, hondo=0.04, fondo="plastico", lente=(0.3, 0.03, 0.03),
                 zonas=[("piloto", [(0.455, 0.868), (0.824, 0.868), (0.824, 0.798), (0.475, 0.798)], None), ("piloto", [(0.690, 0.786), (0.824, 0.786), (0.824, 0.718), (0.690, 0.714)], None),
                        ("intermitente", [(0.585, 0.786), (0.678, 0.786), (0.678, 0.714), (0.585, 0.711)], None), ("cromo", [(0.480, 0.786), (0.573, 0.786), (0.573, 0.710), (0.500, 0.708)], (0.6, 0.6, 0.62))]),
            dict(vista="detras", puntos=[(-0.2, 0.39), (0.54, 0.37), (0.60, 0.21), (-0.2, 0.21)], radio=0.02, hondo=0.10, fondo="bajos", grande=True),
        ],
        dentro=dict(bandeja=-1.05, salpicadero=(0.84, 0.905, 0.67), asiento=(-0.30, 0.35, 0.30),
                    jaula=dict(arco=(-0.62, 1.30, 0.46, 0.65), delante=[(0.20, 0.48, 1.305), (0.68, 0.65, 0.95), (0.70, 0.66, 0.4)], atras=(-1.25, 0.90))),
        juntas=juntas(
            lado=[[(0.70, 0.925), (0.76, 0.78), (0.75, 0.42), (0.68, 0.25), (0.60, 0.225), (-0.24, 0.225), (-0.27, 0.40), (-0.265, 0.96)],
                  [(-0.24, 0.225), (-0.68, 0.225), (-0.80, 0.33), (-0.90, 0.56), (-1.02, 0.74), (-1.08, 0.97)],
                  [(1.74, 0.52), (1.72, 0.80)], [(-1.72, 0.635), (-2.08, 0.635)], [(-1.95, 0.66), (-1.92, 0.94)]],
            arriba=[[(1.02, 0.68), (1.40, 0.70), (1.80, 0.67), (2.05, 0.60), (2.11, 0.38), (2.12, 0)], [(-1.55, 0), (-1.54, 0.58), (-1.60, 0.67), (-2.13, 0.66)]],
            detras=[[(0, 0.640), (0.90, 0.640)], [(0.42, 0.640), (0.42, 0.97)]], derecha=[aro_junta(-1.42, 0.82, 0.06)]),
    ),
    "onibi": dict(
        front=1.22, rear=-1.2, track=0.75, nivel=4, llanta="estrella", pinza=(0.05, 0.05, 0.055), equipar=equipar_onibi, tris=4700, bicolor=0.477,
        ancho=[(2.0, 0.805), (1.6, 0.825), (1.22, 0.83), (0, 0.83), (-1.2, 0.83), (-1.7, 0.825), (-2.0, 0.805)],
        bajo=[(2.0, 0.20), (1.22, 0.19), (0, 0.18), (-1.2, 0.20), (-2.08, 0.25)],
        hombro=[(1.98, 0.655), (1.6, 0.752), (1.22, 0.802), (0.7, 0.812), (0, 0.817), (-0.7, 0.828), (-1.2, 0.838), (-1.7, 0.848), (-2.05, 0.845)],
        centro=[(2.05, 0.665), (1.8, 0.737), (1.4, 0.805), (0.98, 0.845), (0.74, 0.860), (0, 0.87), (-1, 0.88), (-1.78, 0.895), (-2.1, 0.885)],
        filas=[(0, 0.045), (0.09, 0.018), (0.34, 0.006), (0.56, 0.0), (0.75, 0.0), (0.93, 0.008), (1.0, 0.032)],
        delante=[(2.0, 0.185), (2.06, 0.21), (2.10, 0.29), (2.115, 0.42), (2.105, 0.50), (2.085, 0.595), (2.045, 0.655)],
        detras=[(-1.98, 0.25), (-2.04, 0.28), (-2.085, 0.37), (-2.095, 0.52), (-2.085, 0.66), (-2.075, 0.80), (-2.055, 0.885)],
        morro=(0.36, 3.8), cola=(0.28, 4.0), costado=(1.685, -1.775), centro_morro=[1.90, 1.75], centro_cola=[-1.94, -2.0],
        estaciones=[(1.45, 1.4), (1.1, 1.06), (0.74, 0.62), (0.45, 0.34), (0.12, 0.04), (-0.22, -0.28), (-0.58, -0.62), (-0.95, -0.96), (-1.35, -1.3), (-1.74, -1.58), (-1.86, -1.69)],
        pliegues={4: 0.8, 5: 0.5, 6: 0.7}, bombeo=4.0,
        esculpir=[nervio_capo(0.012, curva([(0.7, 0.42), (1.5, 0.40), (2.0, 0.38)]), 0.65, 2.1, 0.035), escalon_paragolpes(0.022, 0.462, 1.60), escalon_paragolpes(0.022, 0.462, -1.62)],
        cabina=dict(desde=2, hasta=9, cintura=[(0.75, 0.70), (0.2, 0.725), (-0.7, 0.725), (-1.3, 0.71), (-1.75, 0.68)], arista=(0.75, 0.7),
                    techo_x=(0.10, -0.74), techo_ancho=[(0.1, 0.565), (-0.3, 0.578), (-0.75, 0.56)], techo=[(0.1, 1.283), (-0.3, 1.31), (-0.8, 1.28)],
                    caida=0.032, pandeo=(0.05, 0.04), panza=(0.012, 0.006, 0.010)),
        aletas=[],
        ventanas=[("lado", [(0.44, 0.888), (0.07, 1.205), (-0.20, 1.225), (-0.468, 1.228, 0.008), (-0.485, 0.898, 0.008)], 0.02),
                  ("lado", [(-0.545, 0.898, 0.008), (-0.530, 1.228, 0.008), (-0.72, 1.220), (-1.17, 0.965), (-1.17, 0.905)], 0.02),
                  ("frente", espejar([(0.63, 0.895), (0.505, 1.235)]), 0.03), ("detras", espejar([(0.58, 0.945), (0.49, 1.235)]), 0.03)],
        paneles=[dict(vista="arriba", puntos=[(0.80, -0.2), (0.80, 0.1), (0.78, 0.38), (0.70, 0.66), (0.52, 0.66), (0.52, -0.2)], mat="plastico", hunde=0.012,
                      zona=lambda c, n, e: (e == 1) & (n[:, 2] > 0.3))],
        huecos=[
            dict(vista="frente", puntos=[(-0.2, 0.365), (0.40, 0.365), (0.38, 0.235), (-0.2, 0.235)], radio=0.012, hondo=0.14, grande=True),
            dict(vista="frente", puntos=[(0.53, 0.355), (0.72, 0.355), (0.72, 0.255), (0.53, 0.255)], radio=0.012, hondo=0.04, pared="plastico", fondo="plastico", lente=(0.8, 0.5, 0.1),
                 zonas=[("intermitente", [(0.54, 0.345), (0.71, 0.345), (0.71, 0.265), (0.54, 0.265)], None)]),
            dict(vista="frente", puntos=[(-0.2, 0.608), (0.425, 0.608), (0.425, 0.498), (-0.2, 0.498)], radio=0.008, hondo=0.05),
            dict(vista="frente", puntos=[(0.455, 0.610), (0.775, 0.610), (0.775, 0.496), (0.455, 0.496)], radio=0.010, hondo=0.06, fondo="cromo", color_fondo=(0.25, 0.25, 0.27),
                 lente=(0.6, 0.65, 0.7), opticas=[("proyector", 0.538, 0.553, 0.040), ("proyector", 0.692, 0.553, 0.040)]),
            dict(vista="detras", puntos=[(-0.2, 0.795), (0.775, 0.795), (0.775, 0.660), (-0.2, 0.660)], radio=0.012, hondo=0.035, fondo="plastico", lente=(0.3, 0.03, 0.03),
                 zonas=[("piloto", [(0.345, 0.785), (0.655, 0.785), (0.655, 0.732), (0.345, 0.732)], None), ("piloto", [(0.450, 0.722), (0.655, 0.722), (0.655, 0.670), (0.450, 0.670)], None),
                        ("cromo", [(0.345, 0.722), (0.440, 0.722), (0.440, 0.670), (0.345, 0.670)], (0.6, 0.6, 0.62)), ("intermitente", [(0.668, 0.785), (0.763, 0.785), (0.763, 0.670), (0.668, 0.670)], None),
                        ("plastico", [(-0.1, 0.785), (0.332, 0.785), (0.332, 0.670), (-0.1, 0.670)], (0.09, 0.004, 0.005))]),
        ],
        dentro=dict(bandeja=-1.0, salpicadero=(0.60, 0.835, 0.66), asiento=(-0.42, 0.33, 0.22),
                    jaula=dict(arco=(-0.70, 1.195, 0.45, 0.63), delante=[(0.06, 0.47, 1.20), (0.48, 0.62, 0.88), (0.50, 0.63, 0.4)], atras=(-1.4, 0.80))),
        juntas=juntas(
            lado=[[(0.52, 0.86), (0.56, 0.72), (0.56, 0.40), (0.50, 0.235), (0.44, 0.22), (-0.50, 0.22), (-0.56, 0.30), (-0.57, 0.88)],
                  [(1.60, 0.462), (1.60, 0.72)], [(-1.62, 0.48), (-1.62, 0.64), (-2.0, 0.64)]],
            arriba=[[(0.80, 0.66), (1.30, 0.735), (1.80, 0.72), (2.03, 0.69)], [(2.055, 0), (2.055, 0.70)], [(-1.80, 0), (-1.80, 0.70)]],
            detras=[[(0, 0.64), (0.80, 0.64)], [(0.70, 0.64), (0.70, 0.60), (0, 0.60)]], izquierda=[aro_junta(-1.50, 0.745, 0.055)]),
    ),
}


if __name__ == "__main__":
    principal()
