"""Piezas de ciudad del juego: fachadas por módulos, mobiliario, vehículos aparcados, árboles y monumentos.

Uso (desde la raíz del proyecto):
  blender -b --factory-startup --python herramientas/ciudad.py                    escribe assets/juego/ciudad.pack
  … -- --lamina salida.png --solo tokio_bajo,vending                              lámina de contacto de esas piezas
  … -- --calle tokio|londres|moderno|monte salida.png                                              calle nocturna de prueba
  … -- --cuenta                                                                   solo cuenta triángulos

Ejes de Blender: +X mira a la calle, +Y a la derecha según se mira la fachada, +Z arriba, en metros.
Los tintes son albedo lineal: las texturas del juego que multiplican deberían ser grises claras y neutras.
La veta de la madera y de la corteza va siempre en V.
"""
import math
import os
import random
import sys
from contextlib import contextmanager

import bpy
from mathutils import Matrix, Vector

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import empaquetar  # noqa: E402

NUMERO = {n: i for i, n in enumerate(
    "hormigon ladrillo piedra enlucido azulejo madera metal_pintado galvanizado chapa_ondulada ventana luz rotulo "
    "plastico tela asfalto acera tierra hojas corteza pizarra agua goma escaparate laton".split())}

TINTES = {
    "hormigon": (.40, .39, .37), "hormigon.oscuro": (.22, .215, .21), "hormigon.claro": (.55, .54, .51),
    "ladrillo.rojo": (.36, .15, .09), "ladrillo.londres": (.42, .31, .19), "ladrillo.oscuro": (.17, .10, .08),
    "piedra": (.60, .55, .46), "piedra.gris": (.36, .36, .35), "piedra.oscura": (.20, .20, .20),
    "enlucido.crema": (.60, .54, .43), "enlucido.gris": (.45, .45, .44), "enlucido.blanco": (.74, .72, .67),
    "enlucido.ocre": (.46, .33, .20),
    "azulejo.marron": (.27, .16, .11), "azulejo.blanco": (.68, .69, .67), "azulejo.verde": (.12, .25, .21),
    "madera": (.33, .19, .10), "madera.oscura": (.09, .05, .032), "madera.gris": (.30, .27, .23),
    "madera.verde": (.03, .10, .065), "madera.azul": (.03, .055, .12), "madera.negra": (.022, .021, .021),
    "madera.roja": (.30, .035, .025), "madera.blanca": (.72, .70, .65),
    "metal_pintado.negro": (.018, .018, .020), "metal_pintado.gris": (.28, .29, .30),
    "metal_pintado.blanco": (.70, .70, .68), "metal_pintado.verde": (.04, .13, .09),
    "metal_pintado.rojo": (.50, .025, .018), "metal_pintado.azul": (.03, .10, .30),
    "metal_pintado.amarillo": (.70, .42, .03), "metal_pintado.crema": (.60, .53, .40),
    "metal_pintado.oxido": (.20, .085, .045), "metal_pintado.naranja": (.68, .17, .02),
    "metal_pintado.torii": (.62, .085, .025), "metal_pintado.verdeagua": (.18, .36, .34),
    "galvanizado": (.50, .51, .52), "galvanizado.oscuro": (.20, .205, .21),
    "chapa_ondulada.gris": (.42, .44, .45), "chapa_ondulada.azul": (.05, .13, .24),
    "chapa_ondulada.roja": (.38, .06, .035), "chapa_ondulada.blanca": (.68, .68, .66),
    "ventana": (1, 1, 1), "escaparate": (1, 1, 1),
    "luz.calida": (1, .62, .28), "luz.blanca": (.92, .97, 1), "luz.roja": (1, .10, .04), "luz.verde": (.12, 1, .45),
    "luz.azul": (.10, .38, 1), "luz.rosa": (1, .12, .50), "luz.ambar": (1, .42, .06), "luz.tenue": (.40, .30, .17),
    "luz.farolillo": (.85, .13, .035),
    "rotulo": (1, 1, 1),
    "plastico.negro": (.025, .025, .027), "plastico.gris": (.33, .33, .33), "plastico.blanco": (.74, .74, .72),
    "plastico.rojo": (.55, .03, .02), "plastico.azul": (.03, .13, .42), "plastico.verde": (.05, .28, .11),
    "plastico.amarillo": (.75, .50, .05), "plastico.naranja": (.80, .20, .02), "plastico.cristal": (.012, .015, .018),
    "tela.indigo": (.03, .05, .15), "tela.blanca": (.72, .70, .65), "tela.roja": (.42, .03, .025),
    "tela.verde": (.03, .15, .08), "tela.gris": (.30, .31, .33), "tela.rosa": (.60, .30, .32),
    "asfalto": (.07, .07, .075), "acera": (.34, .33, .32), "tierra": (.12, .08, .05),
    "hojas": (.09, .17, .04), "hojas.clara": (.15, .24, .06), "hojas.cedro": (.035, .085, .035),
    "hojas.cedro2": (.055, .115, .045), "hojas.arce": (.46, .06, .02), "hojas.arce2": (.58, .17, .03),
    "hojas.flor": (.55, .07, .12), "hojas.sombra": (.04, .078, .02), "hojas.arce_sombra": (.24, .035, .012),
    "corteza": (.15, .11, .08), "corteza.platano": (.33, .30, .22), "corteza.cedro": (.17, .085, .05),
    "pizarra": (.13, .14, .165), "pizarra.teja": (.10, .105, .115), "agua": (.02, .04, .05), "goma": (.022, .022, .022),
    "laton": (.62, .42, .16),
}
MATERIALES = {n: NUMERO[n.split(".")[0]] for n in TINTES}
CRISTALES = ("ventana", "escaparate")

UNO = [(0, 0), (1, 0), (1, 1), (0, 1)]
CALIDA, BLANCA, ROJA, AMBAR = (1, .62, .28), (.92, .97, 1), (1, .15, .06), (1, .45, .08)


class Pieza:
    """Malla que se va llenando con primitivas. `fino=False` tira lo que mida menos de `umbral` y aligera lo redondo."""

    def __init__(self, fino=True, umbral=0.12, desfase=0.0):
        self.v, self.f, self.luces, self.anclajes = [], [], [], []  # anclajes: de dónde colgar los cables
        self.fino, self.umbral, self.desfase = fino, umbral, desfase
        self.matriz = Matrix()
        self.centro = None  # si se fija, las hojas toman la normal hacia fuera desde aquí

    @contextmanager
    def en(self, x=0.0, y=0.0, z=0.0, rz=0.0, ry=0.0, rx=0.0, escala=1.0):
        antes = self.matriz
        self.matriz = (antes @ Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(ry, 4, "Y")
                       @ Matrix.Rotation(rx, 4, "X") @ Matrix.Scale(escala, 4))
        yield self
        self.matriz = antes

    def luz(self, x, y, z, color, fuerza):
        a = self.matriz @ Vector((x, y, z))
        self.luces.append([[round(a.x, 3), round(a.z, 3), round(-a.y, 3)], list(color), fuerza])

    def ancla(self, x, y, z):
        a = self.matriz @ Vector((x, y, z))
        self.anclajes.append([round(a.x, 3), round(a.z, 3), round(-a.y, 3)])

    def mete(self, puntos):
        base = len(self.v)
        self.v.extend(self.matriz @ Vector(p) for p in puntos)
        return base

    def cara(self, puntos, mat, uv=None, veta=None, doble=False):
        """Cara plana antihoraria vista desde fuera; sin `uv`, proyección en metros con U horizontal y V hacia arriba."""
        puntos = [Vector(p) for p in puntos]
        if uv is None:
            n = Vector((0, 0, 0))
            for a, b in zip(puntos, puntos[1:] + puntos[:1]):
                n += a.cross(b)
            if n.length < 1e-9:
                return
            n.normalize()
            if veta is not None and abs(n.dot(veta)) < .9:
                v = (Vector(veta) - n * n.dot(veta)).normalized()
                u = v.cross(n)
            elif abs(n.z) > .95:
                u, v = Vector((0, 1, 0)), Vector((-1, 0, 0)) if n.z > 0 else Vector((1, 0, 0))
            else:
                u = Vector((0, 0, 1)).cross(n).normalized()
                v = n.cross(u)
            uv = [(p.dot(u) + self.desfase, p.dot(v)) for p in puntos]
        base = self.mete(puntos)
        orden = list(range(base, base + len(puntos)))
        self.f.append((orden, uv, mat, False))
        if doble:
            base = self.mete(puntos)
            self.f.append((list(range(base, base + len(puntos)))[::-1], uv[::-1], mat, False))

    def caja(self, x0, x1, y0, y1, z0, z1, mat, sin=""):
        """Caja; `sin` quita caras: a atrás (-X), f frente (+X), i (-Y), d (+Y), s suelo, t techo."""
        lados = (x1 - x0, y1 - y0, z1 - z0)
        if not self.fino and sorted(lados)[1] < self.umbral:
            return
        veta = None
        if mat.startswith("madera"):
            veta = Vector([(1, 0, 0), (0, 1, 0), (0, 0, 1)][lados.index(max(lados))])
        caras = {
            "f": ((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)),
            "a": ((x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)),
            "d": ((x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)),
            "i": ((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)),
            "t": ((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)),
            "s": ((x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)),
        }
        for letra, puntos in caras.items():
            if letra not in sin:
                self.cara(puntos, mat, veta=veta)

    def anillos(self, anillos, mat, suave=True, tapas="", us=None, cerrado=True, elige=None):
        """Une anillos de igual número de puntos. `elige(i, j)` puede cambiar el material de un tramo."""
        n = len(anillos[0])
        base = self.mete([p for a in anillos for p in a])
        if us is None:
            us = [0]
            for j in range(n):
                us.append(us[-1] + max((Vector(a[(j + 1) % n]) - Vector(a[j])).length for a in anillos))
        largo = [0]
        for a, b in zip(anillos, anillos[1:]):
            largo.append(largo[-1] + max((Vector(p) - Vector(q)).length for p, q in zip(a, b)))
        for i in range(len(anillos) - 1):
            for j in range(n if cerrado else n - 1):
                k = (j + 1) % n
                orden = [base + i * n + j, base + i * n + k, base + (i + 1) * n + k, base + (i + 1) * n + j]
                uv = [(us[j], largo[i]), (us[j + 1], largo[i]), (us[j + 1], largo[i + 1]), (us[j], largo[i + 1])]
                este = elige(i, j) if elige else mat
                if (self.v[orden[0]] - self.v[orden[1]]).length < 1e-6:
                    orden, uv = orden[1:], uv[1:]
                elif (self.v[orden[2]] - self.v[orden[3]]).length < 1e-6:
                    orden, uv = orden[:3], uv[:3]
                if este:
                    self.f.append((orden, uv, este, suave))
        if "a" in tapas:
            self.cara(anillos[0][::-1], mat)
        if "b" in tapas:
            self.cara(anillos[-1], mat)

    def tubo(self, puntos, r, mat, n=8, tapas="", suave=True):
        """Tubo por una línea de puntos; `r` es un radio o uno por punto."""
        puntos = [Vector(p) for p in puntos]
        radios = r if isinstance(r, (list, tuple)) else [r] * len(puntos)
        if not self.fino:
            if max(radios) * 2 < self.umbral:
                return
            n = max(3 if n < 6 else 4, n // 2)
        lado, salida = None, []
        for i, p in enumerate(puntos):
            d = (puntos[min(i + 1, len(puntos) - 1)] - puntos[max(i - 1, 0)]).normalized()
            if lado is None:
                lado = d.cross(Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((0, 1, 0)))
            a = (lado - d * lado.dot(d)).normalized()
            lado, b = a, d.cross(a)
            salida.append([p + (a * math.cos(t) + b * math.sin(t)) * radios[i]
                           for t in ((j + .5) * math.tau / n for j in range(n))])
        self.anillos(salida, mat, suave, tapas)

    def viga(self, a, b, ancho, alto, mat, tapas=""):
        """Barra rectangular entre dos puntos, con `alto` en el plano vertical."""
        if not self.fino and max(ancho, alto) < self.umbral:
            return
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        lado = d.cross(Vector((0, 0, 1)) if abs(d.z) < .99 else Vector((0, 1, 0))).normalized()
        alza = lado.cross(d)
        forma = [(-1, -1), (-1, 1), (1, 1), (1, -1)]
        esquinas = [[p + lado * (s * ancho / 2) + alza * (t * alto / 2) for s, t in forma[::-1]] for p in (a, b)]
        self.anillos(esquinas, mat, False, tapas)

    def torno(self, perfil, mat, n=12, x=0.0, y=0.0, z=0.0, giro=0.0, suave=True):
        """Revolución de [(radio, altura)…] de abajo arriba alrededor de Z."""
        if not self.fino:
            if max(r for r, _ in perfil) * 2 < self.umbral:
                return
            n = max(4, n // 2)
        self.anillos([[(x + r * math.cos(giro + j * math.tau / n), y + r * math.sin(giro + j * math.tau / n), z + h)
                       for j in range(n)] for r, h in perfil], mat, suave)

    def moldura(self, perfil, y0, y1, mat, tapas=True):
        """Perfil [(x, z)…] extruido en Y: sale de la pared por abajo, sube y vuelve a la pared."""
        if not self.fino and max(p[1] for p in perfil) - min(p[1] for p in perfil) < self.umbral:
            return
        largo = 0
        for (x0, z0), (x1, z1) in zip(perfil, perfil[1:]):
            paso = math.hypot(x1 - x0, z1 - z0)
            a, b = y0 + self.desfase, y1 + self.desfase
            self.cara([(x0, y0, z0), (x0, y1, z0), (x1, y1, z1), (x1, y0, z1)], mat,
                      [(a, largo), (b, largo), (b, largo + paso), (a, largo + paso)])
            largo += paso
        if tapas:
            self.cara([(x, y0, z) for x, z in perfil], mat)
            self.cara([(x, y1, z) for x, z in reversed(perfil)], mat)

    def prisma(self, planta, z0, z1, mat, tapas="b", suave=False):
        """Planta [(x, y)…] antihoraria levantada de z0 a z1."""
        self.anillos([[(x, y, z) for x, y in planta] for z in (z0, z1)], mat, suave, tapas)

    def tira(self, y0, y1, x, z0, z1, mat, uv=None):
        self.cara([(x, y0, z0), (x, y1, z0), (x, y1, z1), (x, y0, z1)], mat, uv)

    def pared(self, alto, huecos, mat, fondo=.2, jamba=None, x=0.0, y0=-1.8, y1=1.8, z0=0.0, cortes=()):
        """Paño en X=x con huecos [(y0, y1, z0, z1)…] y sus mochetas; `cortes` son líneas horizontales extra."""
        ys = sorted({y0, y1, *(h[0] for h in huecos), *(h[1] for h in huecos)})
        zs = sorted({z0, alto, *(h[2] for h in huecos), *(h[3] for h in huecos), *cortes})
        for a, b in zip(ys, ys[1:]):
            for c, d in zip(zs, zs[1:]):
                if not any(h[0] <= a and b <= h[1] and h[2] <= c and d <= h[3] for h in huecos):
                    self.tira(a, b, x, c, d, mat)
        for a, b, c, d in huecos:
            self.mochetas(a, b, c, d, x - fondo, x, jamba or mat)

    def mochetas(self, a, b, c, d, x0, x1, mat, sin=""):
        if "i" not in sin and a > -1.799:
            self.cara([(x1, a, c), (x0, a, c), (x0, a, d), (x1, a, d)], mat)
        if "d" not in sin and b < 1.799:
            self.cara([(x0, b, c), (x1, b, c), (x1, b, d), (x0, b, d)], mat)
        if "s" not in sin and c > .001:
            self.cara([(x0, a, c), (x1, a, c), (x1, b, c), (x0, b, c)], mat)
        if "t" not in sin:
            self.cara([(x1, a, d), (x0, a, d), (x0, b, d), (x1, b, d)], mat)

    def marco(self, a, b, c, d, x, mat, v=(), h=(), g=.05, prof=.06, cristal="ventana"):
        """Cristal en X=x con cerco y barras: `v` son las Y de los montantes y `h` las Z de los travesaños."""
        if cristal:
            self.tira(a, b, x, c, d, cristal)
        x1 = x + prof
        self.caja(x, x1, a, a + g, c, d, mat, "aist")
        self.caja(x, x1, b - g, b, c, d, mat, "adst")
        self.caja(x, x1, a + g, b - g, c, c + g, mat, "aids")
        self.caja(x, x1, a + g, b - g, d - g, d, mat, "aidt")
        for y in v:
            self.caja(x, x1 - .008, y - g * .4, y + g * .4, c + g, d - g, mat, "ast")
        for z in h:
            self.caja(x, x1 - .004, a + g, b - g, z - g * .4, z + g * .4, mat, "aid")

    def arco(self, y0, y1, z0, arranque, z1, yc, r, mat, x=0.0, fondo=.3, n=10, jamba=None):
        """Paño de y0 a y1 y de z0 a z1 con un hueco rematado en medio punto de radio r."""
        self.tira(y0, yc - r, x, z0, arranque, mat)
        self.tira(yc + r, y1, x, z0, arranque, mat)
        puntos = [(yc - r * math.cos(i * math.pi / n), arranque + r * math.sin(i * math.pi / n)) for i in range(n + 1)]
        self.cara([(x, y0, z1), (x, y0, arranque), *((x, *p) for p in puntos[:n // 2 + 1]), (x, yc, z1)], mat)
        self.cara([(x, yc, z1), *((x, *p) for p in puntos[n // 2:]), (x, y1, arranque), (x, y1, z1)], mat)
        contorno = [(yc - r, z0), *puntos, (yc + r, z0)]
        for (a, b), (c, d) in zip(contorno, contorno[1:]):
            self.cara([(x, a, b), (x - fondo, a, b), (x - fondo, c, d), (x, c, d)], jamba or mat)

    def rotulo(self, x, y0, y1, z0, z1, borde="metal_pintado.gris", fondo=.08):
        self.caja(x - fondo, x, y0, y1, z0, z1, borde, "af")
        self.tira(y0, y1, x, z0, z1, "rotulo", UNO)

    def objeto(self, nombre):
        malla = bpy.data.meshes.new(nombre)
        malla.from_pydata(self.v, [], [f[0] for f in self.f])
        nombres = sorted({f[2] for f in self.f})
        for n in nombres:
            malla.materials.append(material(n))
        uv = malla.uv_layers.new(name="UV")
        for poligono, (_, coordenadas, mat, suave) in zip(malla.polygons, self.f):
            poligono.material_index = nombres.index(mat)
            poligono.use_smooth = suave
            for lazo, par in zip(poligono.loop_indices, coordenadas):
                uv.data[lazo].uv = par
        malla.set_sharp_from_angle(angle=math.radians(48))
        if self.centro:
            normales = [tuple(n.vector) for n in malla.corner_normals]
            for poligono in malla.polygons:
                if nombres[poligono.material_index].startswith("hojas"):
                    fuera = (poligono.center - Vector(self.centro)).normalized() * .8 + poligono.normal * .3
                    for lazo in poligono.loop_indices:
                        normales[lazo] = tuple(fuera.normalized())
            malla.normals_split_custom_set(normales)
        objeto = bpy.data.objects.new(nombre, malla)
        bpy.context.scene.collection.objects.link(objeto)
        return objeto


def material(nombre):
    m = bpy.data.materials.get(nombre)
    if not m:
        m = bpy.data.materials.new(nombre)
        m.diffuse_color = (*TINTES[nombre], 1)
    return m


REGISTRO = {}  # nombre → (función que llena la pieza, datos fijos)


def modulo(nombre, alto, pared, bandas=(), cajas=(), lejana=None):
    """Registra un módulo y su versión lejana: franjas (z0, z1, [(y0, y1, material)…]) sobre `pared` y cajas que sobresalen.

    `lejana` la sustituye por una función propia cuando la silueta no es un paño plano.
    """
    def lejos(p):
        z = 0.0
        for z0, z1, huecos in (*bandas, (alto, alto, [])):
            if z0 > z:
                p.tira(-1.8, 1.8, 0, z, z0, pared)
            y = -1.8
            for a, b, mat in huecos:
                if a > y:
                    p.tira(y, a, 0, z0, z1, pared)
                p.tira(a, b, 0, z0, z1, mat, UNO if mat == "rotulo" else None)
                y = b
            if huecos and y < 1.8:
                p.tira(y, 1.8, 0, z0, z1, pared)
            z = max(z, z1)
        for x1, a, b, c, d, mat in cajas:
            if mat == "rotulo":
                p.tira(a, b, x1, c, d, mat, UNO)
                p.caja(0, x1, a, b, c, d, "metal_pintado.gris", "afid")
            elif mat == "bandera":  # rótulo perpendicular a la calle
                p.cara([(.14, a, c), (x1, a, c), (x1, a, d), (.14, a, d)], "rotulo", UNO)
                p.cara([(x1, b, c), (.14, b, c), (.14, b, d), (x1, b, d)], "rotulo", UNO)
            elif d - c > 2 * (b - a):
                p.tira(a, b, x1, c, d, mat)
            else:
                p.caja(0, x1, a, b, c, d, mat, "aids" if c < .01 else "aid")

    def registra(funcion):
        REGISTRO[nombre] = (funcion, {"alto": alto, "ancho": 3.6}, {"desfase": 1.8})
        REGISTRO[nombre + "_lejos"] = (lejana or lejos, {"alto": alto, "ancho": 3.6}, {"desfase": 1.8})
        return funcion
    return registra


def pieza(nombre, lejos=None, **datos):
    """Registra una pieza suelta; `lejos` es el umbral de detalle de su versión lejana."""
    def registra(funcion):
        REGISTRO[nombre] = (funcion, datos, {})
        if lejos:
            REGISTRO[nombre + "_lejos"] = (funcion, datos, {"fino": False, "umbral": lejos})
        return funcion
    return registra


# ---------------------------------------------------------------- partes comunes

def bajante(p, y, alto, mat="metal_pintado.gris", r=.045, x=.085, z=0.0):
    p.tubo([(x, y, z), (x, y, alto)], r, mat, 6)
    for h in (z + .5, (z + alto) / 2 + .35):
        p.caja(0, x + r + .012, y - r - .012, y + r + .012, h, h + .05, mat, "a")


def cable(p, a, b, caida=.1, r=.012, mat="plastico.negro", tramos=5):
    a, b = Vector(a), Vector(b)
    p.tubo([a.lerp(b, t) - Vector((0, 0, caida * 4 * t * (1 - t))) for t in (i / tramos for i in range(tramos + 1))],
           r, mat, 3)


def aire(p, x, y, z, soporte=True):
    """Máquina exterior de aire acondicionado, con el ventilador hacia +X."""
    p.caja(x, x + .3, y - .4, y + .4, z, z + .56, "metal_pintado.crema")
    with p.en(x + .3, y - .1, z + .28, ry=math.pi / 2):
        p.torno([(.235, 0), (.235, .025), (.205, .025), (.2, .004), (.07, .004), (.06, .018), (0, .018)], "plastico.negro", 12)
    for i in range(3):
        p.caja(x + .3, x + .325, y - .33, y + .13, z + .155 + i * .125, z + .165 + i * .125, "metal_pintado.crema", "aid")
    if soporte:
        for lado in (-.3, .3):
            p.viga((0, y + lado, z - .02), (x + .32, y + lado, z - .02), .035, .035, "galvanizado", "b")
            p.viga((0, y + lado, z - .3), (x + .28, y + lado, z - .03), .025, .025, "galvanizado")


def persiana(p, y0, y1, z0, z1, x, mat, paso=.1):
    n = round((z1 - z0) / paso)
    alto = (z1 - z0) / n
    for i in range(n):
        z = z0 + i * alto
        p.moldura([(x, z), (x + .028, z + alto * .3), (x + .028, z + alto * .7), (x, z + alto)], y0, y1, mat, False)


def farolillo(p, x, y, z, r=.17):
    """Farolillo de papel con costillas; z es el centro."""
    perfil = [(r * .5, -r * 1.35)]
    for i in range(3):
        t = -.95 + i * .95
        perfil += [(r * math.sqrt(max(.1, 1 - (t / 1.45) ** 2)), t * r)]
    perfil.append((r * .5, r * 1.35))
    p.torno(perfil, "luz.farolillo", 9, x, y, z)
    p.torno([(r * .55, 0), (r * .55, .05), (0, .05)], "plastico.negro", 6, x, y, z + r * 1.33)
    p.torno([(0, 0), (r * .55, 0), (r * .55, .05)], "plastico.negro", 6, x, y, z - r * 1.33 - .05)
    p.luz(x + .1, y, z, ROJA, .35)


def tejadillo(p, y0, y1, x1, z0, z1, mat="pizarra.teja", paso=.2):
    """Alero de tejas curvas de la pared (z1) al borde (x1, z0)."""
    p.cara([(x1, y0, z0), (x1, y1, z0), (0, y1, z1), (0, y0, z1)], mat)
    p.cara([(0, y1, z1 - .06), (x1, y1, z0 - .05), (x1, y0, z0 - .05), (0, y0, z1 - .06)], "madera.oscura")
    p.caja(x1 - .02, x1, y0, y1, z0 - .07, z0 + .01, "madera.oscura")
    for y in (y0, y1):
        p.cara([(0, y, z1 - .06), (x1, y, z0 - .05), (x1, y, z0), (0, y, z1)], "madera.oscura", doble=True)
    n = round((y1 - y0) / paso)
    for i in range(n):
        y = y0 + (i + .5) * (y1 - y0) / n
        curva = [(.05, 0), (.03, .04), (-.03, .04), (-.05, 0)]
        p.anillos([[(x, y + a, z + b) for a, b in curva] for x, z in ((x1 + .025, z0), (0, z1))], mat, cerrado=False)


def flecos(p, x, y0, y1, z0, z1, n, mat, vuelo=.05):
    """Cortinilla de tela partida en n paños."""
    ancho = (y1 - y0) / n
    for i in range(n):
        a, b = y0 + i * ancho + .008, y0 + (i + 1) * ancho - .008
        m, s = (a + b) / 2, vuelo * (1 if i % 2 else .6)
        medio = (z0 + z1) / 2
        for c, d, e, f in ((a, m, 0, s), (m, b, s, .01)):
            p.cara([(x + e * 1.2, c, z0), (x + f * 1.2, d, z0), (x + f * .5, d, medio), (x + e * .5, c, medio)], mat, doble=True)
            p.cara([(x + e * .5, c, medio), (x + f * .5, d, medio), (x, d, z1), (x, c, z1)], mat, doble=True)


def forjado(p, mat, z=0.0, alto=.16, vuelo=.05):
    p.moldura([(0, z), (vuelo, z), (vuelo, z + alto - .02), (0, z + alto)], -1.8, 1.8, mat)


# ---------------------------------------------------------------- Tokio

@modulo("tokio_bajo_1", 4.2, "enlucido.gris", [(.12, 2.75, [(-1.8, 1.8, "escaparate")])], [(.5, -1.8, 1.8, 2.95, 3.75, "rotulo")])
def tokio_bajo_1(p):
    p.pared(4.2, [(-1.8, 1.8, .12, 2.8)], "enlucido.gris", .22, "metal_pintado.blanco", cortes=(2.95, 3.75))
    p.marco(-1.8, 1.8, .12, 2.8, -.2, "galvanizado", v=(-.92, -.88, 0, .88, .92), h=(2.3,), g=.06, cristal="escaparate")
    for y in (-.06, .06):  # tiradores de las hojas correderas
        p.viga((-.11, y, .9), (-.11, y, 1.5), .02, .03, "galvanizado", "ab")
    for y0, y1 in ((-1.74, -.94), (.94, 1.74)):  # franja opaca y estantería baja tras el cristal
        p.caja(-.2, -.17, y0, y1, .18, .62, "plastico.blanco", "a")
        p.caja(-.2, -.168, y0, y1, .5, .54, "plastico.azul", "a")
    p.caja(-.2, -.08, -.55, .55, 2.36, 2.5, "plastico.gris", "a")
    p.caja(0, .5, -1.8, 1.8, 2.93, 2.98, "metal_pintado.blanco", "a")
    p.rotulo(.5, -1.8, 1.8, 3.05, 3.66, "metal_pintado.blanco", .5)
    p.caja(0, .53, -1.8, 1.8, 3.66, 3.75, "luz.verde", "a")
    p.caja(0, .53, -1.8, 1.8, 2.98, 3.05, "luz.azul", "a")
    for y in (-1.2, 0, 1.2):
        p.caja(.12, .38, y - .45, y + .45, 2.905, 2.93, "luz.blanca", "t")
    p.caja(.5, .56, -1.8, 1.8, 3.75, 3.78, "metal_pintado.gris")
    p.caja(-.2, .04, -1.8, 1.8, 0, .12, "azulejo.blanco", "a")
    p.caja(.1, .42, 1.05, 1.42, 0, .86, "plastico.gris")
    p.caja(.42, .43, 1.1, 1.37, .55, .72, "plastico.negro", "a")
    p.caja(.1, .42, 1.43, 1.78, 0, .86, "plastico.verde")
    p.caja(.42, .43, 1.48, 1.73, .55, .72, "plastico.negro", "a")
    p.caja(.06, .8, -.8, .8, 0, .015, "goma", "as")
    p.tubo([(.05, -1.8, 4.02), (.05, 1.8, 4.02)], .025, "plastico.gris", 6)
    p.caja(0, .13, -1.5, -1.25, 3.87, 4.12, "metal_pintado.gris", "a")
    p.caja(0, .1, .9, 1.0, 3.88, 3.98, "plastico.blanco", "a")
    p.tubo([(.08, .95, 3.92), (.26, .95, 3.86)], .04, "plastico.blanco", 8, "ab")
    p.luz(.8, 0, 2.7, BLANCA, 1.0)
    p.luz(.9, 0, 3.4, (.6, 1, .85), .4)


@modulo("tokio_bajo_2", 4.2, "madera.oscura", [(.5, 2.5, [(-1.65, 1.6, "ventana")])],
        [(.75, -1.8, 1.8, 2.85, 3.05, "pizarra.teja"), (.12, -1.2, 1.2, 3.42, 3.98, "rotulo")])
def tokio_bajo_2(p):
    p.pared(4.2, [(-1.66, -.22, .62, 2.55), (.02, 1.62, .1, 2.55)], "madera.oscura", .16, "madera.oscura", cortes=(2.8, 3.4))
    for i in range(19):  # tablas verticales del zócalo
        y = -1.8 + i * .2
        if y < -.1 or y > 1.6:
            p.caja(0, .02, y - .012, y + .012, 0, .62 if y < -.1 else 2.55, "madera.oscura", "as")
    p.caja(0, .06, -1.7, -.18, .56, .63, "madera", "a")
    p.marco(-1.66, -.22, .62, 2.55, -.12, "madera", g=.055)
    for i in range(11):
        y = -1.54 + i * .12
        p.caja(-.07, -.03, y - .014, y + .014, .67, 2.5, "madera", "ast")
    for z in (1.1, 1.95):
        p.caja(-.1, -.045, -1.6, -.27, z, z + .03, "madera", "aid")
    p.marco(.02, .84, .1, 2.12, -.14, "madera", h=(.75,), g=.07)
    p.marco(.8, 1.62, .1, 2.12, -.1, "madera", h=(.75,), g=.07)
    p.caja(-.14, -.05, .02, 1.62, 2.1, 2.2, "madera", "a")
    p.tira(.02, 1.62, -.12, 2.2, 2.55, "ventana")
    for a, x in ((.09, -.1), (.87, -.06)):
        p.caja(x - .03, x, a, a + .68, .17, .7, "madera.oscura", "a")
        for i in range(5):
            y = a + .06 + i * .14
            p.tira(y - .009, y + .009, x, .8, 2.06, "madera")
        for z in (1.2, 1.62):
            p.caja(x - .035, x - .004, a, a + .68, z, z + .018, "madera", "aid")
    p.tubo([(.1, -.04, 2.42), (.1, 1.68, 2.42)], .018, "madera", 6, "ab")
    flecos(p, .1, .02, 1.62, 1.78, 2.41, 4, "tela.indigo")
    p.caja(-.14, .22, -.02, 1.66, 0, .1, "piedra.gris", "a")
    tejadillo(p, -1.8, 1.8, .75, 2.86, 3.2)
    for y in (-1.5, -.5, .5, 1.5):
        p.viga((0, y, 2.72), (.66, y, 2.84), .05, .07, "madera", "b")
    p.rotulo(.12, -1.2, 1.2, 3.42, 3.98, "madera", .12)
    for y in (-.8, .8):
        p.tubo([(.04, y, 4.06), (.4, y, 4.12), (.44, y, 4.04)], .012, "metal_pintado.negro", 4)
        p.torno([(.09, -.08), (.05, 0), (0, .02)], "metal_pintado.negro", 8, .44, y, 4.03)
        p.luz(.5, y, 3.9, CALIDA, .3)
    for y in (-1.45, -.98, -.5):
        p.tubo([(.5, y, 2.8), (.5, y, 2.6)], .006, "plastico.negro", 3)
        farolillo(p, .5, y, 2.32)
    p.caja(.02, .3, -1.65, -1.2, 0, .3, "plastico.amarillo")  # cajas de botellas
    p.caja(.03, .31, -1.63, -1.18, .3, .6, "plastico.rojo", "s")
    for i in range(4):
        p.tubo([(.17 + .07 * (i % 2), -1.52 + i * .09, .6), (.17 + .07 * (i % 2), -1.52 + i * .09, .7)], .028, "plastico.verde", 5, "b")
    p.torno([(.1, 0), (.15, .28), (.13, .28), (.12, .24), (0, .24)], "piedra.oscura", 8, .24, -.45, 0)
    for i in range(12):
        a, r = i * 2.4, .1 + .02 * (i % 4)
        p.cara([(.24, -.45, .26), (.24 + r * math.cos(a - .5), -.45 + r * math.sin(a - .5), .5 + .03 * (i % 5)),
                (.24 + 1.6 * r * math.cos(a), -.45 + 1.6 * r * math.sin(a), .6 + .05 * (i % 4))], "hojas", UNO[:3], doble=True)
    p.luz(.45, .8, 2.3, CALIDA, .7)


@modulo("tokio_bajo_3", 4.2, "enlucido.crema", [(.05, 2.9, [(-1.65, .75, "metal_pintado.verdeagua")])], [(.3, -1.7, .8, 2.9, 3.3, "metal_pintado.gris")])
def tokio_bajo_3(p):
    p.pared(4.2, [(-1.65, .75, 0, 2.92)], "enlucido.crema", .14, "hormigon", cortes=(.4, 3.35))
    persiana(p, -1.65, .75, .08, 2.92, -.12, "metal_pintado.verdeagua")
    p.caja(-.12, -.06, -1.65, .75, .02, .1, "galvanizado", "a")
    p.caja(-.06, -.03, -.65, -.35, .3, .36, "galvanizado", "a")
    for y in (-1.65, .69):
        p.caja(-.12, .02, y, y + .06, 0, 2.92, "galvanizado", "as")
    p.moldura([(0, 2.92), (.3, 2.92), (.32, 2.96), (.32, 3.2), (.24, 3.3), (0, 3.33)], -1.7, .8, "metal_pintado.gris")
    for fila in range(4):  # buzones
        for col in range(2):
            y, z = .95 + col * .36, .95 + fila * .2
            p.caja(0, .2, y, y + .34, z, z + .185, "galvanizado", "a")
            p.caja(.2, .208, y + .05, y + .29, z + .12, z + .15, "plastico.negro", "a")
            p.caja(.2, .222, y + .15, y + .19, z + .04, z + .08, "galvanizado.oscuro", "a")
    p.caja(0, .24, .92, 1.68, 1.76, 1.79, "galvanizado", "a")
    for y in (1.05, 1.42):  # contadores
        p.caja(0, .12, y - .13, y + .13, 2.15, 2.55, "plastico.gris", "a")
        with p.en(.12, y, 2.4, ry=math.pi / 2):
            p.torno([(.09, 0), (.08, .04), (0, .045)], "plastico.cristal", 8)
        p.tubo([(.05, y, 2.15), (.05, y, 1.8)], .018, "plastico.gris", 5)
        p.tubo([(.05, y, 2.55), (.05, y, 4.2)], .018, "plastico.gris", 5)
    bajante(p, 1.72, 4.2, "metal_pintado.crema")
    p.tubo([(.06, -1.8, 3.95), (.06, 1.6, 3.95)], .022, "plastico.gris", 5)
    p.tubo([(.05, -1.73, 0), (.05, -1.73, 3.6), (.05, -1.5, 3.85), (.05, -1.5, 4.2)], .02, "metal_pintado.crema", 5)
    p.caja(0, .1, .1, .28, 3.5, 3.62, "plastico.gris", "a")
    p.torno([(.02, -.1), (.07, -.07), (.07, .05), (.03, .08)], "luz.calida", 8, .16, .19, 3.48)
    p.caja(0, .5, -1.6, -1.52, 3.45, 3.5, "metal_pintado.gris")
    p.caja(.04, .5, -1.59, -1.53, 3.38, 4.1, "metal_pintado.gris", "id")
    p.cara([(.04, -1.59, 3.38), (.5, -1.59, 3.38), (.5, -1.59, 4.1), (.04, -1.59, 4.1)], "rotulo", UNO)
    p.cara([(.5, -1.53, 3.38), (.04, -1.53, 3.38), (.04, -1.53, 4.1), (.5, -1.53, 4.1)], "rotulo", UNO)
    p.torno([(.17, 0), (.21, .42), (.23, .42), (.23, .46), (.1, .5), (0, .5)], "plastico.azul", 10, .28, -1.35, 0)
    p.caja(.05, .32, -1.0, -.55, 0, .3, "plastico.gris")
    p.luz(.35, .19, 3.4, CALIDA, .45)


def maquina(p, frente, lado="metal_pintado.blanco"):
    """Máquina de bebidas: 0,72 de fondo, 1,0 de ancho, 1,83 de alto; la espalda en X=0."""
    p.caja(0, .7, -.5, .5, .06, 1.83, lado, "f")
    p.caja(.05, .66, -.46, .46, 0, .06, "plastico.negro", "ts")
    p.pared(1.83, [(-.42, .42, .84, 1.72), (-.32, .3, .2, .42), (.18, .42, .55, .74)], frente, .06, "plastico.negro", x=.72, y0=-.5, y1=.5, z0=.06)
    for a, b, c, d in ((-.5, .5, .06, .06), (-.5, .5, 1.83, 1.83)):
        p.cara([(.7, a, c), (.7, b, c), (.72, b, d), (.72, a, d)] if c < 1 else [(.72, a, c), (.72, b, c), (.7, b, d), (.7, a, d)], frente)
    for y in (-.5, .5):
        p.caja(.7, .72, min(y, y * .999), max(y, y * .999), .06, 1.83, frente, "afst")
    p.tira(-.42, .42, .665, .84, 1.72, "luz.blanca")
    p.caja(.665, .71, -.42, .42, 1.66, 1.72, "plastico.negro", "at")
    colores = ("plastico.rojo", "plastico.azul", "plastico.verde", "plastico.amarillo", "plastico.negro", "plastico.naranja")
    for fila in range(3):
        z = .87 + fila * .275
        p.caja(.665, .715, -.42, .42, z - .03, z, "plastico.gris", "a")
        for i in range(8):
            y = -.37 + i * .105
            alto = .15 if fila else .19
            p.anillos([[(.692 + r * a, y + r * b, z + h) for a, b in ((0, -1), (.9, -.45), (.9, .45), (0, 1))]
                       for r, h in ((.031, 0), (.031, alto * .75), (.013, alto))], colores[(i * 5 + fila * 2) % 6], cerrado=False)
        p.tira(-.4, .4, .716, z - .024, z - .008, "luz.azul")
    p.tira(-.32, .3, .66, .2, .42, "plastico.negro")
    p.caja(.70, .73, -.3, .28, .33, .41, "plastico.gris", "a")
    p.tira(.18, .42, .66, .55, .74, "plastico.negro")
    p.caja(.72, .735, -.05, .1, .6, .72, "galvanizado", "a")
    p.caja(.72, .728, -.42, -.12, .55, .74, "rotulo", "a")


@modulo("tokio_bajo_4", 4.2, "azulejo.marron", [(0, 2.6, [(-1.45, -.15, "ventana"), (.35, 1.4, "luz.tenue")])], [(.7, -1.6, 0, 2.7, 2.85, "hormigon")])
def tokio_bajo_4(p):
    p.pared(4.2, [(-1.45, -.15, 0, 2.6)], "azulejo.marron", 0, cortes=(.3, 2.9))
    p.mochetas(-1.45, -.15, 0, 2.6, -1.6, 0, "enlucido.crema")
    p.cara([(-1.6, -1.45, 0), (0, -1.45, 0), (0, -.15, 0), (-1.6, -.15, 0)], "azulejo.blanco")
    p.tira(-1.45, -.15, -1.6, 0, 2.6, "enlucido.crema")
    for i in range(6):  # escalera que se pierde hacia dentro
        x = -.35 - i * .21
        p.caja(x - .25, x, -1.45, -.15, .17 * i, .17 * (i + 1), "hormigon", "aids")
        p.caja(x - .04, x + .006, -1.44, -.16, .17 * (i + 1) - .02, .17 * (i + 1) + .005, "goma", "as")
    p.tubo([(-.3, -.22, .95), (-1.5, -.22, 1.95)], .02, "galvanizado", 6, "ab")
    p.caja(-1.1, -.4, -1.0, -.6, 2.54, 2.6, "luz.blanca", "t")
    p.caja(-.02, .05, -1.52, -1.45, 0, 2.67, "galvanizado", "as")
    p.caja(-.02, .05, -.15, -.08, 0, 2.67, "galvanizado", "as")
    p.caja(-.02, .05, -1.45, -.15, 2.6, 2.67, "galvanizado", "aid")
    p.caja(0, .75, -1.62, .02, 2.72, 2.84, "hormigon", "a")
    p.caja(.7, .76, -1.62, .02, 2.84, 2.9, "galvanizado")
    p.caja(.2, .5, -1.1, -.5, 2.69, 2.72, "luz.calida", "t")
    for i in range(4):  # directorio de locales
        p.rotulo(.07, -1.4, -.2, 2.98 + i * .27, 3.22 + i * .27, "plastico.negro", .07)
    p.caja(0, .06, .02, .2, 1.2, 1.5, "galvanizado", "a")
    p.caja(.06, .066, .05, .17, 1.38, 1.46, "plastico.negro", "a")
    with p.en(.06, .9, 0):
        maquina(p, "metal_pintado.rojo")
    p.caja(.02, .62, 1.45, 1.76, 0, .75, "plastico.gris")  # cubo de latas
    for z in (.42, .58):
        p.caja(.62, .63, 1.5, 1.71, z, z + .1, "plastico.negro", "a")
    p.tubo([(.05, .3, 0), (.05, .3, 2.2), (.05, 1.5, 2.2), (.05, 1.5, 4.2)], .022, "plastico.gris", 5)
    p.caja(0, .16, .5, .95, 3.0, 3.6, "metal_pintado.gris", "a")
    p.caja(.16, .168, .55, .9, 3.05, 3.55, "metal_pintado.crema", "a")
    p.moldura([(0, 4.04), (.06, 4.04), (.06, 4.2)], -1.8, 1.8, "hormigon", False)
    p.luz(-.7, -.8, 2.3, BLANCA, .5)
    p.luz(1.0, .9, 1.4, BLANCA, .6)
    p.luz(.4, -.8, 2.6, CALIDA, .4)


@modulo("tokio_bajo_5", 4.2, "metal_pintado.negro", [(.1, 2.7, [(-1.4, 1.4, "escaparate")])],
        [(.55, -1.8, 1.8, 3.0, 4.05, "rotulo"), (.5, -1.8, 1.8, 2.78, 2.95, "luz.rosa")])
def tokio_bajo_5(p):
    p.pared(4.2, [(-1.4, 1.4, 0, 2.75)], "metal_pintado.negro", .7, "metal_pintado.blanco")
    p.cara([(-.7, -1.4, .02), (0, -1.4, .02), (0, 1.4, .02), (-.7, 1.4, .02)], "azulejo.blanco")
    p.marco(-1.4, 1.4, .02, 2.75, -.7, "galvanizado", v=(-.7, 0, .7), h=(2.25,), g=.05, cristal="escaparate")
    for a, b in ((-1.8, -1.4), (1.4, 1.8)):  # pilares con tubos de luz
        p.caja(0, .5, a, b, 0, 2.78, "metal_pintado.negro", "as")
        for i, color in enumerate(("luz.rosa", "luz.azul", "luz.ambar")):
            y = a + .08 + i * .12
            p.tubo([(.53, y, .3), (.53, y, 2.7)], .022, color, 6, "ab")
        p.caja(.5, .54, a + .03, b - .03, .1, .22, "galvanizado", "a")
    p.caja(0, .55, -1.8, 1.8, 2.78, 2.95, "metal_pintado.negro", "a")
    for z, color in ((2.81, "luz.rosa"), (2.86, "luz.azul"), (2.91, "luz.ambar")):
        p.tubo([(.57, -1.78, z), (.57, 1.78, z)], .02, color, 6, "ab")
    p.rotulo(.55, -1.8, 1.8, 3.0, 4.0, "metal_pintado.negro", .55)
    for z in (2.98, 4.02):  # bombillas del rótulo
        for i in range(12):
            y = -1.65 + i * .3
            p.torno([(.035, 0), (.03, .03), (0, .045)], "luz.ambar", 5, .585, y, z - .02)
    p.caja(0, .6, -1.8, 1.8, 4.05, 4.1, "metal_pintado.negro", "a")
    for x in (-.5, -.15, .25):  # techo de plafones
        for y in (-1.05, -.35, .35, 1.05):
            p.caja(x - .08, x + .08, y - .2, y + .2, 2.73 if x < 0 else 2.76, 2.75 if x < 0 else 2.78, "luz.blanca", "t")
    with p.en(-.55, -1.05, .02):  # máquina de gancho en el soportal
        p.caja(0, .5, -.3, .3, 0, .75, "plastico.rojo", "as")
        p.caja(.5, .56, -.22, .22, .5, .6, "plastico.negro", "a")
        p.caja(0, .5, -.3, .3, .75, 1.6, "escaparate", "ast")
        for y in (-.3, .27):
            p.caja(.47, .505, y, y + .03, .75, 1.6, "galvanizado", "ast")
        p.caja(0, .5, -.3, .3, 1.6, 1.85, "luz.rosa", "as")
    p.luz(.2, 0, 2.5, BLANCA, .9)
    p.luz(1.0, 0, 2.9, (1, .3, .7), .9)
    p.luz(1.0, 0, 3.6, AMBAR, .5)


@modulo("tokio_piso_1", 3.3, "enlucido.crema", [(.95, 2.3, [(-1.3, .6, "ventana")])], [(.4, .8, 1.6, .55, 1.11, "metal_pintado.crema")])
def tokio_piso_1(p):
    p.pared(3.3, [(-1.3, .6, .95, 2.3)], "enlucido.crema", .14, cortes=(.16,))
    forjado(p, "hormigon")
    p.marco(-1.3, -.32, .95, 2.3, -.1, "galvanizado", g=.045)
    p.marco(-.38, .6, .95, 2.3, -.07, "galvanizado", g=.045)
    p.moldura([(0, .87), (.1, .87), (.1, .91), (0, .95)], -1.38, .68, "hormigon.claro")
    p.moldura([(0, 2.34), (.22, 2.36), (.22, 2.39), (0, 2.44)], -1.4, .7, "metal_pintado.gris")
    for z in (1.12, 1.32, 1.52):  # quitamiedos de la ventana
        p.tubo([(.12, -1.3, z), (.12, .6, z)], .012, "galvanizado", 4)
    for y in (-1.3, -.35, .6):
        p.viga((.12, y, .92), (.12, y, 1.54), .025, .025, "galvanizado", "b")
    aire(p, .1, 1.2, .5)
    p.tubo([(.05, 1.0, 1.06), (.05, .85, 1.3), (.05, .85, 2.5)], .035, "plastico.blanco", 6, "b")
    p.caja(0, .09, .8, .9, 2.45, 2.6, "plastico.blanco", "a")
    p.tubo([(.05, 1.05, .52), (.05, 1.0, .3), (.05, 1.6, .16)], .012, "plastico.gris", 4)
    bajante(p, 1.68, 3.3, "metal_pintado.crema")
    for y in (-1.55, .95):  # salidas de ventilación
        with p.en(0, y, 2.75, ry=math.pi / 2):
            p.torno([(.09, 0), (.09, .06), (.05, .09), (0, .09)], "galvanizado", 8)
    p.tubo([(.03, -1.8, 2.98), (.03, 1.6, 2.98)], .012, "plastico.negro", 4)


@modulo("tokio_piso_2", 3.3, "enlucido.gris", [(.12, 2.3, [(-1.2, 1.2, "ventana")])], [(1.0, -1.8, 1.8, -.14 + .14, .16, "hormigon"), (.98, -1.8, 1.8, 1.08, 1.14, "metal_pintado.gris")])
def tokio_piso_2(p):
    p.pared(3.3, [(-1.2, 1.2, .16, 2.3)], "enlucido.gris", .14, cortes=(2.7,))
    p.marco(-1.2, .04, .16, 2.3, -.1, "galvanizado", g=.05)
    p.marco(-.04, 1.2, .16, 2.3, -.065, "galvanizado", g=.05)
    p.moldura([(0, 0), (.96, 0), (1.0, .02), (1.0, .2), (.9, .2), (.9, .16), (0, .16)], -1.8, 1.8, "hormigon")
    for i in range(25):  # barrotes
        y = -1.74 + i * .145
        p.viga((.95, y, .2), (.95, y, 1.08), .018, .018, "metal_pintado.gris")
    p.caja(.915, .985, -1.8, 1.8, 1.08, 1.13, "metal_pintado.gris")
    p.caja(.93, .97, -1.8, 1.8, .28, .31, "metal_pintado.gris", "id")
    for y in (-1.8, 1.76):
        p.caja(.92, .98, y, y + .04, .16, 1.1, "metal_pintado.gris", "st")
    p.caja(.02, .88, 1.74, 1.79, .2, 1.9, "plastico.blanco", "a")  # mampara entre viviendas
    aire(p, .12, -1.38, .22, False)
    p.tubo([(.06, -1.0, .75), (.06, -1.5, 1.2), (.06, -1.5, 2.6)], .035, "plastico.blanco", 6)
    for z in (1.98,):  # tendedero
        p.tubo([(.68, -1.5, z), (.68, 1.6, z)], .015, "galvanizado", 5, "ab")
        for y in (-1.3, 1.4):
            p.viga((0, y, z + .1), (.72, y, z), .03, .03, "galvanizado", "b")
    for y, ancho, largo, mat in ((-.85, .46, .62, "tela.blanca"), (-.25, .38, .8, "tela.gris"), (.3, .5, .55, "tela.rosa"), (.95, .55, .9, "tela.blanca")):
        a, b, c = y - ancho / 2, y, y + ancho / 2
        for q, r, e, f in ((a, b, 0, .05), (b, c, .05, -.02)):
            p.cara([(.69 + e, q, 1.98 - largo), (.69 + f, r, 1.98 - largo), (.695, r, 1.99), (.695, q, 1.99)], mat, doble=True)
    p.caja(.35, .55, -.3, .3, -.0 - .015, .0, "luz.tenue", "t")
    p.caja(0, .06, -.12, .12, 2.42, 2.52, "luz.calida", "a")
    p.luz(.3, 0, 2.3, CALIDA, .25)


@modulo("tokio_piso_3", 3.3, "metal_pintado.gris", [(.85, 2.65, [(-1.8, 1.8, "ventana")])])
def tokio_piso_3(p):
    p.pared(3.3, [(-1.8, 1.8, .85, 2.65)], "metal_pintado.gris", .12, "galvanizado")
    p.marco(-1.8, 1.8, .85, 2.65, -.1, "galvanizado", v=(-.9, 0, .9), h=(1.25,), g=.05)
    for i, bajada in enumerate((.75, .2, .5, .95)):  # estores a distinta altura
        a = -1.77 + i * .9
        n = max(1, round(bajada / .12))
        for k in range(n):
            z = 2.6 - (k + 1) * .12
            p.moldura([(-.095, z), (-.08, z + .03), (-.09, z + .12)], a, a + .84, "tela.blanca", False)
    for i in range(5):  # montantes verticales salientes
        y = min(1.77, max(-1.77, -1.8 + i * .9))
        p.caja(0, .09, y - .03, y + .03, 0, 3.3, "galvanizado", "ast")
    p.moldura([(0, .74), (.13, .74), (.13, .8), (0, .85)], -1.8, 1.8, "galvanizado")
    p.moldura([(0, 2.65), (.13, 2.68), (.13, 2.75), (0, 2.78)], -1.8, 1.8, "galvanizado")
    for i in range(4):  # paneles del antepecho
        a = -1.74 + i * .9
        p.caja(0, .03, a + .03, a + .81, .12, .66, "metal_pintado.crema", "a")
        p.caja(0, .03, a + .03, a + .81, 2.86, 3.2, "metal_pintado.crema", "a")
    aire(p, .12, .45, .1)
    p.tubo([(.06, .82, .4), (.06, .82, 2.9)], .03, "plastico.blanco", 6, "b")


@modulo("tokio_piso_4", 3.3, "azulejo.blanco", [(.7, 2.5, [(-.2, .5, "ventana")])], [(.96, -1.46, -1.26, .12, 3.18, "bandera")])
def tokio_piso_4(p):
    p.pared(3.3, [(-.2, .5, .7, 2.5)], "azulejo.blanco", .16, "galvanizado", cortes=(.14,))
    forjado(p, "hormigon.claro", 0, .14, .035)
    p.marco(-.2, .5, .7, 2.5, -.1, "metal_pintado.negro", h=(1.9,), g=.05)
    p.moldura([(0, .62), (.09, .62), (.09, .66), (0, .7)], -.27, .57, "galvanizado")
    for i in range(6):  # reja
        y = -.13 + i * .112
        p.viga((.06, y, .72), (.06, y, 1.88), .015, .015, "metal_pintado.negro")
    for z in (.75, 1.85):
        p.caja(0, .07, -.18, .48, z, z + .025, "metal_pintado.negro", "a")
    p.pared(2.62, [(.98, 1.6, 2.0, 2.62)], "metal_pintado.gris", 0, x=.05, y0=.92, y1=1.66, z0=1.94)  # rejilla
    p.caja(0, .05, .92, 1.66, 1.94, 2.68, "metal_pintado.gris", "af")
    p.tira(.98, 1.6, .012, 2.0, 2.68, "plastico.negro")
    p.caja(.045, .05, .92, 1.66, 2.62, 2.68, "metal_pintado.gris", "a")
    for i in range(7):
        z = 2.02 + i * .087
        p.cara([(.05, .98, z), (.05, 1.6, z), (.015, 1.6, z + .07), (.015, .98, z + .07)], "metal_pintado.gris")
    p.tubo([(.13, 1.3, .14), (.13, 1.3, 1.6), (.13, 1.3, 1.94)], .1, "galvanizado", 8)  # conducto
    p.caja(0, .26, 1.15, 1.45, 1.7, 1.94, "galvanizado", "a")
    for z in (.5, 1.2):
        p.caja(0, .245, 1.18, 1.42, z, z + .04, "galvanizado", "a")
    # rótulo en bandera, a dos caras
    p.caja(.14, .96, -1.46, -1.26, .12, 3.18, "metal_pintado.negro", "id")
    p.cara([(.14, -1.46, .12), (.96, -1.46, .12), (.96, -1.46, 3.18), (.14, -1.46, 3.18)], "rotulo", UNO)
    p.cara([(.96, -1.26, .12), (.14, -1.26, .12), (.14, -1.26, 3.18), (.96, -1.26, 3.18)], "rotulo", UNO)
    for z in (.35, 1.65, 2.95):
        p.viga((0, -1.36, z), (.14, -1.36, z), .05, .05, "galvanizado")
    p.tubo([(.04, -1.0, 0), (.04, -1.0, 3.3)], .02, "plastico.gris", 5)
    p.tubo([(.04, -.92, 0), (.04, -.92, 2.75), (.04, -.7, 2.95), (.04, 1.8, 2.95)], .02, "plastico.gris", 5)
    p.caja(0, .12, -1.12, -.8, .9, 1.25, "metal_pintado.gris", "a")
    p.luz(.6, -1.36, 1.6, (1, .8, .7), .5)


@modulo("tokio_piso_5", 3.3, "hormigon", [(.12, 2.2, [(-1.6, -.75, "metal_pintado.gris")])],
        [(1.5, -1.8, -.95, 0, .1, "metal_pintado.verde"), (1.5, .95, 1.8, 1.6, 1.7, "metal_pintado.verde")])
def tokio_piso_5(p):
    m = "metal_pintado.verde"
    p.pared(3.3, [(-1.6, -.75, .1, 2.2), (.3, 1.0, 1.3, 2.1)], "hormigon", .12, "hormigon.oscuro")
    p.tira(-1.6, -.75, -.1, .1, 2.2, "metal_pintado.gris")
    p.caja(-.1, -.07, -1.5, -.85, 1.3, 2.05, "galvanizado", "a")
    p.caja(-.1, -.02, -.95, -.87, 1.0, 1.12, "galvanizado", "a")
    p.marco(.3, 1.0, 1.3, 2.1, -.09, "galvanizado", v=(.65,), g=.04)
    p.caja(0, .1, -1.4, -.95, 2.35, 2.55, "luz.verde", "a")
    p.caja(0, 1.55, -1.8, -.95, 0, .1, m, "a")
    p.caja(0, 1.55, .95, 1.8, 1.6, 1.7, m, "a")
    for y in (-1.76, 1.76):
        for x in (.06, 1.5):
            p.caja(x - .04, x + .04, y - .04, y + .04, 0, 3.3, m, "st")
    for x0, z0, sentido in ((.82, .1, 1), (.1, 1.7, -1)):  # dos tramos en zigzag
        x1 = x0 + .66
        a = Vector((0, -.95 * sentido, z0 - .05))
        b = Vector((0, .95 * sentido, z0 + 1.55))
        for x in (x0, x1):
            p.viga((x, a.y, a.z), (x, b.y, b.z), .03, .2, m)
            p.viga((x, a.y, a.z + 1.0), (x, b.y, b.z + 1.0), .035, .035, m)
            p.viga((x, a.y, a.z + .55), (x, b.y, b.z + .55), .02, .02, m)
            for t in (.1, .37, .63, .9):
                q = a.lerp(b, t)
                p.viga((x, q.y, q.z), (x, q.y, q.z + 1.0), .025, .025, m)
        for i in range(8):
            t = (i + .5) / 8
            y, z = a.y + (b.y - a.y) * t, z0 + 1.6 * (i + 1) / 8 - .1
            p.caja(x0, x1, y - .13, y + .13, z - .015, z + .015, "galvanizado")
    for y0, y1, z in ((-1.76, -.95, .1), (.95, 1.76, 1.7)):  # barandillas de los descansillos
        borde = -1.76 if y0 < 0 else 1.76
        for h in (.5, 1.0):
            p.viga((1.5, y0, z + h), (1.5, y1, z + h), .03, .03, m)
            p.viga((.06, borde, z + h), (1.5, borde, z + h), .03, .03, m)
        for i in range(4):
            y = y0 + .16 + i * .2
            p.viga((1.5, y, z), (1.5, y, z + 1.0), .018, .018, m)
        for i in range(6):
            x = .24 + i * .2
            p.viga((x, borde, z), (x, borde, z + 1.0), .018, .018, m)
    p.luz(.5, -1.2, 2.3, (.3, 1, .6), .3)


@modulo("tokio_remate_1", 1.3, "enlucido.crema", [], [(.1, -1.8, 1.8, 1.18, 1.3, "galvanizado")])
def tokio_remate_1(p):
    p.pared(1.05, [], "enlucido.crema", cortes=(.16, .85))
    forjado(p, "hormigon")
    p.tira(-1.8, 1.8, 0, 1.05, 1.05, "enlucido.crema")
    p.caja(-.2, 0, -1.8, 1.8, 0, 1.05, "enlucido.crema", "fs")
    p.moldura([(0, 1.02), (.06, 1.02), (.06, 1.1), (-.26, 1.14), (-.26, 1.02)], -1.8, 1.8, "galvanizado")
    for i in range(5):
        y = -1.7 + i * .85
        p.viga((-.1, y, 1.1), (-.1, y, 2.0), .035, .035, "galvanizado")
    for z in (1.4, 1.7, 2.0):
        p.tubo([(-.1, -1.8, z), (-.1, 1.8, z)], .02, "galvanizado", 5)
    for i in range(4):  # rebosaderos y manchas de tubería
        p.caja(0, .12, -1.35 + i * .9, -1.27 + i * .9, .3, .38, "galvanizado", "a")
    p.tubo([(-.6, 1.2, 0), (-.6, 1.2, 3.0)], .02, "galvanizado", 5, "b")  # antena
    p.tubo([(-.6, .7, 2.85), (-.6, 1.7, 2.85)], .012, "galvanizado", 4)
    for i in range(6):
        y = .75 + i * .18
        p.tubo([(-.85 + .015 * i, y, 2.85), (-.35 - .015 * i, y, 2.85)], .008, "galvanizado", 3)
    p.tubo([(-.6, 1.2, 1.9), (-.45, 1.2, 1.9)], .02, "galvanizado", 4)
    with p.en(-.42, 1.2, 1.95, ry=1.1):
        p.torno([(0, 0), (.2, .02), (.33, .1), (.32, .11), (0, .035)], "plastico.blanco", 10)
    aire(p, -.75, -1.1, .05, False)
    aire(p, -.75, -.2, .05, False)


@modulo("tokio_remate_2", 3.0, "metal_pintado.gris", [], [(.18, -1.7, 1.7, .55, 2.85, "rotulo")])
def tokio_remate_2(p):
    p.pared(.5, [], "hormigon", cortes=(.16,))
    p.caja(-.2, 0, -1.8, 1.8, 0, .5, "hormigon", "fs")
    p.moldura([(0, .45), (.06, .45), (.06, .5), (0, .52)], -1.8, 1.8, "galvanizado")
    p.rotulo(.2, -1.72, 1.72, .62, 2.86, "metal_pintado.negro", .14)
    p.cara([(.06, 1.72, .62), (.06, -1.72, .62), (.06, -1.72, 2.86), (.06, 1.72, 2.86)], "metal_pintado.gris")
    for y0, y1, z0, z1 in ((-1.8, -1.72, .55, 2.93), (1.72, 1.8, .55, 2.93), (-1.72, 1.72, .55, .62), (-1.72, 1.72, 2.86, 2.93)):
        p.caja(.04, .24, y0, y1, z0, z1, "metal_pintado.negro")
    for y in (-1.5, -.5, .5, 1.5):  # estructura trasera
        p.viga((0, y, .3), (0, y, 2.9), .06, .06, "galvanizado", "b")
        p.viga((-1.2, y, .05), (0, y, 2.5), .05, .05, "galvanizado")
        p.viga((-.62, y, 1.25), (0, y, 1.25), .04, .04, "galvanizado")
    for z in (.9, 1.7, 2.5):
        p.viga((-.04, -1.75, z), (-.04, 1.75, z), .04, .05, "galvanizado", "ab")
    for y in (-1.2, 0, 1.2):  # focos inferiores
        p.viga((.2, y, .58), (.75, y, .5), .025, .025, "galvanizado")
        p.caja(.68, .82, y - .13, y + .13, .47, .57, "metal_pintado.negro", "t")
        p.caja(.69, .81, y - .12, y + .12, .57, .575, "luz.blanca", "s")
    p.luz(.9, 0, 1.6, BLANCA, .8)


# ---------------------------------------------------------------- Londres

def barrido(p, perfil, planta, mat, cerrado=False, tapas=""):
    """Perfil [(vuelo, z)…] de abajo arriba siguiendo una planta antihoraria, con ingletes en las esquinas."""
    n, ingletes = len(planta), []
    normales = []
    for i in range(n):
        d = Vector(planta[(i + 1) % n]) - Vector(planta[i])
        normales.append(Vector((d.y, -d.x)).normalized() if d.length > 1e-6 else Vector((0, 0)))
    for i in range(n):
        a = normales[i - 1] if cerrado or i > 0 else normales[0]
        b = normales[i] if cerrado or i < n - 1 else normales[n - 2]
        m = (a + b).normalized()
        ingletes.append(m / max(.3, m.dot(a)))
    p.anillos([[(x + m.x * v, y + m.y * v, z) for (x, y), m in zip(planta, ingletes)] for v, z in perfil], mat, False, tapas,
              cerrado=cerrado)


def hiladas(p, y0, y1, z0, z1, mat, alto=.36, vuelo=.035, junta=.03):
    """Sillería almohadillada: bandas biseladas con la llaga hundida."""
    n = round((z1 - z0) / alto)
    paso = (z1 - z0) / n
    for i in range(n):
        z = z0 + i * paso
        p.moldura([(0, z + junta / 2), (vuelo, z + junta), (vuelo, z + paso - junta), (0, z + paso - junta / 2)], y0, y1, mat)


def guillotina(p, a, b, c, d, x, mat="madera.blanca", cols=3, filas=2):
    """Ventana de guillotina: dos hojas a distinto plano con cuarterones."""
    m = (c + d) / 2
    v = [a + (b - a) * i / cols for i in range(1, cols)]
    p.marco(a, b, m - .025, d, x, mat, v, [m + (d - m) * i / filas for i in range(1, filas)], .05, .05)
    p.marco(a, b, c, m + .02, x - .05, mat, v, [c + (m - c) * i / filas for i in range(1, filas)], .05, .05)


def verja(p, a, b, z=0.0, alto=1.15, paso=.13, mat="metal_pintado.negro"):
    """Verja de fundición con puntas de lanza entre dos puntos (x, y)."""
    a, b = Vector((*a, z)), Vector((*b, z))
    n = max(2, round((b - a).length / paso))
    for h, g in ((.12, .035), (alto - .16, .04)):
        p.viga(a + Vector((0, 0, h)), b + Vector((0, 0, h)), g, .02, mat, "ab")
    for i in range(n + 1):
        q = a.lerp(b, i / n)
        if i in (0, n):
            p.torno([(.035, 0), (.03, alto), (.045, alto + .02), (.05, alto + .07), (0, alto + .13)], mat, 6, q.x, q.y, z)
        else:
            p.viga(q, q + Vector((0, 0, alto - .02)), .018, .018, mat)
            p.torno([(.013, 0), (.026, .04), (0, .13)], mat, 4, q.x, q.y, z + alto - .03)


def mata(p, x, y, z, r, n, mat="hojas", largo=.22, semilla=1, aplasta=.7):
    """Mata de hojas: triángulos repartidos por media esfera, mirando hacia fuera."""
    azar = random.Random(semilla)
    for _ in range(n):
        a, h = azar.random() * math.tau, azar.uniform(-.3, 1)
        fuera = Vector((math.cos(a) * math.sqrt(1 - h * h), math.sin(a) * math.sqrt(1 - h * h), h * aplasta))
        q = Vector((x, y, z)) + fuera * r * azar.uniform(.6, 1)
        lado = fuera.cross(Vector((azar.uniform(-1, 1), azar.uniform(-1, 1), azar.uniform(-1, 1)))).normalized()
        punta = q + (fuera * .5 + lado.cross(fuera)).normalized() * largo
        p.cara([q - lado * largo * .32, q + lado * largo * .32, punta], mat, UNO[:3], doble=True)


def farol_pared(p, y, z, vuelo=.35, color="luz.calida"):
    """Farol de cristal colgado de una palomilla de hierro."""
    m = "metal_pintado.negro"
    p.tubo([(0, y, z - .1), (vuelo * .5, y, z + .16), (vuelo, y, z + .12)], .015, m, 4)
    p.torno([(.05, -.42), (.1, -.38), (.14, -.08)], color, 4, vuelo, y, z, math.pi / 4, False)
    p.torno([(.16, -.08), (.05, .05), (0, .12)], m, 4, vuelo, y, z, math.pi / 4, False)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        p.viga((vuelo + .102 * math.cos(a), y + .102 * math.sin(a), z - .39), (vuelo + .145 * math.cos(a), y + .145 * math.sin(a), z - .07), .016, .016, m)
    p.luz(vuelo + .12, y, z - .22, CALIDA, .5)


def puerta(p, a, b, c, d, x, mat, filas=3):
    """Puerta de cuarterones con herrajes de latón."""
    p.tira(a, b, x, c, d, mat)
    ancho, alto = (b - a - .3) / 2, (d - c - .1 * (filas + 1)) / filas
    for i in range(filas):
        z = c + .1 + i * (alto + .1)
        for y in (a + .1, a + .2 + ancho):
            p.moldura([(x, z), (x + .025, z + .03), (x + .025, z + alto - .03), (x, z + alto)], y, y + ancho, mat)
    p.caja(x, x + .07, b - .1, b - .05, c + 1.0, c + 1.05, "laton", "a")
    p.caja(x, x + .035, (a + b) / 2 - .13, (a + b) / 2 + .13, c + .92, c + .98, "laton", "a")
    p.caja(x, x + .05, (a + b) / 2 - .04, (a + b) / 2 + .04, c + 1.45, c + 1.6, "laton", "a")


@modulo("londres_bajo_1", 4.2, "enlucido.blanco", [(.5, 1.15, [(.3, 1.4, "madera.negra")]), (1.15, 3.0, [(-1.35, -.35, "ventana"), (.3, 1.4, "madera.negra")])],
        [(1.0, .25, 1.45, 0, .48, "piedra")])
def londres_bajo_1(p):
    m = "enlucido.blanco"
    p.pared(3.6, [(-1.35, -.35, 1.15, 3.0)], m, .22, y1=.1, cortes=(.45,))
    p.arco(.1, 1.8, 0, 2.75, 3.6, .85, .55, m, fondo=.3, n=10)
    p.pared(4.2, [], m, z0=3.6)
    p.moldura([(0, 0), (.07, 0), (.07, .42), (0, .47)], -1.8, .2, m)
    p.moldura([(0, 0), (.07, 0), (.07, .42), (0, .47)], 1.5, 1.8, m)
    for y0, y1, z0, z1 in ((-1.8, -1.42, .47, 3.5), (-.28, .22, .47, 2.75), (1.48, 1.8, .47, 2.75), (-1.42, -.28, .47, 1.05), (-1.42, -.28, 3.08, 3.5)):
        hiladas(p, y0, y1, z0, z1, m)
    p.moldura([(0, 1.05), (.1, 1.06), (.1, 1.11), (0, 1.15)], -1.45, -.25, "piedra")
    guillotina(p, -1.35, -.35, 1.15, 3.0, -.16)
    n = 9  # dovelas del arco
    for i in range(n):
        a, b = math.pi * (i + .06) / n, math.pi * (i + .94) / n
        r = .82 if i == n // 2 else .74
        x = .07 if i == n // 2 else .045
        q = [(.85 + k * math.cos(t), 2.75 + k * math.sin(t)) for k, t in ((.55, a), (r, a), (r, b), (.55, b))]
        p.cara([(x, *w) for w in q], "piedra")
        for (e, f) in zip(q, q[1:] + q[:1]):
            p.cara([(0, *e), (0, *f), (x, *f), (x, *e)], "piedra")
    puerta(p, .36, 1.34, .5, 2.66, -.26, "madera.negra")
    p.caja(-.3, -.2, .3, 1.4, 2.66, 2.76, "madera.blanca", "aid")
    media = [(-.27, .85 - .55 * math.cos(i * math.pi / 8), 2.76 + .54 * math.sin(i * math.pi / 8)) for i in range(9)]
    p.cara(media[::-1], "ventana")
    for i in range(1, 6):
        a = i * math.pi / 6
        p.viga((-.255, .85 + .12 * math.cos(a), 2.77 + .12 * math.sin(a)), (-.255, .85 + .53 * math.cos(a), 2.77 + .52 * math.sin(a)), .02, .02, "madera.blanca")
    p.tubo([(-.255, .85 + .14 * math.cos(i * math.pi / 5), 2.77 + .14 * math.sin(i * math.pi / 5)) for i in range(6)], .015, "madera.blanca", 4)
    for i, fondo in enumerate((1.0, .7, .4)):
        p.moldura([(-.0 if i else 0, i * .165), (fondo - .03, i * .165), (fondo - .03, i * .165 + .12), (fondo, i * .165 + .13), (fondo, (i + 1) * .165), (0, (i + 1) * .165)], .25, 1.45, "piedra")
    p.cara([(-.28, .3, .5), (.02, .3, .5), (.02, 1.4, .5), (-.28, 1.4, .5)], "piedra")
    verja(p, (.95, -1.76), (.95, .18), paso=.16)
    verja(p, (.12, .18), (.82, .18), paso=.16)
    p.caja(.04, .26, -1.3, -.4, 1.15, 1.32, "metal_pintado.negro", "as")  # jardinera
    for i, mat in enumerate(("hojas", "hojas.flor", "hojas")):
        mata(p, .15, -1.12 + i * .27, 1.32, .15, 7, mat, .15, i)
    p.moldura([(0, 3.85), (.05, 3.86), (.08, 3.95), (.16, 4.02), (.16, 4.12), (.03, 4.2), (0, 4.2)], -1.8, 1.8, m)
    farol_pared(p, .02, 2.75)


@modulo("londres_bajo_2", 4.2, "madera.verde", [(.95, 2.9, [(-1.55, -.45, "ventana"), (.55, 1.55, "ventana")])], [(.24, -1.8, 1.8, 3.2, 3.8, "rotulo")])
def londres_bajo_2(p):
    m = "madera.verde"
    p.pared(4.2, [(-1.55, -.42, .95, 2.95), (-.32, .42, .12, 2.95), (.52, 1.65, .95, 2.95)], m, .15, cortes=(3.2,))
    for a, b in ((-1.55, -.42), (.52, 1.65)):
        p.marco(a, b, .95, 2.95, -.1, m, [a + (b - a) / 3, b - (b - a) / 3], [2.35, 2.62], .07, .08)
        p.moldura([(0, .86), (.09, .88), (.09, .93), (0, .95)], a - .06, b + .06, m)
        for i in range(2):  # paneles bajo la ventana
            y = a + .03 + i * .56
            p.moldura([(0, .26), (.035, .3), (.035, .74), (0, .78)], y, y + .5, m)
        p.caja(-.1, -.09, a + .07, b - .07, 1.42, 1.45, "laton", "aids")
    p.tira(-.32, .42, -.13, .12, 2.42, m)
    p.marco(-.32, .42, 1.1, 2.42, -.125, m, (.05,), (), .1, .06)
    p.moldura([(-.13, .24), (-.1, .28), (-.1, .9), (-.13, .94)], -.22, .32, m)
    p.marco(-.32, .42, 2.45, 2.95, -.12, m, (), (), .06, .07)
    p.viga((-.05, .27, 1.05), (-.05, .27, 1.6), .03, .03, "laton", "ab")
    p.caja(-.06, -.05, -.3, .4, .13, .3, "laton", "a")
    p.caja(-.15, .3, -.4, .5, 0, .12, "piedra.gris", "a")
    for y in (-1.68, -.37, .47, 1.72):  # pilastras con basa y capitel
        g = .055 if abs(y) < 1 else .08
        p.caja(0, .09, y - g, y + g, .3, 2.95, m, "ast")
        p.caja(0, .12, y - g - .015, y + g + .015, 0, .3, m, "as")
        p.moldura([(0, 2.9), (.1, 2.92), (.15, 3.02), (.15, 3.08), (0, 3.1)], y - g - .02, y + g + .02, m)
    for y in (-1.7, 1.7):  # ménsulas del rótulo
        p.moldura([(0, 3.02), (.12, 3.1), (.16, 3.3), (.27, 3.55), (.3, 3.86), (0, 3.9)], y - .1, y + .1, "madera.roja")
    p.moldura([(0, 3.1), (.17, 3.12), (.17, 3.17), (0, 3.2)], -1.6, 1.6, m)
    p.cara([(.12, -1.6, 3.2), (.12, 1.6, 3.2), (.24, 1.6, 3.78), (.24, -1.6, 3.78)], "rotulo", UNO)
    p.moldura([(0, 3.78), (.26, 3.8), (.3, 3.88), (.42, 3.94), (.42, 4.0), (.04, 4.08), (0, 4.2)], -1.8, 1.8, m)
    for y in (-1.05, 0, 1.05):  # apliques de cuello de cisne
        p.tubo([(.3, y, 3.98), (.42, y, 4.12), (.62, y, 4.14), (.7, y, 4.02)], .013, "laton", 4)
        p.torno([(.1, -.09), (.07, -.02), (.02, .03), (0, .04)], "laton", 8, .7, y, 3.98)
        p.cara([(.7 + .09 * math.cos(-i * math.tau / 6), y + .09 * math.sin(-i * math.tau / 6), 3.9) for i in range(6)], "luz.calida")
        p.luz(.7, y, 3.75, CALIDA, .35)
    for y in (-1.02, 1.08):  # cestas colgantes
        p.tubo([(.1, y, 3.12), (.42, y, 3.02)], .012, "metal_pintado.negro", 4)
        p.torno([(0, -.2), (.13, -.12), (.17, 0)], "tierra", 7, .42, y, 2.6)
        for a in (0, 2.1, 4.2):
            p.viga((.42 + .16 * math.cos(a), y + .16 * math.sin(a), 2.6), (.42, y, 3.02), .006, .006, "metal_pintado.negro")
        mata(p, .42, y, 2.58, .24, 14, "hojas", .17, int(y * 9))
        mata(p, .42, y, 2.62, .26, 9, "hojas.flor", .11, int(y * 9) + 1)
    farol_pared(p, -.37, 2.9, .3)


@modulo("londres_bajo_3", 4.2, "madera.azul", [(.6, 2.75, [(-1.6, 1.6, "escaparate")])],
        [(1.2, -1.7, .6, 2.5, 2.75, "tela.verde"), (.18, -1.6, 1.6, 3.3, 3.8, "rotulo")])
def londres_bajo_3(p):
    m = "madera.azul"
    p.pared(4.2, [(-1.6, .42, .6, 2.85), (.62, 1.62, 0, 2.85)], m, .5, cortes=(3.2,))
    p.marco(-1.6, .42, .6, 2.85, -.08, m, (-.93, -.25), (2.4,), .06, .08, "escaparate")
    p.moldura([(0, .5), (.12, .52), (.12, .57), (0, .6)], -1.68, .5, m)
    for i in range(3):
        y = -1.58 + i * .68
        p.moldura([(0, .12), (.035, .16), (.035, .4), (0, .44)], y, y + .62, m)
    p.tira(.62, 1.62, -.5, 0, 2.85, m)  # puerta retranqueada
    p.marco(.7, 1.54, .75, 2.2, -.49, m, (), (), .09, .05)
    p.marco(.62, 1.62, 2.3, 2.85, -.49, m, (), (), .06, .05)
    p.moldura([(-.5, .14), (-.46, .18), (-.46, .62), (-.5, .66)], .76, 1.48, m)
    p.caja(-.45, -.41, 1.42, 1.46, .95, 1.25, "laton", "a")
    for i in range(5):  # suelo ajedrezado del zaguán
        for j in range(4):
            x, y = -.5 + j * .15, .62 + i * .2
            p.cara([(x, y, .04), (x + .15, y, .04), (x + .15, y + .2, .04), (x, y + .2, .04)], "azulejo.blanco" if (i + j) % 2 else "plastico.negro")
    for y in (-1.72, .52, 1.72):
        p.caja(0, .1, y - .08, y + .08, .14, 3.05, m, "ast")
        p.caja(0, .13, y - .08, y + .08, 0, .14, m, "as")
    for y in (-1.7, 1.7):
        p.moldura([(0, 3.0), (.13, 3.1), (.17, 3.35), (.24, 3.6), (.26, 3.82), (0, 3.86)], y - .1, y + .1, m)
    p.rotulo(.1, -1.6, 1.6, 3.26, 3.76, m, .1)
    p.moldura([(0, 3.76), (.24, 3.78), (.3, 3.88), (.38, 3.92), (.38, 3.98), (.03, 4.06), (0, 4.2)], -1.8, 1.8, m)
    # toldo a rayas con faldón festoneado
    n, a, b = 10, -1.72, .62
    for i in range(n):
        c, d = a + (b - a) * i / n, a + (b - a) * (i + 1) / n
        mat = "tela.verde" if i % 2 else "tela.blanca"
        p.cara([(1.2, c, 2.45), (1.2, d, 2.45), (.12, d, 3.22), (.12, c, 3.22)], mat, doble=True)
        p.cara([(1.2, c + (d - c) * .2, 2.22), (1.2, d - (d - c) * .2, 2.22), (1.2, d, 2.3), (1.2, d, 2.45), (1.2, c, 2.45), (1.2, c, 2.3)], mat, doble=True)
    p.tubo([(1.18, a, 2.46), (1.18, b, 2.46)], .022, "metal_pintado.negro", 5, "ab")
    p.caja(.02, .16, a, b, 3.16, 3.26, m, "a")
    for y in (a + .08, b - .08):
        p.tubo([(.06, y, 2.1), (.6, y, 2.32), (1.17, y, 2.44)], .014, "metal_pintado.negro", 4)
    p.caja(-.35, -.15, 1.0, 1.25, 2.8, 2.845, "luz.calida", "t")
    with p.en(.75, 1.2, 0, rz=.35):  # caballete de acera
        for s in (-1, 1):
            p.viga((s * .22, 0, 0), (0, 0, .95), .55, .03, "madera.negra", "ab")
    p.luz(.7, -.6, 2.3, CALIDA, .6)
    p.luz(-.2, 1.1, 2.6, CALIDA, .3)


@modulo("londres_bajo_4", 4.2, "piedra", [(.1, 3.2, [(-1.05, 1.05, "ventana")])], [(.2, -1.8, 1.8, 3.85, 4.2, "piedra")])
def londres_bajo_4(p):
    m, r, z = "piedra", 1.1, 2.15
    p.arco(-1.8, 1.8, 0, z, 4.2, 0, r, m, fondo=.55, n=12)
    alto = z / 5
    for fila in range(5):  # sillares almohadillados de las jambas
        for lado in (-1, 1):
            corte = .42 if fila % 2 else .28
            for a, b in ((r + .01, r + corte), (r + corte + .025, 1.8)):
                y0, y1 = sorted((lado * a, lado * b))
                c, d = fila * alto + .015, (fila + 1) * alto - .015
                p.anillos([[(0, y0, c), (0, y1, c), (0, y1, d), (0, y0, d)],
                           [(.09, y0 + .035, c + .035), (.09, y1 - .035, c + .035), (.09, y1 - .035, d - .035), (.09, y0 + .035, d - .035)]], m, False, "b")
    n = 11
    for i in range(n):  # dovelas hasta el borde
        a, b = math.pi * (i + .05) / n, math.pi * (i + .95) / n
        clave = i == n // 2
        x, k = (.17, 1.68) if clave else (.09, 1.58)
        q = [(-j * math.cos(t), z + j * math.sin(t)) for j, t in ((r, b), (r, a), (k, a), (k, b))]
        centro = Vector((sum(e for e, _ in q) / 4, sum(f for _, f in q) / 4))
        dentro = [Vector(w).lerp(centro, .08) for w in q]
        p.anillos([[(0, *w) for w in q[::-1]], [(x, *w) for w in dentro[::-1]]], m, False, "b")
    puntos = [(-.42, -r * math.cos(i * math.pi / 12), z + r * math.sin(i * math.pi / 12)) for i in range(13)]
    p.cara([(-.42, -r, 0), (-.42, r, 0), *puntos[::-1]], "ventana")
    for y in (-.55, 0, .55):
        p.caja(-.42, -.34, y - .03, y + .03, .1, z + math.sqrt(r * r - y * y), "metal_pintado.negro", "ast")
    p.caja(-.42, -.3, -r, r, z - .06, z + .06, "metal_pintado.negro", "aid")
    p.caja(-.42, -.36, -r, r, .95, 1.0, "metal_pintado.negro", "aid")
    p.caja(-.42, -.36, -r, r, 0, .4, "metal_pintado.negro", "aids")
    p.tubo([(-.38, -.55 * math.cos(i * math.pi / 8), z + .06 + .55 * math.sin(i * math.pi / 8)) for i in range(9)], .025, "metal_pintado.negro", 4)
    p.moldura([(0, 3.85), (.06, 3.86), (.1, 3.96), (.2, 4.03), (.2, 4.13), (.02, 4.2), (0, 4.2)], -1.8, 1.8, m)
    p.caja(0, .13, -1.8, -r - .02, 0, .03, m, "as")
    p.caja(-.55, .25, -r, r, 0, .05, "piedra.gris", "as")
    farol_pared(p, -1.45, 2.75, .32)
    farol_pared(p, 1.45, 2.75, .32)


@modulo("londres_bajo_5", 4.2, "piedra", [(.45, 2.95, [(-.7, .7, "madera.oscura")])],
        [(.7, -1.45, -1.05, .4, 3.2, "piedra"), (.7, 1.05, 1.45, .4, 3.2, "piedra"), (.8, -1.6, 1.6, 3.3, 3.95, "piedra")])
def londres_bajo_5(p):
    m = "piedra"
    p.pared(4.2, [(-.75, .75, .32, 3.0)], m, .3, cortes=(3.3,))
    for a, b in ((-1.8, -.86), (.86, 1.8)):
        hiladas(p, a, b, .5, 3.2, m, .45, .025)
        p.moldura([(0, 0), (.09, 0), (.09, .42), (0, .5)], a, b, m)
    for y in (-.8, .8):
        p.caja(0, .06, y - .06, y + .06, .32, 3.06, m, "as")
    p.caja(0, .07, -.74, .74, 3.0, 3.1, m, "aid")
    for a, b in ((-.75, -.01), (.01, .75)):
        p.tira(a, b, -.24, .32, 2.4, "madera.oscura")
        p.marco(a + .1, b - .1, 1.1, 2.28, -.235, "madera.oscura", (), (), .05, .045)
        p.moldura([(-.24, .48), (-.2, .52), (-.2, .92), (-.24, .96)], a + .1, b - .1, "madera.oscura")
        q = b - .07 if a < 0 else a + .07
        p.viga((-.17, q, 1.2), (-.17, q, 1.7), .035, .035, "laton", "ab")
    p.marco(-.75, .75, 2.42, 3.0, -.22, "madera.oscura", (0,), (), .06, .06)
    p.caja(-.2, -.19, -.7, .7, .34, .46, "laton", "a")
    for i in range(2):
        p.caja(-.3 if i else 0, 1.15 - i * .3, -1.62, 1.62, i * .16, (i + 1) * .16, m, "as")
    for y in (-1.25, 1.25):  # columnas toscanas
        p.caja(.33, .77, y - .22, y + .22, .32, .42, m, "s")
        p.torno([(.21, 0), (.21, .06), (.172, .11), (.172, .9), (.142, 2.52), (.165, 2.55), (.145, 2.6), (.19, 2.68)], m, 10, .55, y, .42)
        p.caja(.34, .76, y - .21, y + .21, 3.1, 3.18, m)
        p.caja(0, .1, y - .17, y + .17, .32, 3.18, m, "ast")
    p.moldura([(0, 3.18), (.74, 3.18), (.74, 3.32), (.77, 3.33), (.77, 3.5), (.8, 3.52), (.8, 3.78), (.86, 3.82), (.98, 3.88), (.98, 3.98), (.0, 4.1)], -1.55, 1.55, m)
    for i in range(14):  # dentículos
        y = -1.48 + i * .2277
        p.caja(.8, .87, y - .055, y + .055, 3.7, 3.79, m, "at")
    p.rotulo(.782, -1.0, 1.0, 3.54, 3.68, m, .02)
    p.caja(.3, .6, -.3, .3, 3.15, 3.18, "luz.calida", "t")
    farol_pared(p, -1.68, 2.7, .2)
    farol_pared(p, 1.68, 2.7, .2)
    p.luz(.45, 0, 2.95, CALIDA, .6)


@modulo("londres_piso_1", 3.3, "ladrillo.londres", [(.6, 2.6, [(-.6, .6, "ventana")])])
def londres_piso_1(p):
    p.pared(3.3, [(-.6, .6, .6, 2.6)], "ladrillo.londres", .2, "enlucido.blanco", cortes=(.12, 3.0))
    guillotina(p, -.6, .6, .6, 2.6, -.14)
    q = [(-.62, 2.6), (.62, 2.6), (.74, 2.92), (-.74, 2.92)]
    p.anillos([[(0, *w) for w in q], [(.035, *w) for w in q]], "piedra", False, "b")
    q = [(-.09, 2.57), (.09, 2.57), (.14, 2.98), (-.14, 2.98)]
    p.anillos([[(0, *w) for w in q], [(.075, *w) for w in q]], "piedra", False, "b")
    p.moldura([(0, .5), (.1, .51), (.12, .55), (.12, .58), (-.14, .61)], -.72, .72, "piedra")
    for y in (-.6, .6):
        p.moldura([(0, .32), (.05, .36), (.09, .5), (0, .5)], y - .05, y + .05, "piedra")
    p.moldura([(0, 0), (.05, .01), (.05, .1), (0, .13)], -1.8, 1.8, "piedra")
    bajante(p, 1.62, 3.3, "metal_pintado.negro", .05, .1)
    p.tubo([(.1, 1.62, 2.4), (.1, 1.3, 2.62), (0, 1.25, 2.66)], .04, "metal_pintado.negro", 6)
    for i in range(3):  # jardinera
        mata(p, .1, -.35 + i * .35, .66, .13, 7, "hojas" if i != 1 else "hojas.flor", .14, i + 3)
    p.caja(.02, .18, -.52, .52, .58, .7, "metal_pintado.negro", "a")
    p.tubo([(.02, -1.8, .2), (.02, 1.5, .2)], .01, "plastico.negro", 3)


def fronton(p, y0, y1, z, alto, mat, vuelo=.22):
    """Frontón triangular sobre una ventana."""
    m = (y0 + y1) / 2
    p.moldura([(0, z), (vuelo * .6, z + .01), (vuelo, z + .07), (vuelo, z + .11), (0, z + .13)], y0, y1, mat)
    p.cara([(vuelo * .45, y0 + .1, z + .12), (vuelo * .45, y1 - .1, z + .12), (vuelo * .45, m, z + alto - .05)], mat)
    for a, b in (((y0, z + .1), (m, z + alto)), ((m, z + alto), (y1, z + .1))):
        g = .09
        for f0, f1, z0, z1 in ((0, vuelo, 0, 0), (vuelo, vuelo + .02, 0, g), (vuelo + .02, 0, g, g)):
            p.cara([(f0, a[0], a[1] + z0), (f0, b[0], b[1] + z0), (f1, b[0], b[1] + z1), (f1, a[0], a[1] + z1)], mat)


@modulo("londres_piso_2", 3.3, "enlucido.blanco", [(.3, 2.45, [(-.55, .55, "ventana")])], [(.55, -.95, .95, .02, .14, "piedra"), (.24, -.8, .8, 2.6, 3.0, "enlucido.blanco")])
def londres_piso_2(p):
    m = "enlucido.blanco"
    p.pared(3.3, [(-.55, .55, .16, 2.45)], m, .2, cortes=(2.6,))
    guillotina(p, -.55, .55, .16, 2.45, -.14, cols=2, filas=3)
    for y in (-.64, .64):  # jambas y ménsulas del frontón
        p.caja(0, .06, y - .09, y + .09, .14, 2.5, m, "ast")
        p.moldura([(0, 2.28), (.07, 2.32), (.1, 2.45), (.19, 2.56), (.19, 2.62), (0, 2.62)], y - .07, y + .07, m)
    p.caja(0, .05, -.55, .55, 2.45, 2.6, m, "aidt")
    fronton(p, -.82, .82, 2.62, .46, m)
    p.moldura([(0, -0.0), (.4, 0), (.55, .05), (.55, .12), (0, .15)], -1.0, 1.0, "piedra")
    n = "metal_pintado.negro"  # balconcillo de hierro panzudo
    for i in range(15):
        y = -.94 + i * .1343
        p.anillos([[(x, y + d, z) for d in (-.009, .009)] for x, z in ((.5, .13), (.56, .3), (.55, .5), (.49, .75), (.49, .92))], n, False, cerrado=False)
    for y in (-.95, .95):
        for i in range(4):
            x = .1 + i * .13
            p.viga((x, y, .14), (x, y, .92), .016, .016, n)
        p.viga((0, y, .93), (.51, y, .93), .04, .025, n)
        p.viga((0, y, .2), (.51, y, .2), .02, .02, n)
    p.caja(.465, .515, -.97, .97, .915, .945, n)
    p.caja(.54, .56, -.95, .95, .34, .36, n)
    p.moldura([(0, 3.14), (.05, 3.16), (.07, 3.24), (0, 3.3)], -1.8, 1.8, m)
    for a, b in ((-1.8, -1.08), (1.08, 1.8)):  # cajones de moldura
        for y0, y1, z0, z1 in ((a + .12, b - .12, .4, .44), (a + .12, b - .12, 2.72, 2.76), (a + .12, a + .16, .44, 2.72), (b - .16, b - .12, .44, 2.72)):
            p.caja(0, .022, y0, y1, z0, z1, m, "a")
    p.luz(.4, 0, 2.0, CALIDA, .15)


@modulo("londres_piso_3", 3.3, "ladrillo.rojo", [], [(.75, -.8, .8, .75, 2.7, "ventana"), (.75, -.8, .8, .0, .75, "enlucido.blanco"), (.75, -.8, .8, 2.7, 3.3, "enlucido.blanco")])
def londres_piso_3(p):
    m = "enlucido.blanco"
    p.pared(3.3, [], "ladrillo.rojo", y1=-1.3, cortes=(.7, 2.7))
    p.pared(3.3, [], "ladrillo.rojo", y0=1.3, cortes=(.7, 2.7))
    planta = [(0, -1.3), (.12, -1.3), (.75, -.75), (.75, .75), (.12, 1.3), (0, 1.3)]
    for (x0, y0), (x1, y1) in zip(planta, planta[1:]):
        largo = math.hypot(x1 - x0, y1 - y0)
        with p.en((x0 + x1) / 2, (y0 + y1) / 2, rz=math.atan2(-(x1 - x0), y1 - y0)):
            h = largo / 2
            if largo < .3:
                p.tira(-h, h, 0, 0, 3.3, m)
                continue
            huecos = [(-h + .1, h - .1, .78, 2.62)] if largo < 1 else [(-h + .1, -.05, .78, 2.62), (.05, h - .1, .78, 2.62)]
            p.pared(3.3, huecos, m, .1, y0=-h, y1=h)
            for a, b, c, d in huecos:
                guillotina(p, a, b, c, d, -.06, cols=1 if largo < 1 else 2, filas=1)
                p.moldura([(0, .22), (.03, .26), (.03, .54), (0, .58)], a, b, m)
                p.moldura([(0, 2.72), (.02, 2.75), (.02, 2.92), (0, 2.95)], a, b, m)
    barrido(p, [(0, .64), (.05, .66), (.07, .72), (.07, .75), (0, .78)], planta, "piedra")
    barrido(p, [(0, 3.02), (.04, 3.04), (.09, 3.12), (.09, 3.18), (0, 3.24)], planta, m)
    barrido(p, [(0, 0), (.04, .02), (.04, .1), (0, .13)], planta, m)
    for i in range(8):  # cadena de esquina en piedra
        z = .02 + i * .41
        for y0, y1 in ((-1.8, -1.6 if i % 2 else -1.48), (1.6 if i % 2 else 1.48, 1.8)):
            p.caja(0, .03, y0, y1, z, z + .36, "piedra", "a")


@modulo("londres_piso_4", 3.3, "ladrillo.rojo", [(.65, 2.6, [(-1.3, -.55, "ventana"), (.55, 1.3, "ventana")])], [(.1, -.22, .22, 0, 3.3, "piedra")])
def londres_piso_4(p):
    p.pared(3.3, [(-1.3, -.55, .65, 2.6), (.55, 1.3, .65, 2.6)], "ladrillo.rojo", .2, "piedra", cortes=(.2, 3.05))
    for a in (-1.3, .55):
        guillotina(p, a, a + .75, .65, 2.6, -.14, cols=1, filas=1)
        p.moldura([(0, .54), (.11, .56), (.11, .62), (-.14, .66)], a - .1, a + .85, "piedra")
        for y in (a - .07, a + .82):
            for i in range(5):  # dientes de piedra de la jamba
                g = .11 if i % 2 else .07
                y0, y1 = (y + .07 - g, y + .07) if y < a else (y - .07, y - .07 + g)
                p.caja(0, .025, y0, y1, .66 + i * .39, .66 + i * .39 + .37, "piedra", "a")
        q = [(a - .1, 2.6), (a + .85, 2.6), (a + .85, 2.86), (a + .375, 3.0), (a - .1, 2.86)]
        p.anillos([[(0, *w) for w in q], [(.05, *w) for w in q]], "piedra", False, "b")
        p.moldura([(0, .16), (.03, .2), (.03, .44), (0, .48)], a, a + .75, "piedra")
    p.caja(0, .1, -.2, .2, .22, 2.92, "piedra", "ast")
    p.moldura([(.1, .5), (.125, .54), (.125, 2.6), (.1, 2.64)], -.11, .11, "piedra")
    p.caja(0, .15, -.25, .25, 0, .22, "piedra", "as")
    p.moldura([(0, 2.9), (.13, 2.92), (.13, 2.98), (.19, 3.08), (.19, 3.14), (0, 3.14)], -.25, .25, "piedra")
    p.moldura([(0, 3.1), (.06, 3.12), (.1, 3.2), (.1, 3.26), (0, 3.3)], -1.8, 1.8, "piedra")
    p.moldura([(0, 0), (.05, .01), (.05, .1), (0, .13)], -1.8, 1.8, "piedra")


@modulo("londres_piso_5", 3.3, "piedra", [(.55, 2.55, [(-.62, .62, "ventana")])], [(.12, -.85, .85, 2.62, 2.85, "piedra")])
def londres_piso_5(p):
    m = "piedra"
    p.pared(3.3, [(-.62, .62, .55, 2.55)], m, .26, cortes=(.12, 3.1))
    guillotina(p, -.62, .62, .55, 2.55, -.2, "metal_pintado.negro", 2, 2)
    for y0, y1, z0, z1 in ((-.78, -.62, .55, 2.55), (.62, .78, .55, 2.55), (-.78, .78, 2.55, 2.68)):
        p.caja(0, .04, y0, y1, z0, z1, m, "a")
    p.moldura([(0, 2.68), (.08, 2.7), (.14, 2.78), (.14, 2.83), (0, 2.87)], -.88, .88, m)
    p.moldura([(0, .42), (.1, .44), (.13, .49), (.13, .53), (-.2, .56)], -.88, .88, m)
    for a, b in ((-1.8, -.79), (.79, 1.8)):  # sillares lisos con llaga fina
        for i in range(6):
            z = .14 + i * .5
            corte = (a + b) / 2 + (.2 if i % 2 else -.2)
            for y0, y1 in ((a, corte - .008), (corte + .008, b)):
                p.moldura([(0, z + .006), (.018, z + .014), (.018, z + .486), (0, z + .494)], y0, y1, m)
    p.moldura([(0, 3.14), (.04, 3.15), (.06, 3.22), (.06, 3.27), (0, 3.3)], -1.8, 1.8, m)


@modulo("londres_remate_1", 1.7, "piedra", [], [(.5, -1.8, 1.8, .3, .6, "piedra"), (.1, -1.8, 1.8, 1.5, 1.7, "piedra")])
def londres_remate_1(p):
    m = "piedra"
    p.pared(.6, [], m)
    p.moldura([(0, .1), (.05, .12), (.05, .2), (.1, .26)], -1.8, 1.8, m, False)
    for i in range(12):  # canecillos
        y = -1.65 + i * .3
        p.moldura([(.05, .26), (.2, .28), (.34, .33), (.34, .38), (.05, .38)], y - .055, y + .055, m)
    p.moldura([(.05, .38), (.4, .38), (.42, .44), (.52, .5), (.52, .57), (0, .64)], -1.8, 1.8, m)
    p.caja(-.2, .06, -1.8, 1.8, .6, .75, m, "s")
    p.caja(-.2, .06, -1.8, 1.8, 1.48, 1.55, m)
    p.caja(-.23, .09, -1.8, 1.8, 1.55, 1.64, m)
    for y in (-1.62, 1.62):
        p.caja(-.19, .05, y - .18, y + .18, .75, 1.48, m, "st")
    for i in range(9):  # balaustres
        p.torno([(.075, 0), (.05, .06), (.085, .2), (.04, .5), (.075, .73)], m, 6, -.07, -1.2 + i * .3, .75)


def mansarda_lejos(p):
    p.tira(-1.8, 1.8, 0, 0, .3, "enlucido.blanco")
    p.caja(0, .24, -1.8, 1.8, .3, .6, "enlucido.blanco", "aid")
    p.cara([(-.2, -1.8, .55), (-.2, 1.8, .55), (-1.0, 1.8, 2.87), (-1.0, -1.8, 2.87)], "pizarra")
    p.caja(-1.1, -.12, -.72, .72, .75, 2.4, "madera.blanca", "asf")
    p.tira(-.72, .72, -.12, .7, 2.4, "ventana")
    for y, orden in ((-1.8, 1), (1.8, -1)):
        p.cara([(-1.5, y, 0), (0, y, 0), (-.2, y, .55), (-1.0, y, 2.87), (-1.5, y, 2.87)][::orden], "ladrillo.londres")


@modulo("londres_remate_2", 3.0, "enlucido.blanco", lejana=mansarda_lejos)
def londres_remate_2(p):
    m = "enlucido.blanco"
    p.pared(.62, [], m)
    p.moldura([(0, .12), (.06, .14), (.09, .24), (.24, .32), (.24, .42), (.02, .5), (0, .5)], -1.8, 1.8, m)
    p.caja(-.2, .03, -1.8, 1.8, .62, .7, "piedra", "s")
    a, b = (-.22, .55), (-1.0, 2.75)
    p.cara([(a[0], -1.8, a[1]), (a[0], 1.8, a[1]), (b[0], 1.8, b[1]), (b[0], -1.8, b[1])], "pizarra")
    p.caja(b[0] - .5, b[0] + .06, -1.8, 1.8, b[1], b[1] + .12, "galvanizado.oscuro", "a")
    p.cara([(-1.5, 1.8, 0), (-1.5, -1.8, 0), (-1.5, -1.8, 2.87), (-1.5, 1.8, 2.87)], "enlucido.gris")
    for y, orden in ((-1.8, 1), (1.8, -1)):
        p.cara([(-1.5, y, 0), (0, y, 0), (0, y, .6), (a[0], y, .6), (b[0], y, b[1]), (-1.5, y, b[1])][::orden], "ladrillo.londres")
    p.caja(-1.1, -.12, -.72, .72, .75, 2.32, "galvanizado.oscuro", "asf")  # buhardilla
    p.pared(2.32, [(-.5, .5, .95, 2.15)], "madera.blanca", .12, x=-.12, y0=-.72, y1=.72, z0=.7)
    guillotina(p, -.5, .5, .95, 2.15, -.2, cols=2, filas=1)
    p.moldura([(-.12, .84), (-.02, .86), (-.02, .91), (-.12, .95)], -.62, .62, "madera.blanca")
    arco = [(.8 * math.cos(t), 2.3 + .3 * math.sin(t)) for t in (i * math.pi / 8 for i in range(9))]
    p.cara([(-.1, y, z) for y, z in arco], "madera.blanca")
    p.anillos([[(x, y, z + g) for y, z in arco] for x, g in ((0, -.03), (0, .05), (-1.15, .05))], "galvanizado.oscuro", True, cerrado=False)
    p.cara([(-1.1, .8, 2.27), (0, .8, 2.27), (0, -.8, 2.27), (-1.1, -.8, 2.27)], "madera.blanca")


def chimenea_lejos(p):
    p.tira(-1.8, 1.8, 0, 0, 1.0, "ladrillo.londres")
    p.tira(-1.8, 1.8, 0, 1.0, 1.12, "piedra")
    p.cara([(-.25, 1.8, 0), (-.25, -1.8, 0), (-.25, -1.8, 1.12), (-.25, 1.8, 1.12)], "ladrillo.londres")
    p.caja(-1.35, -.75, -.95, .95, 0, 2.2, "ladrillo.londres", "s")
    p.caja(-1.13, -.97, -.7, .7, 2.2, 2.75, "ladrillo.rojo", "sid")


@modulo("londres_remate_3", 2.9, "ladrillo.londres", lejana=chimenea_lejos)
def londres_remate_3(p):
    l = "ladrillo.londres"
    p.pared(1.05, [], l, cortes=(.3,))
    p.caja(-.25, 0, -1.8, 1.8, 0, 1.05, l, "fst")
    p.moldura([(0, .2), (.05, .22), (.12, .3), (.12, .36), (0, .42)], -1.8, 1.8, "piedra")
    p.moldura([(0, 1.02), (.06, 1.03), (.06, 1.1), (-.12, 1.15), (-.31, 1.1), (-.31, 1.03), (-.25, 1.02)], -1.8, 1.8, "piedra")
    p.caja(-1.35, -.75, -.95, .95, 0, 2.05, l, "st")
    planta = [(-1.35, -.95), (-.75, -.95), (-.75, .95), (-1.35, .95)]
    barrido(p, [(0, 1.98), (.05, 2.0), (.05, 2.08), (.1, 2.1), (.1, 2.2), (0, 2.24)], planta, l, True, "b")
    for i in range(4):
        y, h = -.68 + i * .45, .62 if i % 2 else .5
        p.torno([(.14, 0), (.12, .1), (.1, h - .1), (.13, h - .08), (.13, h), (.09, h), (.09, h - .2), (0, h - .2)], "ladrillo.rojo", 8, -1.05, y, 2.22)
    p.tubo([(-.9, 1.05, 1.0), (-.9, 1.05, 3.6)], .018, "galvanizado", 4, "b")
    for i in range(5):
        p.tubo([(-1.1 + i * .02, 1.05 - .02, 3.1 + i * .1), (-.7 - i * .02, 1.05 - .02, 3.1 + i * .1)], .008, "galvanizado", 3)


# ---------------------------------------------------------------- moderno

@modulo("moderno_bajo_1", 4.2, "piedra.oscura", [(.1, 3.85, [(-1.8, 1.8, "escaparate")])], [(1.3, -1.8, 1.8, 3.0, 3.14, "metal_pintado.gris")])
def moderno_bajo_1(p):
    g = "metal_pintado.negro"
    p.pared(4.2, [(-1.8, 1.8, .08, 3.9)], "piedra.oscura", .3, cortes=(4.05,))
    p.marco(-1.8, 1.8, .08, 3.9, -.25, g, (-.95, 0, .95), (2.6, 3.05), .05, .1, "escaparate")
    for y in (-.09, .09):
        p.tubo([(-.08, y, .7), (-.08, y, 1.9)], .018, "galvanizado", 6, "ab")
    for y in (-1.8, -.95, .95, 1.8):  # costillas de vidrio y acero
        p.caja(-.15, .12, max(-1.8, y - .025), min(1.8, y + .025), .08, 3.9, g, "ast")
    p.moldura([(0, 2.98), (1.3, 3.04), (1.34, 3.08), (1.34, 3.14), (0, 3.2)], -1.8, 1.8, "metal_pintado.gris")
    for y in (-1.2, 0, 1.2):
        p.caja(.35, .5, y - .5, y + .5, 2.985, 3.0, "luz.blanca", "t")
        p.torno([(.05, -.02), (.06, .02)], "luz.calida", 6, .95, y, 3.01)
        p.cara([(.95 + .05 * math.cos(-i * math.tau / 6), y + .05 * math.sin(-i * math.tau / 6), 2.99) for i in range(6)], "luz.calida")
    for y in (-1.5, 1.5):
        p.viga((0, y, 3.75), (1.15, y, 3.16), .025, .025, "galvanizado")
    p.caja(.02, .06, -1.0, 1.0, 3.98, 4.14, g, "a")
    p.tira(-.95, .95, .065, 4.0, 4.12, "rotulo", UNO)
    p.caja(-.3, .05, -1.8, 1.8, 0, .08, "piedra.gris", "a")
    p.caja(.25, .7, -1.75, -1.05, 0, .55, "hormigon.claro", "s")
    mata(p, .47, -1.58, .62, .26, 16, "hojas", .28, 1, 1)
    mata(p, .47, -1.25, .62, .26, 16, "hojas.clara", .28, 2, 1)
    for i in range(3):  # bolardos bajos de luz
        p.torno([(.06, 0), (.06, .5)], "galvanizado", 8, 1.7, -1.2 + i * 1.2, 0)
        p.torno([(.055, .5), (.055, .58)], "luz.calida", 8, 1.7, -1.2 + i * 1.2, 0)
        p.torno([(.065, .58), (.065, .61), (0, .62)], "galvanizado", 8, 1.7, -1.2 + i * 1.2, 0)
    p.luz(.6, 0, 2.8, BLANCA, 1.0)


@modulo("moderno_bajo_2", 4.2, "hormigon.claro", [(.3, 3.1, [(-1.35, 1.35, "escaparate")])], [(.16, -1.3, 1.3, 3.35, 3.85, "rotulo")])
def moderno_bajo_2(p):
    m, g = "piedra.gris", "metal_pintado.negro"
    p.pared(4.2, [(-1.35, 1.35, .25, 3.15)], "hormigon.oscuro", .35, g, cortes=(4.0,))
    for lado in (-1, 1):  # aplacado de piedra en los machones
        y0, y1 = sorted((lado * 1.37, lado * 1.8))
        for i in range(5):
            p.moldura([(0, i * .84 + .008), (.05, i * .84 + .02), (.05, i * .84 + .82), (0, i * .84 + .832)], y0, y1, m)
    for i in range(3):
        a = -1.36 + i * .907
        p.moldura([(0, 3.17), (.05, 3.18), (.05, 4.17), (0, 4.18)], a + .006, a + .901, m)
    p.marco(-1.35, 1.35, .25, 3.15, -.3, g, (-.45, .45), (2.55,), .05, .1, "escaparate")
    p.caja(-.35, .02, -1.35, 1.35, .19, .25, "galvanizado", "a")
    p.rotulo(.16, -1.3, 1.3, 3.38, 3.86, g, .1)
    p.caja(.06, .17, -1.3, 1.3, 3.36, 3.38, "luz.blanca", "a")
    p.caja(0, .5, -1.36, 1.36, 3.16, 3.22, g, "a")
    p.caja(.1, .3, -1.2, 1.2, 3.145, 3.16, "luz.calida", "t")
    for y in (-1.58, 1.58):  # apliques arriba y abajo
        p.caja(.05, .16, y - .06, y + .06, 2.3, 2.62, g, "ast")
        p.caja(.06, .15, y - .05, y + .05, 2.29, 2.63, "luz.calida", "aidf")
        p.luz(.3, y, 2.75, CALIDA, .3)
        p.luz(.3, y, 2.1, CALIDA, .3)
    for i in range(3):  # aparcabicis
        x, y = .75, -.7 + i * .7
        p.tubo([(x - .32, y, 0), (x - .32, y, .62), (x - .22, y, .75), (x + .22, y, .75), (x + .32, y, .62), (x + .32, y, 0)], .025, "galvanizado", 6)
    p.luz(.5, 0, 2.9, BLANCA, .8)


@modulo("moderno_piso_1", 3.3, "metal_pintado.negro", [(0, .7, [(-1.8, 1.8, "plastico.cristal")]), (.7, 3.2, [(-1.8, 1.8, "ventana")])])
def moderno_piso_1(p):
    g = "metal_pintado.gris"
    p.tira(-1.8, 1.8, -.02, 0, .7, "plastico.cristal")
    p.tira(-1.8, 1.8, -.02, .7, 3.3, "ventana")
    for i in range(5):
        y = -1.8 + i * .9
        a, b = max(-1.8, y - .03), min(1.8, y + .03)
        p.caja(-.02, .12, a, b, 0, 3.3, g, "ast")
        p.caja(.12, .2, max(-1.8, y - .012), min(1.8, y + .012), 0, 3.3, "galvanizado", "ast")
    for i in range(4):
        a, b = -1.77 + i * .9, -.93 + i * .9
        for z, h, x in ((.0, .05, .06), (.67, .06, .08), (2.75, .05, .05), (3.25, .05, .06)):
            p.caja(-.02, x, a, b, z, z + h, g, "aid")
        p.caja(-.015, 0, a + .04, b - .04, .08, .1, g, "aid")
    p.moldura([(.0, .69), (.3, .7), (.3, .74), (0, .75)], -1.8, 1.8, "galvanizado")  # parasol
    for a in (-1.77, .93):  # hoja practicable entreabierta
        with p.en(0, 0, 2.7, ry=-.12):
            p.caja(-.02, .03, a + .06, a + .78, -1.9, -1.86, g)
            p.caja(-.02, .03, a + .06, a + .1, -1.86, -.02, g, "t")
            p.caja(-.02, .03, a + .74, a + .78, -1.86, -.02, g, "t")
            p.tira(a + .1, a + .74, 0, -1.86, -.02, "ventana")


@modulo("moderno_piso_2", 3.3, "metal_pintado.gris", [(.7, 2.9, [(-1.8, 1.8, "ventana")])], [(.35, -1.8, 1.8, 0, .14, "metal_pintado.gris")])
def moderno_piso_2(p):
    p.pared(3.3, [(-1.8, 1.8, .7, 2.9)], "metal_pintado.gris", .12)
    p.marco(-1.8, 1.8, .7, 2.9, -.1, "metal_pintado.negro", (-.6, .6), (1.2,), .05, .07)
    p.moldura([(0, 0), (.4, .02), (.4, .12), (0, .16)], -1.8, 1.8, "metal_pintado.gris")
    for i in range(12):  # lamas verticales giradas
        with p.en(.24, -1.65 + i * .3, 0, rz=.5):
            p.caja(-.11, .11, -.018, .018, .13, 3.3, "madera" if i % 4 == 1 else "galvanizado", "st")
    for z in (.4, 1.75, 3.1):
        p.tubo([(.24, -1.8, z), (.24, 1.8, z)], .015, "galvanizado", 5)
        for y in (-1.2, 0, 1.2):
            p.viga((0, y, z), (.24, y, z), .03, .03, "galvanizado")


@modulo("moderno_piso_3", 3.3, "hormigon.claro", [(.5, 2.75, [(-1.5, -.15, "ventana"), (.15, 1.5, "ventana")])])
def moderno_piso_3(p):
    m = "hormigon.claro"
    huecos = [(-1.55, -.12, .45, 2.8), (.12, 1.55, .45, 2.8)]
    p.pared(3.3, huecos, m, 0)
    for a, b, c, d in huecos:  # derrame abocinado
        fuera = [(a, c), (b, c), (b, d), (a, d)]
        dentro = [(a + .16, c + .12), (b - .04, c + .12), (b - .04, d - .06), (a + .16, d - .06)]
        p.anillos([[(-.42, *w) for w in dentro[::-1]], [(0, *w) for w in fuera[::-1]]], m, False)
        p.marco(a + .16, b - .04, c + .12, d - .06, -.42, "metal_pintado.negro", (a + .62,), (), .045, .07)
        for h in (.95, 1.15):  # barandilla de vidrio
            p.tubo([(-.1, a + .06, h), (-.1, b - .02, h)], .014, "galvanizado", 5)
    p.moldura([(0, 0), (.03, .01), (.03, .05), (0, .06)], -1.8, 1.8, "hormigon.oscuro")
    p.caja(-.005, .012, -.012, .012, .07, 3.3, "hormigon.oscuro", "ast")
    for y in (-1.68, 0.0, 1.68):  # anclajes del encofrado
        for z in (.25, 3.05):
            with p.en(.002, y + .06, z, ry=math.pi / 2):
                p.torno([(.022, 0), (0, .001)], "hormigon.oscuro", 6)
    p.caja(0, .025, -1.8, 1.8, 3.24, 3.28, "hormigon.oscuro", "a")


def atico_lejos(p):
    p.caja(-.25, 0, -1.8, 1.8, 0, .6, "metal_pintado.gris", "sid")
    p.tira(-1.8, 1.8, .15, .45, .53, "luz.azul")
    p.caja(-3.0, -1.5, -1.8, 1.8, 0, 2.5, "galvanizado", "s")


@modulo("moderno_remate_1", 2.6, "metal_pintado.gris", lejana=atico_lejos)
def moderno_remate_1(p):
    p.pared(.6, [], "metal_pintado.gris")
    p.caja(-.25, 0, -1.8, 1.8, 0, .6, "metal_pintado.gris", "fs")
    p.moldura([(0, .4), (.15, .42), (.15, .56), (0, .6)], -1.8, 1.8, "galvanizado")
    p.caja(.15, .165, -1.8, 1.8, .47, .51, "luz.azul", "a")
    for i in range(4):  # barandilla de cables
        p.caja(-.12, -.06, max(-1.8, -1.82 + i * 1.2), min(1.8, -1.78 + i * 1.2), .6, 1.5, "galvanizado", "s")
    for i in range(5):
        p.viga((-.09, -1.8, .74 + i * .15), (-.09, 1.8, .74 + i * .15), .012, .012, "galvanizado")
    p.tubo([(-.09, -1.8, 1.52), (-.09, 1.8, 1.52)], .025, "galvanizado", 6)
    for i in range(12):  # pantalla de lamas de la maquinaria
        z = .3 + i * .19
        p.cara([(-1.42, -1.8, z), (-1.42, 1.8, z), (-1.56, 1.8, z + .17), (-1.56, -1.8, z + .17)], "galvanizado", doble=True)
    for y in (-1.6, 0, 1.6):
        p.caja(-1.62, -1.56, y - .04, y + .04, 0, 2.6, "metal_pintado.gris", "s")
    p.caja(-3.0, -1.8, -1.2, 1.2, 0, 2.0, "metal_pintado.gris", "s")
    p.luz(.4, 0, .5, (.2, .45, 1), .3)


# ---------------------------------------------------------------- puerto

def chapa(p, y0, y1, z0, z1, x, mat, paso=.3, canto=.05):
    """Chapa grecada de verdad: valle en `x`, cresta a `canto`."""
    n = round((y1 - y0) / paso)
    paso = (y1 - y0) / n
    linea = []
    for i in range(n):
        y = y0 + i * paso
        linea += [(x, y), (x, y + paso * .3), (x + canto, y + paso * .42), (x + canto, y + paso * .88)]
    linea.append((x, y1))
    p.anillos([[(a, b, z) for a, b in linea] for z in (z0, z1)], mat, False, cerrado=False)


@modulo("nave_muro", 4.2, "chapa_ondulada.azul", [(0, .85, [(-1.8, 1.8, "hormigon")]), (2.9, 3.6, [(-1.8, 1.8, "ventana")])])
def nave_muro(p):
    m = "chapa_ondulada.azul"
    p.pared(.85, [], "hormigon", cortes=(.3,), x=.06)
    p.cara([(0, -1.8, .85), (.06, -1.8, .85), (.06, 1.8, .85), (0, 1.8, .85)], "hormigon")
    chapa(p, -1.8, 1.8, .85, 2.9, 0, m)
    chapa(p, -1.8, 1.8, 3.6, 4.2, 0, m)
    p.moldura([(0, .84), (.1, .86), (.1, .93), (0, .97)], -1.8, 1.8, "galvanizado")
    p.moldura([(0, 2.84), (.09, 2.86), (.09, 2.92), (-.05, 2.95)], -1.8, 1.8, "galvanizado")
    p.moldura([(-.05, 3.56), (.1, 3.57), (.1, 3.64), (0, 3.7)], -1.8, 1.8, "galvanizado")
    p.marco(-1.8, 1.8, 2.9, 3.6, -.04, "galvanizado", (-1.2, -.6, 0, .6, 1.2), (3.25,), .05, .06)
    bajante(p, -1.55, 4.2, "galvanizado", .06, .13)
    for y in (-1.78, 1.78):
        p.caja(0, .065, y - .02, y + .02, .97, 2.84, "galvanizado", "ast")
    p.tubo([(.09, 1.8, 1.7), (.09, -.4, 1.7), (.09, -.4, 2.5)], .02, "galvanizado", 5)
    p.caja(.05, .2, -.55, -.25, 1.45, 1.85, "metal_pintado.gris", "a")
    p.caja(.2, .205, -.5, -.3, 1.6, 1.8, "metal_pintado.amarillo", "a")
    p.tubo([(.05, -.4, 2.5), (.35, -.4, 2.56)], .02, "galvanizado", 5)
    p.moldura([(.2, 2.5), (.42, 2.42), (.48, 2.5), (.3, 2.62), (.2, 2.6)], -.55, -.25, "metal_pintado.negro")
    p.cara([(.22, -.27, 2.485), (.41, -.27, 2.415), (.41, -.53, 2.415), (.22, -.53, 2.485)], "luz.ambar")
    p.luz(.45, -.4, 2.3, AMBAR, .7)


@modulo("nave_puerta", 4.2, "chapa_ondulada.azul", [(0, 1.1, [(-1.8, 1.8, "hormigon")]), (1.1, 3.6, [(-1.3, 1.3, "metal_pintado.blanco")])],
        [(.5, -1.6, 1.6, 3.55, 3.75, "goma")])
def nave_puerta(p):
    m = "chapa_ondulada.azul"
    p.pared(1.1, [], "hormigon", cortes=(.35,), x=.08)
    p.cara([(-.2, -1.8, 1.1), (.08, -1.8, 1.1), (.08, 1.8, 1.1), (-.2, 1.8, 1.1)], "hormigon")
    chapa(p, -1.8, -1.5, 1.1, 4.2, 0, m)
    chapa(p, 1.5, 1.8, 1.1, 4.2, 0, m)
    chapa(p, -1.5, 1.5, 3.7, 4.2, 0, m)
    for i in range(5):  # puerta seccional
        z = 1.1 + i * .5
        p.moldura([(-.2, z + .008), (-.16, z + .03), (-.16, z + .47), (-.2, z + .492)], -1.3, 1.3, "metal_pintado.blanco", False)
        for z1 in (z + .16, z + .32):
            p.moldura([(-.16, z1), (-.145, z1 + .02), (-.16, z1 + .04)], -1.3, 1.3, "metal_pintado.blanco", False)
    p.tira(-1.3, 1.3, -.2, 1.1, 3.6, "plastico.negro")
    for y in (-.6, .6):
        p.caja(-.16, -.13, y - .28, y + .28, 2.65, 2.93, "plastico.negro", "a")
        p.tira(y - .24, y + .24, -.128, 2.69, 2.89, "ventana")
    p.caja(-.2, .45, -1.55, -1.25, 1.1, 3.7, "goma", "as")  # abrigo de goma
    p.caja(-.2, .45, 1.25, 1.55, 1.1, 3.7, "goma", "as")
    p.caja(-.2, .5, -1.6, 1.6, 3.55, 3.8, "goma", "a")
    for y in (-1.4, 1.4):
        for i in range(4):
            p.caja(.45, .455, y - .15, y + .15, 1.2 + i * .6, 1.45 + i * .6, "metal_pintado.amarillo", "a")
    for y in (-1.0, 1.0):  # topes
        p.caja(.08, .24, y - .13, y + .13, .55, 1.05, "goma", "a")
    for i in range(8):  # franja de aviso del muelle
        y = -.8 + i * .2
        p.cara([(.085, y, .9), (.085, y + .1, .9), (.085, y + .2, 1.08), (.085, y + .1, 1.08)], "metal_pintado.amarillo")
    p.caja(-.2, .35, -.8, .8, 1.1, 1.13, "galvanizado", "a")
    p.rotulo(.12, -.35, .35, 3.86, 4.16, "metal_pintado.negro", .07)
    p.caja(.05, .16, 1.62, 1.76, 2.2, 2.55, "metal_pintado.negro", "a")  # semáforo de muelle
    p.caja(.16, .17, 1.65, 1.73, 2.4, 2.5, "luz.roja", "a")
    p.caja(.16, .165, 1.65, 1.73, 2.25, 2.35, "plastico.verde", "a")
    for y in (-1.68, 1.68):  # bolardos amarillos
        p.torno([(.09, 0), (.09, .95), (.06, 1.02), (0, 1.03)], "metal_pintado.amarillo", 8, .75, y, 0)
        p.torno([(.093, .55), (.093, .72)], "plastico.negro", 8, .75, y, 0)
    p.viga((0, 0, 4.1), (.55, 0, 4.15), .05, .05, "galvanizado")
    p.moldura([(.45, 4.1), (.7, 4.0), (.75, 4.08), (.56, 4.2), (.45, 4.18)], -.22, .22, "metal_pintado.negro")
    p.cara([(.47, .19, 4.085), (.69, .19, 3.995), (.69, -.19, 3.995), (.47, -.19, 4.085)], "luz.blanca")
    p.luz(.9, 0, 3.7, BLANCA, 1.0)


def alero_lejos(p):
    m = "chapa_ondulada.azul"
    p.tira(-1.8, 1.8, 0, 0, 1.1, m)
    p.caja(0, .3, -1.8, 1.8, 1.1, 1.36, "galvanizado", "aid")
    p.cara([(0, -1.8, 1.36), (0, 1.8, 1.36), (-3.0, 1.8, 1.72), (-3.0, -1.8, 1.72)], "chapa_ondulada.gris")
    for y, orden in ((-1.8, 1), (1.8, -1)):
        p.cara([(-3.0, y, 0), (0, y, 0), (0, y, 1.36), (-3.0, y, 1.72)][::orden], m)
    p.caja(.75, .95, -.26, .26, .55, .85, "luz.blanca", "aid")


@modulo("nave_remate", 1.5, "chapa_ondulada.azul", lejana=alero_lejos)
def nave_remate(p):
    m = "chapa_ondulada.azul"
    chapa(p, -1.8, 1.8, 0, 1.2, 0, m)
    p.moldura([(0, -0.0), (.08, .01), (.08, .08), (0, .12)], -1.8, 1.8, "galvanizado")
    p.moldura([(0, 1.12), (.12, 1.1), (.27, 1.14), (.3, 1.3), (.27, 1.3), (.24, 1.18), (.02, 1.18), (.02, 1.36), (-.3, 1.42), (-.3, 1.2)], -1.8, 1.8, "galvanizado")
    p.cara([(-3.0, 1.8, 0), (-3.0, -1.8, 0), (-3.0, -1.8, 1.7), (-3.0, 1.8, 1.7)], m)
    p.cara([(-.28, -1.8, 1.4), (-.28, 1.8, 1.4), (-3.0, 1.8, 1.72), (-3.0, -1.8, 1.72)], "chapa_ondulada.gris")
    for y, orden in ((-1.8, 1), (1.8, -1)):
        p.cara([(-3.0, y, 0), (0, y, 0), (0, y, 1.3), (-.28, y, 1.4), (-3.0, y, 1.72)][::orden], m)
    p.viga((.02, 0, .55), (.8, 0, .75), .05, .05, "galvanizado", "b")  # proyector en su brazo
    p.viga((.02, 0, .3), (.45, 0, .65), .035, .035, "galvanizado")
    with p.en(.85, 0, .72, ry=.7):
        p.caja(-.08, .08, -.26, .26, -.17, .17, "metal_pintado.negro", "f")
        p.tira(-.23, .23, .082, -.14, .14, "luz.blanca")
        for i in range(5):
            p.caja(-.14, -.08, -.2 + i * .1, -.18 + i * .1, -.13, .13, "metal_pintado.negro", "f")
    for y in (-1.2, -.4, .4, 1.2):
        p.caja(0, .06, y - .1, y + .1, .16, .2, "galvanizado", "a")
    p.luz(1.1, 0, .5, BLANCA, 1.4)


# ---------------------------------------------------------------- azoteas

def barandilla(p, puntos, z=0.0, alto=1.05, mat="galvanizado", paso=1.2):
    for (x0, y0), (x1, y1) in zip(puntos, puntos[1:]):
        n = max(1, round(math.hypot(x1 - x0, y1 - y0) / paso))
        for i in range(n + 1):
            x, y = x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n
            p.viga((x, y, z), (x, y, z + alto), .04, .04, mat)
        for h in (.5, alto):
            p.viga((x0, y0, z + h), (x1, y1, z + h), .035, .035, mat)


@pieza("cubierta_trastos_1", .3)
def cubierta_trastos_1(p):
    for x in (-.9, .9):  # depósito sobre patas arriostradas
        for y in (-.9, .9):
            p.viga((x, y, 0), (x * .85, y * .85, 2.0), .1, .1, "galvanizado")
        p.viga((x, -.9, .2), (x * .85, .78, 1.9), .05, .05, "galvanizado")
        p.viga((x, .9, .2), (x * .85, -.78, 1.9), .05, .05, "galvanizado")
        p.viga((-.9, x, .2), (.78, x * .85, 1.9), .05, .05, "galvanizado")
    p.caja(-1.1, 1.1, -1.1, 1.1, 2.0, 2.12, "galvanizado")
    p.torno([(1.0, 0), (1.03, .06), (1.0, .1), (1.0, .75), (1.03, .8), (1.0, .85), (1.0, 1.5), (1.04, 1.55), (.95, 1.66), (.2, 1.9), (.2, 1.98), (0, 2.0)],
            "metal_pintado.crema", 18, 0, 0, 2.12)
    p.tubo([(.5, 1.0, 2.6), (.5, 1.25, 2.6), (.5, 1.25, 0)], .05, "galvanizado", 6)
    for y in (-.2, .2):
        p.viga((1.13, y, 0), (1.13, y, 3.9), .035, .035, "galvanizado")
    for i in range(12):
        p.viga((1.13, -.2, .3 + i * .3), (1.13, .2, .3 + i * .3), .025, .025, "galvanizado")
    p.caja(-1.9, -1.4, -.6, .6, 0, 1.2, "metal_pintado.gris", "s")
    p.torno([(.05, 2.0), (.05, 2.08), (0, 2.12)], "luz.roja", 6, 0, 0, 2.12)
    p.luz(0, 0, 4.3, ROJA, .3)


def climatizadora(p, x, y, largo=2.0, ancho=1.0, alto=1.3):
    """Enfriadora de azotea con rejas laterales y ventiladores arriba."""
    p.caja(x - ancho / 2, x + ancho / 2, y - largo / 2, y + largo / 2, .18, alto, "metal_pintado.crema")
    for s in (-1, 1):
        p.caja(x + s * ancho * .35 - .06, x + s * ancho * .35 + .06, y - largo / 2, y + largo / 2, 0, .18, "galvanizado", "t")
    n = round(largo / 1.0)
    for i in range(n):
        q = y - largo / 2 + (i + .5) * largo / n
        p.torno([(.4, 0), (.4, .14), (.36, .14), (.35, .03), (.1, .03), (.08, .08), (0, .08)], "plastico.negro", 12, x, q, alto)
        for a in (-.2, 0, .2):
            p.caja(x - .37, x + .37, q + a - .01, q + a + .01, alto + .14, alto + .155, "galvanizado", "s")
    for i in range(6):
        z = .35 + i * .14
        for s in (-1, 1):
            p.cara([(x + s * (ancho / 2 + .04), y - s * (largo / 2 - .1), z), (x + s * (ancho / 2 + .04), y + s * (largo / 2 - .1), z),
                    (x + s * (ancho / 2 + .003), y + s * (largo / 2 - .1), z + .1), (x + s * (ancho / 2 + .003), y - s * (largo / 2 - .1), z + .1)], "galvanizado")


@pieza("cubierta_trastos_2", .35)
def cubierta_trastos_2(p):
    climatizadora(p, .9, -.4, 3.0, 1.1, 1.5)
    climatizadora(p, -1.1, .9, 1.9)
    p.caja(-1.45, -.75, -1.9, -.2, .3, .9, "galvanizado")  # conductos
    p.caja(-1.45, .4, -1.9, -1.3, .9, 1.4, "galvanizado", "s")
    for y in (-1.6, -1.0, -.4):
        p.caja(-1.48, -.72, y - .02, y + .02, .27, .93, "galvanizado")
    p.torno([(.2, 0), (.2, .9), (.34, .95), (.34, 1.05), (0, 1.25)], "galvanizado", 10, -.2, 1.7, 0)
    for i in range(3):
        p.tubo([(.0 + i * .1, 1.9, .12), (.0 + i * .1, -1.2, .12), (.3, -1.2 - i * .1, .3)], .035, "plastico.blanco", 5)


@pieza("cubierta_trastos_3", .3)
def cubierta_trastos_3(p):
    p.pared(2.5, [(-.45, .45, 0, 2.05)], "enlucido.gris", .1, x=-.2, y0=-1.2, y1=1.2)  # caseta de la escalera
    p.caja(-2.3, -.2, -1.2, 1.2, 0, 2.5, "enlucido.gris", "fs")
    p.tira(-.45, .45, -.29, 0, 2.05, "metal_pintado.gris")
    p.caja(-2.4, .1, -1.3, 1.3, 2.5, 2.62, "hormigon")
    p.caja(-.2, -.08, -.12, .12, 2.18, 2.3, "luz.calida", "a")
    p.luz(.1, 0, 2.2, CALIDA, .4)
    p.tubo([(-1.5, .6, 2.6), (-1.5, .6, 7.2)], [.05, .025], "galvanizado", 6, "b")
    for z in (4.0, 5.2):
        for a in range(3):
            t = a * math.tau / 3
            p.viga((-1.5, .6, z), (-1.5 + math.cos(t) * 1.1, .6 + math.sin(t) * 1.1, 2.62), .008, .008, "galvanizado")
    for z, largo in ((5.6, .9), (6.3, .7)):
        p.viga((-1.5 - largo, .6, z), (-1.5 + largo, .6, z), .025, .025, "galvanizado")
        for i in range(7):
            x = -1.5 - largo + i * largo / 3
            p.viga((x, .6 - .3 + i * .02, z), (x, .6 + .3 - i * .02, z), .012, .012, "galvanizado")
    for i in range(3):  # antenas de telefonía
        t = i * math.tau / 3
        p.caja(-1.5 + .28 * math.cos(t) - .05, -1.5 + .28 * math.cos(t) + .05, .6 + .28 * math.sin(t) - .1, .6 + .28 * math.sin(t) + .1, 4.3, 5.3, "plastico.blanco")
    with p.en(-1.0, -.7, 3.1, rz=.5, ry=.9):
        p.torno([(0, 0), (.25, .03), (.45, .14), (.44, .15), (.2, .05), (0, .04)], "plastico.blanco", 12)
    p.tubo([(-1.0, -.7, 2.6), (-1.0, -.7, 3.1)], .03, "galvanizado", 5)
    p.torno([(.05, 0), (.05, .1), (0, .13)], "luz.roja", 6, -1.5, .6, 7.2)
    p.luz(-1.5, .6, 7.3, ROJA, .3)
    barandilla(p, [(1.6, -1.8), (1.6, 1.8)])


# ---------------------------------------------------------------- mobiliario

@pieza("farola_tokio", .13)
def farola_tokio(p):
    m = "metal_pintado.gris"
    p.torno([(.17, 0), (.17, .04), (.11, .07), (.11, 1.1), (.085, 1.2), (.055, 5.6), (0, 5.62)], m, 10)
    p.caja(.1, .125, -.07, .07, .5, .85, m, "a")
    p.tubo([(0, 0, 5.15), (.25, 0, 5.5), (.7, 0, 5.66), (1.05, 0, 5.68)], [.045, .042, .038, .035], m, 8)
    p.anillos([[(x, -a, z), (x, a, z), (x, a * .8, z + h), (x, -a * .8, z + h)] for x, a, z, h in
               ((.9, .06, 5.63, .07), (1.05, .13, 5.61, .11), (1.55, .13, 5.6, .09), (1.66, .07, 5.6, .05))], m, False, "ab")
    p.cara([(1.08, .1, 5.598), (1.55, .1, 5.59), (1.55, -.1, 5.59), (1.08, -.1, 5.598)], "luz.blanca")
    p.caja(-.55, -.05, -.015, .015, 3.35, 3.38, m)
    p.caja(-.55, -.05, -.015, .015, 4.35, 4.38, m)
    p.cara([(-.52, 0, 3.4), (-.08, 0, 3.4), (-.08, 0, 4.34), (-.52, 0, 4.34)], "tela.roja", doble=True)
    p.torno([(.075, 2.5), (.085, 2.53), (.085, 2.62), (.075, 2.65)], "galvanizado", 10)
    p.luz(1.3, 0, 5.5, (.95, .95, 1), 1.0)


def farol(p, x, y, z, k=1.0):
    """Farol de cuatro cristales sobre su soporte; z es la base."""
    m = "metal_pintado.negro"
    q = math.pi / 4
    p.torno([(.04 * k, -.08 * k), (.09 * k, 0), (.12 * k, .03 * k)], m, 4, x, y, z, q, False)
    p.torno([(.115 * k, .03 * k), (.2 * k, .5 * k)], "luz.calida", 4, x, y, z, q, False)
    for i in range(4):
        a = q + i * math.pi / 2
        c, s = math.cos(a), math.sin(a)
        p.viga((x + .12 * k * c, y + .12 * k * s, z + .02 * k), (x + .207 * k * c, y + .207 * k * s, z + .51 * k), .022, .022, m)
    p.torno([(.2 * k, .49 * k), (.24 * k, .5 * k), (.23 * k, .54 * k), (.1 * k, .7 * k), (.1 * k, .76 * k), (.05 * k, .8 * k), (.02 * k, .82 * k), (.03 * k, .88 * k), (0, .94 * k)], m, 4, x, y, z, q, False)


@pieza("farola_londres", .2)
def farola_londres(p):
    m = "metal_pintado.negro"
    p.torno([(.25, 0), (.25, .12), (.2, .16), (.18, .5), (.21, .54), (.21, .6), (.13, .68), (.1, .8), (.12, .84), (.085, .92), (.06, 2.5), (.09, 2.54), (.09, 2.6), (.055, 2.65), (.045, 3.5), (.08, 3.56), (.03, 3.66)], m, 10)
    for i in range(5):  # estrías del pedestal
        a = i * math.tau / 5
        p.viga((.195 * math.cos(a), .195 * math.sin(a), .17), (.185 * math.cos(a), .185 * math.sin(a), .5), .05, .03, m)
    p.viga((0, -.35, 3.05), (0, .35, 3.05), .03, .03, m, "ab")
    for s in (-1, 1):
        p.tubo([(0, 0, 3.3), (0, s * .22, 3.22), (0, s * .46, 3.32), (0, s * .52, 3.5)], .024, m, 5)
        p.tubo([(0, s * .05, 3.48), (0, s * .22, 3.56), (0, s * .34, 3.44), (0, s * .24, 3.36)], .014, m, 4)
        farol(p, 0, s * .52, 3.56, .9)
        p.luz(0, s * .52, 3.85, CALIDA, .5)
    farol(p, 0, 0, 3.74, 1.05)
    p.luz(0, 0, 4.1, CALIDA, .5)


@pieza("farola_autopista", .15)
def farola_autopista(p):
    m = "galvanizado"
    p.caja(-.22, .22, -.22, .22, 0, .05, m, "s")
    p.torno([(.14, .05), (.14, 1.2), (.115, 1.25), (.07, 8.6)], m, 10)
    p.caja(.12, .145, -.06, .06, .5, .95, m, "a")
    for x in (-.17, .17):
        for y in (-.17, .17):
            p.torno([(.025, .05), (.025, .1), (0, .11)], m, 5, x, y)
    p.tubo([(0, 0, 8.6), (.12, 0, 9.0), (.6, 0, 9.3), (1.6, 0, 9.45), (2.5, 0, 9.5)], [.07, .06, .052, .045, .04], m, 8)
    p.anillos([[(x, -a, z), (x, a, z), (x, a * .75, z + h), (x, -a * .75, z + h)] for x, a, z, h in
               ((2.3, .06, 9.45, .08), (2.5, .15, 9.42, .13), (3.1, .15, 9.43, .1), (3.25, .08, 9.44, .05))], m, False, "ab")
    p.cara([(2.53, .12, 9.415), (3.08, .12, 9.425), (3.08, -.12, 9.425), (2.53, -.12, 9.415)], "luz.ambar")
    p.luz(2.8, 0, 9.3, AMBAR, 2.0)


@pieza("farola_puerto", .16)
def farola_puerto(p):
    m = "galvanizado"
    p.torno([(.4, 0), (.4, .5), (.36, .55), (0, .55)], "hormigon", 10)
    p.torno([(.2, .55), (.19, 1.6), (.1, 12.0)], m, 10)
    for i in range(18):  # pates
        z = 2.6 + i * .5
        p.viga((0, -.27, z), (0, .27, z), .02, .02, m)
    p.viga((.05, -1.5, 11.9), (.05, 1.5, 11.9), .1, .12, m, "ab")
    p.viga((-.05, -.8, 11.3), (-.05, .8, 11.3), .08, .1, m, "ab")
    for y, z in ((-1.25, 11.7), (-.45, 11.7), (.45, 11.7), (1.25, 11.7)):
        with p.en(.22, y, z - .05, ry=.75):
            p.caja(-.12, .06, -.27, .27, -.22, .22, "metal_pintado.negro", "f")
            p.tira(-.24, .24, .055, -.19, .19, "luz.blanca")
            p.caja(.04, .16, -.29, .29, .2, .225, "metal_pintado.negro")
    p.luz(.6, 0, 11.4, BLANCA, 3.0)


def optica(p, y, z, r, color, encendida):
    with p.en(.13, y, z, ry=math.pi / 2):
        p.torno([(r, 0), (r * .8, .02), (0, .035)], color if encendida else "plastico.cristal", 10)
    v = [(.13 + (.17 if a > .3 else .03), y + (r + .012) * math.cos(a), z + (r + .012) * math.sin(a)) for a in (i * math.pi / 7 for i in range(8))]
    p.anillos([[(.13, b, c) for _, b, c in v], [(max(.14, .13 + .16 * math.sin(i * math.pi / 7)), b, c) for i, (_, b, c) in enumerate(v)]], "plastico.negro", True, cerrado=False)
    p.anillos([[(max(.14, .13 + .16 * math.sin(i * math.pi / 7)), b, c) for i, (_, b, c) in enumerate(v)], [(.13, b, c) for _, b, c in v]], "plastico.negro", True, cerrado=False)


@pieza("semaforo")
def semaforo(p):
    m = "metal_pintado.negro"
    p.torno([(.13, 0), (.13, .03), (.08, .06), (.08, 1.0), (.057, 1.04), (.057, 3.75), (0, 3.8)], m, 8)
    p.caja(.05, .13, -.17, .17, 2.55, 3.5, m)
    for x, a, b, c, d in ((.06, -.29, .29, 2.42, 3.63),):  # pantalla de contraste
        p.caja(x, x + .015, a, b, c, d, m)
        for e, f, g, h in ((a, b, c, c + .03), (a, b, d - .03, d), (a, a + .03, c, d), (b - .03, b, c, d)):
            p.tira(e, f, x + .017, g, h, "plastico.blanco")
    for i, color in enumerate(("luz.verde", "luz.ambar", "luz.roja")):
        optica(p, 0, 2.71 + i * .31, .115, color, i == 0)
    with p.en(rz=math.pi / 2):  # peatones
        p.caja(.05, .13, -.13, .13, 2.2, 2.75, m)
        p.tira(-.09, .09, .135, 2.5, 2.7, "luz.roja")
        p.tira(-.09, .09, .135, 2.25, 2.45, "plastico.cristal")
        p.caja(.055, .15, -.07, .07, 1.0, 1.3, "metal_pintado.amarillo")
        p.caja(.15, .165, -.03, .03, 1.06, 1.12, "plastico.negro", "a")
    p.luz(.4, 0, 2.71, (.1, 1, .45), .3)


@pieza("poste_cables", .16)
def poste_cables(p):
    m = "galvanizado"
    p.torno([(.17, 0), (.1, 11.5), (0, 11.52)], "hormigon", 10)
    p.torno([(.175, .5), (.172, 1.6)], "metal_pintado.amarillo", 10)
    for i in range(5):
        p.torno([(.1775, .58 + i * .22), (.1768, .68 + i * .22)], "plastico.negro", 10)
    for z, largo in ((11.1, 1.0), (10.3, 1.0), (7.3, .7)):
        p.viga((.13, -largo, z), (.13, largo, z), .075, .09, m, "ab")
        for s in (-1, 1):
            p.viga((.13, s * largo * .6, z), (.1, 0, z - .5), .03, .03, m)
        for y in (-largo + .1, -largo * .4, largo * .4, largo - .1):
            if z > 8:
                p.torno([(.02, .04), (.06, .09), (.03, .13), (.055, .2), (0, .28)], "azulejo.blanco", 5, .13, y, z)
                p.ancla(.13, y, z + .27)
            else:
                p.ancla(.13, y, z + .06)
    p.viga((-.05, -.55, 8.35), (-.05, .55, 8.35), .1, .1, m, "ab")
    for y in (-.5, .5):  # transformadores
        p.torno([(0, 0), (.24, 0), (.27, .04), (.27, .85), (.29, .87), (.29, .92), (.1, 1.0), (0, 1.0)], "metal_pintado.gris", 10, .12, y, 8.42)
        for a in (0, 1.6, 3.2, 4.8):
            p.viga((.12 + .29 * math.cos(a), y + .29 * math.sin(a), 8.55), (.12 + .29 * math.cos(a), y + .29 * math.sin(a), 9.2), .03, .05, "metal_pintado.gris")
        for d in (-.1, .1):
            p.torno([(.03, 0), (.045, .08), (0, .25)], "azulejo.marron", 5, .12, y + d, 9.38)
            cable(p, (.12, y + d, 9.6), (.13, y * 1.2 + d, 10.3), -.05, .01, tramos=3)
    p.caja(.13, .33, -.2, .2, 6.2, 6.75, "metal_pintado.gris")
    p.caja(-.34, -.13, -.16, .16, 5.6, 6.0, "plastico.negro")
    p.caja(.14, .3, -.14, .14, 3.2, 3.75, "metal_pintado.gris")
    p.tubo([(.04, .2, 0), (.04, .19, 3.2), (.04, .16, 7.3)], .03, "plastico.gris", 5)
    p.tubo([(-.1, -.19, 0), (-.08, -.15, 8.3)], .022, "plastico.negro", 4)
    for i in range(14):
        z, s = 2.6 + i * .42, 1 if i % 2 else -1
        p.viga((0, s * .12, z), (0, s * .3, z), .02, .02, m)
    for i in range(3):  # manojos y vueltas de cable
        cable(p, (.13, -.6, 7.36), (.13, .6, 7.36), .22 + i * .07, .016)
    p.tubo([(.2 , .32 * math.cos(a), 6.95 + .22 * math.sin(a)) for a in (i * math.tau / 9 for i in range(10))], .025, "plastico.negro", 4)
    p.caja(.17, .2, -.12, .12, 1.8, 2.4, "rotulo", "a")
    p.ancla(.2, 0, 6.5)


@pieza("vending", .3)
def vending(p):
    with p.en(-.36):
        maquina(p, "metal_pintado.azul")
    p.luz(.6, 0, 1.4, BLANCA, .5)


@pieza("cabina", .13)
def cabina(p):
    m = "metal_pintado.rojo"
    p.caja(-.46, .46, -.46, .46, 0, .1, "metal_pintado.negro", "s")
    p.caja(-.4, .4, -.4, .4, 2.06, 2.12, m)
    p.caja(-.25, .25, -.25, .25, 2.045, 2.06, "luz.calida", "t")
    for x in (-.42, .42):
        for y in (-.42, .42):
            p.caja(x - .04, x + .04, y - .04, y + .04, .1, 2.3, m, "st")
    for lado in range(4):
        with p.en(rz=lado * math.pi / 2):
            p.caja(.38, .43, -.38, .38, .1, .34, m, "s")
            p.moldura([(.43, .14), (.445, .16), (.445, .28), (.43, .3)], -.3, .3, m)
            p.caja(.4, .45, -.38, .38, 2.02, 2.1, m)
            p.caja(.38, .44, -.46, .46, 2.1, 2.36, m, "a")
            p.tira(-.32, .32, .4415, 2.15, 2.29, "rotulo", UNO)
            p.cara([(.46, -.36, 2.36), (.46, .36, 2.36), (.44, .2, 2.44), (.43, 0, 2.47), (.44, -.2, 2.44)], m)
            if lado == 2:
                p.caja(.385, .41, -.38, .38, .34, 2.02, m, "st")
                continue
            for i in range(1, 8):
                p.caja(.395, .425, -.38, .38, .34 + i * .21 - .011, .34 + i * .21 + .011, m, "id")
            for y in (-.25, .25):
                p.caja(.395, .428, y - .012, y + .012, .34, 2.02, m, "st")
    p.torno([(.66, 2.34), (.66, 2.38), (.6, 2.42), (.42, 2.5), (.2, 2.55), (0, 2.56)], m, 4, giro=math.pi / 4)
    p.caja(-.38, -.24, -.2, .2, 1.05, 1.75, "metal_pintado.negro")
    p.caja(-.24, -.17, -.17, -.09, 1.3, 1.55, "plastico.negro")
    p.caja(-.24, -.23, -.02, .14, 1.35, 1.5, "galvanizado", "a")
    p.caja(.425, .46, .3, .34, 1.05, 1.2, "laton", "a")
    p.luz(0, 0, 1.9, CALIDA, .4)


@pieza("buzon")
def buzon(p):
    m = "metal_pintado.rojo"
    p.torno([(.25, 0), (.25, .14), (.235, .16)], "metal_pintado.negro", 16)
    p.torno([(.225, .16), (.225, 1.28), (.25, 1.3), (.25, 1.36), (.27, 1.38), (.275, 1.44), (.25, 1.49), (.14, 1.55), (0, 1.57)], m, 16)
    p.caja(.2, .245, -.13, .13, 1.12, 1.24, m, "a")
    p.caja(.245, .25, -.11, .11, 1.17, 1.2, "plastico.negro", "a")
    p.caja(.2, .238, -.1, .1, .8, 1.02, "plastico.blanco", "a")
    for z0, z1 in ((.3, .33), (.72, .75)):
        p.caja(.19, .236, -.12, .12, z0, z1, m, "a")
    p.torno([(.228, .24), (.232, .26), (.228, .28)], m, 16)
    p.caja(.2, .245, -.13, -.1, .45, .55, "laton", "a")


@pieza("banco")
def banco(p):
    for y in (-.8, .8):  # patas de fundición
        m = "metal_pintado.negro"
        p.tubo([(.26, y, 0), (.22, y, .22), (.24, y, .42)], .025, m, 5)
        p.tubo([(-.3, y, 0), (-.2, y, .25), (-.2, y, .45), (-.33, y, .92)], .025, m, 5, "b")
        p.tubo([(-.24, y, .64), (.1, y, .68), (.25, y, .62), (.24, y, .42)], .022, m, 5)
        p.viga((-.2, y, .41), (.24, y, .41), .04, .04, m, "ab")
        p.tubo([(-.22, y, .25), (0, y, .16), (.22, y, .25)], .016, m, 4)
    for i in range(5):
        p.caja(-.18 + i * .09, -.105 + i * .09, -.95, .95, .43, .465, "madera")
    for i in range(4):
        with p.en(-.215 - i * .032, 0, .54 + i * .105, ry=-.29):
            p.caja(0, .03, -.95, .95, -.04, .04, "madera")


@pieza("papelera")
def papelera(p):
    m = "metal_pintado.negro"
    p.torno([(.2, 0), (.2, .06), (.23, .08)], m, 12)
    for i in range(16):
        a = i * math.tau / 16
        p.viga((.225 * math.cos(a), .225 * math.sin(a), .07), (.25 * math.cos(a), .25 * math.sin(a), .8), .045, .012, m)
    p.torno([(.2, .08), (.22, .78)], "plastico.negro", 12)
    p.torno([(.24, .76), (.275, .78), (.275, .85), (.2, .86), (.19, .72), (0, .72)], m, 12)
    p.torno([(.262, .5), (.262, .53)], "laton", 12)


@pieza("bolardo")
def bolardo(p):
    p.torno([(.12, 0), (.12, .06), (.085, .1), (.075, .7), (.095, .73), (.095, .77), (.06, .81), (.085, .87), (.07, .95), (0, .98)], "metal_pintado.negro", 12)
    p.torno([(.0795, .55), (.078, .64)], "plastico.blanco", 12)


@pieza("cono")
def cono(p):
    p.prisma([(-.19, -.17), (-.17, -.19), (.17, -.19), (.19, -.17), (.19, .17), (.17, .19), (-.17, .19), (-.19, .17)], 0, .035, "goma")
    p.torno([(.145, .035), (.13, .06), (.099, .26)], "plastico.naranja", 14)
    p.torno([(.1, .26), (.077, .41)], "plastico.blanco", 14)
    p.torno([(.076, .41), (.063, .5)], "plastico.naranja", 14)
    p.torno([(.064, .5), (.052, .58)], "plastico.blanco", 14)
    p.torno([(.051, .58), (.03, .72), (.022, .72), (.02, .6), (0, .6)], "plastico.naranja", 14)


@pieza("valla_obra")
def valla_obra(p):
    for y in (-.8, .8):
        for s in (-1, 1):
            p.viga((s * .3, y, 0), (s * .02, y, 1.05), .045, .045, "galvanizado", "ab")
        p.viga((-.2, y, .35), (.2, y, .35), .03, .03, "galvanizado")
        p.caja(-.3, .3, y - .16, y + .16, 0, .12, "tierra") if y > 0 else None
    for z in (.5, .82):
        p.caja(.035, .06, -1.0, 1.0, z, z + .2, "plastico.blanco")
        for i in range(5):
            y = -.98 + i * .4
            for x, orden in ((.0615, 1), (.0335, -1)):
                p.cara([(x, y, z), (x, y + .2, z), (x, y + .34, z + .2), (x, y + .14, z + .2)][::orden], "plastico.rojo")
    for y in (-.8, .8):  # balizas
        p.caja(-.04, .04, y - .05, y + .05, 1.05, 1.13, "plastico.negro")
        with p.en(-.035, y, 1.22, ry=math.pi / 2):
            p.torno([(0, 0), (.07, .005), (.08, .035), (.07, .065), (0, .075)], "luz.ambar", 10)
    p.luz(.2, .8, 1.22, AMBAR, .25)
    p.luz(.2, -.8, 1.22, AMBAR, .25)


@pieza("hidrante")
def hidrante(p):
    m = "metal_pintado.rojo"
    p.torno([(.17, 0), (.17, .04), (.12, .06), (.11, .46), (.15, .48), (.15, .53), (.125, .56), (.11, .66), (.06, .72), (.03, .73), (.03, .79), (0, .8)], m, 10)
    for g, r, z in ((0, .065, .36), (math.pi / 2, .05, .4), (-math.pi / 2, .05, .4)):
        with p.en(z=z, rz=g, ry=math.pi / 2):
            p.torno([(r, .08), (r, .16), (r * 1.25, .165), (r * 1.25, .2), (r * .5, .205), (0, .235)], m if g else "galvanizado", 7)
    for i in range(6):
        a = i * math.tau / 6
        p.torno([(.014, .04), (.014, .065), (0, .066)], "galvanizado", 4, .145 * math.cos(a), .145 * math.sin(a))


def rueda(p, x, y, r, ancho, mat="galvanizado", n=16, llanta=.62):
    """Rueda de coche con el tapacubos hacia +Y si y > 0 y hacia -Y si no."""
    with p.en(x, y, r, rx=-math.pi / 2 if y > 0 else math.pi / 2):
        a, q = ancho / 2, r * llanta
        if not p.fino:
            p.torno([(r, -a), (r, a), (q, a)], "goma", 16)
            p.torno([(q, a * .9), (0, a * .6)], mat, 16)
            return
        p.torno([(q, -a), (r * .95, -a), (r, -a * .7), (r, a * .7), (r * .95, a), (q * 1.05, a), (q, a * .9)], "goma", n)
        p.torno([(q, a * .9), (q * .93, a * .72), (q * .86, a * .4), (q * .45, a * .55), (q * .36, a * .85), (0, a * .9)], mat, n)
        for i in range(5):
            t = i * math.tau / 5
            p.torno([(q * .11, 0), (0, .002)], "plastico.negro", 5, q * .66 * math.cos(t), q * .66 * math.sin(t), a * .5)


@pieza("bici", .09)
def bici(p):
    m, g = "metal_pintado.azul", "galvanizado"
    for x in (-.52, .54):
        with p.en(x, 0, .33, rx=math.pi / 2):
            p.torno([(.315, -.016), (.33, 0), (.315, .016), (.295, 0), (.315, -.016)], "goma", 14)
        for i in range(4):
            a = i * math.pi / 4
            c, s = .3 * math.cos(a), .3 * math.sin(a)
            p.viga((x - c, 0, .33 - s), (x + c, 0, .33 + s), .005, .005, g)
        p.anillos([[(x + r * math.cos(t), y, .33 + r * math.sin(t)) for y, r in ((-.03, .345), (0, .355), (.03, .345))][::-1]
                   for t in (.5 + i * .5 for i in range(5))], m, cerrado=False)
        p.tubo([(x, -.05, .33), (x, .05, .33)], .02, g, 5, "ab")
    for a, b, r in (((-.12, 0, .3), (.38, 0, .62), .02), ((-.12, 0, .3), (-.28, 0, .78), .016), ((-.2, 0, .55), (.36, 0, .74), .014),
                    ((-.52, .05, .33), (-.12, .02, .3), .01), ((-.52, -.05, .33), (-.12, -.02, .3), .01),
                    ((-.52, .05, .33), (-.25, .01, .68), .009), ((-.52, -.05, .33), (-.25, -.01, .68), .009), ((.4, 0, .58), (.32, 0, 1.0), .017)):
        p.tubo([a, b], r, m, 5)
    for y in (-.05, .05):
        p.tubo([(.54, y, .33), (.44, y * .8, .6)], .011, m, 4)
    p.tubo([(.12, -.27, 1.0), (.26, -.2, 1.05), (.33, 0, 1.0), (.26, .2, 1.05), (.12, .27, 1.0)], .011, g, 5, "ab")
    p.anillos([[(x, -a, z), (x, a, z), (x, a * .6, z + .05), (x, -a * .6, z + .05)] for x, a, z in ((-.42, .09, .86), (-.3, .08, .85), (-.14, .02, .86))], "plastico.negro", True, "ab")
    p.tubo([(-.28, 0, .78), (-.3, 0, .86)], .013, g, 4)
    cesta = [(.42, -.12), (.68, -.15), (.68, .15), (.42, .12)]
    p.anillos([[(x if x > .5 else x + .03, y * .85, .72) for x, y in cesta], [(x, y, .95) for x, y in cesta]], "metal_pintado.gris", False)
    p.anillos([[(x, y, .95) for x, y in cesta], [(x * .99 + .005, y * .83, .73) for x, y in cesta]], "metal_pintado.negro", False, "")
    p.cara([(.45, -.1, .73), (.67, -.12, .73), (.67, .12, .73), (.45, .1, .73)], "metal_pintado.negro")
    p.caja(-.72, -.34, -.06, .06, .7, .715, g)
    p.caja(-.89, -.87, -.02, .02, .55, .59, "plastico.rojo")
    p.torno([(.075, -.004), (.075, .004), (0, .005)], g, 8, -.12, 0, .3)
    p.tubo([(-.12, .03, .3), (0, .06, .2)], .009, g, 4)
    p.tubo([(-.12, -.03, .3), (-.24, -.06, .4)], .009, g, 4)
    for x, y, z in ((0, .1, .2), (-.24, -.1, .4)):
        p.caja(x - .04, x + .04, y - .04, y + .04, z - .012, z + .012, "goma")
    p.tubo([(-.5, .07, .3), (-.44, .16, 0)], .009, g, 4)


@pieza("moto", .15)
def moto(p):
    m, n, g = "metal_pintado.rojo", "metal_pintado.negro", "galvanizado"
    for x, r, a in ((-.68, .31, .075), (.7, .305, .055)):
        with p.en(x, 0, r, rx=math.pi / 2):
            p.torno([(r * .72, -a * .8), (r * .9, -a), (r * .98, -a * .5), (r, 0), (r * .98, a * .5), (r * .9, a), (r * .72, a * .8), (r * .66, 0), (r * .72, -a * .8)], "goma", 18)
            for k in range(5):
                t = k * math.tau / 5
                p.viga((.03 * math.cos(t), .03 * math.sin(t), 0), (r * .7 * math.cos(t), r * .7 * math.sin(t), 0), .04, .03, g)
            p.torno([(.05, -a), (.05, a), (0, a)], g, 8)
            for s in (-1, 1):
                p.torno([(.13, s * a * 1.1 - .003), (.13, s * a * 1.1 + .003), (.07, s * a * 1.1 + .003)], g, 14)
    for y in (-.1, .1):  # horquilla y basculante
        p.tubo([(.7, y, .305), (.52, y, .82)], .024, g, 7)
        p.tubo([(.52, y, .82), (.46, y, 1.0)], .03, n, 7, "b")
        p.viga((-.68, y, .31), (-.12, y * .8, .4), .03, .06, g)
        p.tubo([(-.55, y * 1.2, .36), (-.42, y * 1.1, .72)], .03, "metal_pintado.amarillo", 6)
        p.tubo([(.44, y * .4, .92), (.3, y, .55), (.1, y, .28), (-.15, y, .3), (-.2, y, .68), (-.7, y * .9, .82)], .018, n, 6)
    secciones = [(.42, .06, .86, .93), (.32, .13, .8, 1.02), (.15, .15, .78, 1.06), (-.05, .13, .78, .98), (-.16, .08, .78, .88)]
    p.anillos([[(x, w * math.cos(t), (a + b) / 2 + (b - a) / 2 * math.sin(t)) for t in (i * math.tau / 10 for i in range(10))]
               for x, w, a, b in secciones[::-1]], m, True, "ab")
    p.torno([(.035, 0), (.03, .012), (0, .014)], g, 8, .18, 0, 1.055)
    p.anillos([[(x, -w, z), (x, w, z), (x, w * .8, z + h), (x, -w * .8, z + h)] for x, w, z, h in
               ((-.78, .07, .87, .06), (-.6, .11, .84, .09), (-.35, .12, .8, .06), (-.12, .1, .8, .08))], "plastico.negro", True, "ab")
    p.anillos([[(x, -w, z), (x, w, z), (x, w * .6, z + h), (x, -w * .6, z + h)] for x, w, z, h in ((-.9, .05, .84, .05), (-.7, .1, .76, .1), (-.35, .11, .72, .1))], m, True, "ab")
    p.caja(-.93, -.9, -.06, .06, .83, .89, "plastico.rojo")
    p.caja(-.2, .22, -.13, .13, .26, .5, g)  # motor
    for i in range(6):
        with p.en(.12, 0, .5 + i * .035, ry=.25):
            p.caja(-.11, .11, -.13, .13, 0, .018, n)
    p.caja(.03, .2, -.1, .1, .5, .72, g)
    for s in (-1, 1):
        with p.en(-.06, s * .13, .38, rx=-s * math.pi / 2):
            p.torno([(.11, 0), (.1, .04), (0, .05)], g, 10)
    p.tubo([(.22, -.08, .6), (.36, -.1, .5), (.3, -.12, .25), (0, -.15, .2), (-.3, -.17, .28)], .022, g, 7)
    p.tubo([(-.3, -.17, .28), (-.36, -.17, .3), (-.85, -.18, .46)], [.03, .048, .05], g, 9, "ab")
    p.tubo([(.3, -.36, .98), (.42, -.28, 1.03), (.47, 0, 1.02), (.42, .28, 1.03), (.3, .36, .98)], .013, g, 6)
    for s in (-1, 1):
        p.tubo([(.41, s * .28, 1.03), (.29, s * .375, .975)], .019, "goma", 7, "ab")
        p.tubo([(.42, s * .2, 1.03), (.38, s * .3, 1.2)], .007, n, 4)
        with p.en(.36, s * .32, 1.24, ry=-math.pi / 2):
            p.torno([(0, -.012), (.055, -.01), (.05, .008), (0, .008)], n, 8)
        p.tubo([(-.02, s * .1, .3), (-.02, s * .26, .3)], .014, "goma", 5, "b")
        p.torno([(.022, 0), (.025, .03), (0, .05)], "plastico.naranja", 6, .5, s * .17, .86)
    with p.en(.52, 0, .9, ry=math.pi / 2):
        p.torno([(0, -.1), (.06, -.08), (.095, 0), (.1, .05)], n, 12)
        p.torno([(.09, .05), (.07, .07), (0, .075)], "plastico.blanco", 12)
    p.anillos([[(.7 + .33 * math.cos(t), y, .305 + .33 * math.sin(t)) for y in (.06, 0, -.06)] for t in (.5 + i * .5 for i in range(5))], m, cerrado=False)
    p.tubo([(-.05, .12, .28), (-.02, .26, 0)], .012, n, 5)


# ---------------------------------------------------------------- vehículos

def redondea(puntos, n=3):
    """Contorno [(x, z[, radio])…] con las esquinas de radio dado suavizadas."""
    salida = []
    for i, q in enumerate(puntos):
        if len(q) < 3:
            salida.append(Vector(q))
            continue
        c, r = Vector(q[:2]), q[2]
        a, b = Vector(puntos[i - 1][:2]), Vector(puntos[(i + 1) % len(puntos)][:2])
        a, b = c + (a - c).normalized() * r, c + (b - c).normalized() * r
        for k in range(n + 1):
            t = k / n
            salida.append(a * (1 - t) ** 2 + c * 2 * t * (1 - t) + b * t * t)
    return salida


def arco_rueda(p, x, r, z, zc):
    """Tramo de contorno que dibuja el paso de rueda, de atrás hacia delante."""
    a, n = math.asin(min(1, max(-1, (z - zc) / r))), 9 if p.fino else 4
    return [(x - r * math.cos(t), zc + r * math.sin(t)) for t in (a + (math.pi - 2 * a) * i / n for i in range(n + 1))]


def recorta(contorno, z, arriba):
    """Parte de un contorno (x, z) por encima o por debajo de una altura."""
    salida, s = [], 1 if arriba else -1
    for a, b in zip(contorno, contorno[1:] + contorno[:1]):
        da, db = s * (a.y - z), s * (b.y - z)
        if da >= 0:
            salida.append(a)
        if da * db < 0:
            salida.append(a.lerp(b, da / (da - db)))
    return salida


class Carroceria:
    """Cuerpo de vehículo: perfil lateral antihorario (x, z) con bisel, y costado que se mete por encima de la cintura."""

    def __init__(self, p, perfil, media, cintura, alto, mete, bisel, mat, bajos="plastico.negro"):
        self.p, self.media, self.cintura, self.alto, self.mete = p, media, cintura, alto, mete
        perfil = redondea(perfil, 3 if p.fino else 1)
        partido = []
        for a, b in zip(perfil, perfil[1:] + perfil[:1]):  # vértice justo en la cintura
            partido.append(a)
            if (a.y - cintura) * (b.y - cintura) < 0:
                partido.append(a.lerp(b, (cintura - a.y) / (b.y - a.y)))
        perfil = [q for i, q in enumerate(partido) if (q - partido[i - 1]).length > 1e-4]
        n = len(perfil)
        normales = [Vector(((perfil[(i + 1) % n] - perfil[i]).y, -(perfil[(i + 1) % n] - perfil[i]).x)).normalized() for i in range(n)]
        ingletes = []
        for i in range(n):
            m = (normales[i - 1] + normales[i]).normalized()
            ingletes.append(m / max(.5, m.dot(normales[i])))
        pasos = [(bisel, 0), (bisel * .3, bisel * .3), (0, bisel)] if p.fino else [(bisel, 0), (0, bisel)]
        techo = len(pasos) - 1
        mitad = [[(q - g * d, dy) for q, g in zip(perfil, ingletes)] for d, dy in pasos]
        anillos = [[(q.x, self.y(q.y) - dy, q.y) for q, dy in fila] for fila in mitad]
        anillos += [[(q.x, -(self.y(q.y) - dy), q.y) for q, dy in fila] for fila in mitad[::-1]]
        bajo = min(q.y for q in perfil)
        p.anillos(anillos, mat, True, elige=lambda i, j: bajos if i == techo and normales[j].y < -.2 and perfil[j].y < bajo + (alto - bajo) * .45 else mat)
        borde = [q for q, _ in mitad[0]]
        for trozo in (recorta(borde, cintura, False), recorta(borde, cintura, True)):
            p.cara([(q.x, -self.y(q.y), q.y) for q in trozo], mat)
            p.cara([(q.x, self.y(q.y), q.y) for q in trozo[::-1]], mat)

    def y(self, z):
        return self.media - self.mete * max(0, z - self.cintura) / (self.alto - self.cintura)

    def costado(self, puntos, mat, aire=.006, lados=(-1, 1)):
        """Polígono (x, z) antihorario visto desde -Y pegado a los costados."""
        for s in lados:
            q = [(x, s * (self.y(z) + aire), z) for x, z in puntos]
            self.p.cara(q if s < 0 else q[::-1], mat)

    def ventanilla(self, puntos, junta=.03, mat="plastico.cristal", lados=(-1, 1)):
        c = Vector((sum(x for x, _ in puntos) / len(puntos), sum(z for _, z in puntos) / len(puntos)))
        fuera = [c + (Vector(q) - c) * (1 + junta / (Vector(q) - c).length * 1.2) for q in puntos]
        if self.p.fino:
            self.costado([tuple(q) for q in fuera], "goma", .004, lados)
        self.costado(puntos, mat, .009, lados)

    def linea(self, puntos, g=.009, mat="plastico.negro", lados=(-1, 1)):
        """Junta de chapa: tira fina oscura por una línea (x, z)."""
        if not self.p.fino:
            return
        for a, b in zip(puntos, puntos[1:]):
            a, b = Vector(a), Vector(b)
            n = Vector((-(b - a).y, (b - a).x)).normalized() * g / 2
            self.costado([tuple(a - n), tuple(b - n), tuple(b + n), tuple(a + n)], mat, .003, lados)

    def cruzado(self, a, b, ancho_a, ancho_b, mat, aire=.008, centro=0.0):
        """Panel atravesado (parabrisas, luneta) entre dos puntos (x, z) del perfil, recorrido antihorario."""
        a, b = Vector(a), Vector(b)
        n = Vector(((b - a).y, -(b - a).x)).normalized() * aire
        a, b = a + n, b + n
        self.p.cara([(a.x, centro - ancho_a, a.y), (a.x, centro + ancho_a, a.y), (b.x, centro + ancho_b, b.y), (b.x, centro - ancho_b, b.y)], mat)


def retrovisor(p, x, y, z, mat, k=1.0):
    s = 1 if y > 0 else -1
    p.viga((x, y - s * .02, z), (x + .02, y + s * .1 * k, z + .03), .03, .03, "plastico.negro")
    p.caja(x - .03, x + .06, min(y + s * .06, y + s * .25 * k), max(y + s * .06, y + s * .25 * k), z, z + .16 * k, mat)
    p.caja(x - .034, x - .03, min(y + s * .075, y + s * .235 * k), max(y + s * .075, y + s * .235 * k), z + .015, z + .145 * k, "galvanizado", "f")


@pieza("furgoneta", .2)
def furgoneta(p):
    m, r = "metal_pintado.blanco", .27
    perfil = [(-1.68, .3, .05), *arco_rueda(p, -1.02, .34, .27, r), *arco_rueda(p, 1.13, .34, .27, r), (1.68, .28, .05), (1.7, .55), (1.69, .9, .06),
              (1.6, .99, .05), (1.17, 1.72, .1), (1.0, 1.86, .12), (-1.5, 1.9, .06), (-1.67, 1.82, .07), (-1.7, 1.0)]
    c = Carroceria(p, perfil, .735, .98, 1.9, .075, .045, m)
    c.cruzado((1.565, 1.05), (1.2, 1.67), .63, .59, "goma", .006)
    c.cruzado((1.555, 1.07), (1.21, 1.655), .605, .565, "plastico.cristal", .01)
    c.cruzado((-1.672, 1.72), (-1.697, 1.12), .55, .6, "goma", .006)
    c.cruzado((-1.673, 1.7), (-1.696, 1.14), .53, .58, "plastico.cristal", .01)
    c.ventanilla([(.5, 1.04), (1.36, 1.04), (1.02, 1.63), (.5, 1.66)])
    c.ventanilla([(-.42, 1.06), (.38, 1.06), (.38, 1.66), (-.42, 1.67)])
    c.ventanilla([(-1.52, 1.06), (-.52, 1.06), (-.52, 1.67), (-1.5, 1.68)])
    c.linea([(.44, .36), (.44, 1.72)])
    c.linea([(-.47, .36), (-.47, 1.74), (.44, 1.72)])
    c.linea([(1.42, .98), (1.44, .75), (1.38, .6)])
    c.linea([(.44, .36), (.76, .36)])
    c.linea([(-1.6, 1.0), (-.47, 1.0)], .025, "plastico.gris")
    for s in (-1, 1):
        for x in (.6, .3):
            a, b = sorted((s * .738, s * .765))
            p.caja(x - .06, x + .06, a, b, .9, .93, m)
        rueda(p, -1.02, s * .65, r, .145)
        rueda(p, 1.13, s * .65, r, .145)
        retrovisor(p, 1.3, s * .74, 1.08, "plastico.negro")
        a, b = sorted((s * .42, s * .66))
        p.caja(1.67, 1.71, a - .025, b + .02, .635, .885, "plastico.negro", "a")  # faros
        p.caja(1.7, 1.722, a, b, .66, .86, "plastico.blanco", "a")
        p.caja(1.67, 1.714, min(s * .36, s * .42), max(s * .36, s * .42), .68, .84, "plastico.naranja", "a")
        a, b = sorted((s * .62, s * .715))
        p.caja(-1.712, -1.66, a, b, .62, 1.0, "plastico.rojo", "f")
        p.caja(-1.714, -1.66, a, b, .55, .62, "plastico.naranja", "f")
    p.caja(1.6, 1.75, -.7, .7, .28, .47, "plastico.gris")
    p.caja(-1.75, -1.6, -.7, .7, .3, .48, "plastico.gris")
    p.caja(1.69, 1.708, -.34, .34, .7, .8, "plastico.negro", "a")
    for x, orden in ((1.752, 1), (-1.752, -1)):
        p.cara([(x, -.165, .31), (x, .165, .31), (x, .165, .47), (x, -.165, .47)][::orden], "metal_pintado.amarillo")
    p.caja(-1.715, -1.69, -.3, .3, .98, 1.02, "plastico.negro", "f")
    for y in (-.3, .25):  # limpiaparabrisas
        p.viga((1.585, y, 1.045), (1.4, y + .3, 1.36), .014, .02, "plastico.negro")
    for x in (-1.1, -.2, .6):  # baca con escalera
        p.viga((x, -.6, 1.95), (x, .6, 1.95), .03, .03, "galvanizado", "ab")
        for y in (-.55, .55):
            p.viga((x, y, 1.87), (x, y, 1.96), .03, .03, "galvanizado")
    for y in (-.4, -.05):
        p.viga((-1.4, y, 2.0), (1.0, y, 2.0), .03, .06, "galvanizado", "ab")
    for i in range(8):
        p.viga((-1.25 + i * .3, -.4, 2.0), (-1.25 + i * .3, -.05, 2.0), .03, .03, "galvanizado")


@pieza("taxi", .22)
def taxi(p):
    m, r = "metal_pintado.negro", .325
    perfil = [(-2.2, .32, .08), *arco_rueda(p, -1.38, .4, .27, r), *arco_rueda(p, 1.42, .4, .27, r), (2.22, .3, .08), (2.27, .55, .05), (2.24, .86, .1),
              (2.0, 1.0, .12), (1.02, 1.1, .04), (.5, 1.66, .1), (.2, 1.78, .2), (-1.65, 1.76, .15), (-2.05, 1.5, .15), (-2.24, 1.05, .1), (-2.27, .6, .06)]
    c = Carroceria(p, perfil, .88, 1.04, 1.78, .14, .05, m)
    c.cruzado((.985, 1.145), (.53, 1.635), .72, .64, "goma", .006)
    c.cruzado((.97, 1.16), (.545, 1.62), .69, .61, "plastico.cristal", .01)
    c.cruzado((-1.98, 1.55), (-2.17, 1.2), .58, .64, "plastico.cristal", .01)
    c.ventanilla([(-.02, 1.09), (.84, 1.09), (.44, 1.6), (-.02, 1.64)])
    c.ventanilla([(-1.16, 1.09), (-.12, 1.09), (-.12, 1.64), (-1.12, 1.64)])
    c.ventanilla([(-1.92, 1.12), (-1.28, 1.09), (-1.24, 1.63), (-1.62, 1.61)])
    c.linea([(-.07, .36), (-.07, 1.69)])
    c.linea([(.9, 1.08), (.96, .8), (.9, .36), (-.95, .36)])
    c.linea([(-1.22, 1.69), (-1.22, .98), (-1.0, .66), (-.95, .36)])
    c.linea([(1.0, 1.055), (2.1, .93)])
    c.linea([(-2.2, .78), (2.2, .74)], .022, "galvanizado")
    for s in (-1, 1):
        for x in (.12, -.98):
            a, b = sorted((s * .88, s * .912))
            p.caja(x - .08, x + .08, a, b, .93, .965, "galvanizado")
        rueda(p, -1.38, s * .785, r, .17, n=18)
        rueda(p, 1.42, s * .785, r, .17, n=18)
        retrovisor(p, .82, s * .86, 1.1, m)
        with p.en(2.18, s * .6, .78, ry=math.pi / 2):  # faros redondos
            p.torno([(.12, 0), (.125, .08), (.11, .1)], "galvanizado", 14)
            p.torno([(.11, .095), (.08, .115), (0, .125)], "plastico.blanco", 14)
        p.caja(2.2, 2.275, min(s * .7, s * .82), max(s * .7, s * .82), .58, .64, "plastico.naranja", "a")
        a, b = sorted((s * .66, s * .82))
        p.caja(-2.285, -2.2, a, b, .72, 1.02, "plastico.rojo", "f")
        p.caja(-2.288, -2.2, a, b, .66, .72, "plastico.naranja", "f")
    p.caja(2.22, 2.262, -.42, .42, .6, .86, "galvanizado", "a")  # parrilla
    for i in range(11):
        p.caja(2.262, 2.274, -.38 + i * .072, -.345 + i * .072, .63, .83, "plastico.negro", "a")
    p.anillos([[(x, y, z) for x, y in ((2.1, -.89), (2.33, -.82), (2.36, 0), (2.33, .82), (2.1, .89))] for z in (.36, .5)], "galvanizado", True, cerrado=False)
    p.cara([(2.1, -.89, .5), (2.33, -.82, .5), (2.36, 0, .5), (2.33, .82, .5), (2.1, .89, .5)], "galvanizado")
    p.caja(-2.34, -2.15, -.86, .86, .36, .52, "galvanizado")
    p.caja(2.36, 2.366, -.26, .26, .37, .48, "plastico.blanco", "a")
    p.caja(-2.29, -2.25, -.26, .26, .8, .91, "metal_pintado.amarillo", "f")
    p.anillos([[(x, -w, z), (x, w, z)] for x, w, z in ((.38, .26, 1.745), (.36, .25, 1.89), (.2, .25, 1.91), (.16, .26, 1.78))], "plastico.negro", False, cerrado=False)
    p.cara([(.385, -.24, 1.76), (.385, .24, 1.76), (.37, .23, 1.88), (.37, -.23, 1.88)], "luz.ambar")
    for s in (-1, 1):
        q = [(.38, s * .26, 1.745), (.36, s * .25, 1.89), (.2, s * .25, 1.91), (.16, s * .26, 1.78)]
        p.cara(q if s > 0 else q[::-1], "plastico.negro", doble=True)
    for y in (-.35, .2):
        p.viga((1.0, y, 1.14), (.78, y + .35, 1.38), .014, .02, "plastico.negro")
    p.tubo([(-2.3, .5, .27), (-2.0, .5, .28)], .03, "galvanizado", 7, "a")
    p.luz(.6, 0, 1.85, AMBAR, .15)


@pieza("autobus", .3)
def autobus(p):
    m, r = "metal_pintado.rojo", .5
    perfil = [(-5.4, .4, .1), *arco_rueda(p, -2.9, .6, .32, r), *arco_rueda(p, 2.75, .6, .32, r), (5.35, .34, .1), (5.48, .7, .08), (5.47, 1.35), (5.41, 2.45), (5.375, 3.05),
              (5.2, 4.3, .22), (-5.25, 4.38, .2), (-5.46, 3.6), (-5.48, .9)]
    c = Carroceria(p, perfil, 1.255, 1.3, 4.38, .06, .11, m)
    # frente: dos lunas con marco negro
    c.cruzado((5.468, 1.38), (5.412, 2.41), 1.12, 1.1, "plastico.negro", .008)
    c.cruzado((5.465, 1.45), (5.415, 2.34), 1.06, 1.04, "plastico.cristal", .014)
    c.cruzado((5.427, 2.13), (5.418, 2.28), 1.0, 1.0, "luz.tenue", .018)
    c.cruzado((5.368, 3.1), (5.249, 3.95), 1.1, 1.06, "plastico.negro", .008)
    c.cruzado((5.36, 3.16), (5.259, 3.88), 1.05, 1.01, "plastico.cristal", .014)
    c.cruzado((5.29, 3.66), (5.267, 3.82), 1.0, .98, "luz.tenue", .018)
    c.cruzado((5.406, 2.52), (5.379, 2.98), .82, .82, "plastico.negro", .01)
    c.cruzado((5.404, 2.56), (5.381, 2.94), .78, .78, "rotulo", .014)
    c.cruzado((-5.46, 3.95), (-5.47, 3.15), 1.0, 1.0, "plastico.cristal", .012)
    c.cruzado((-5.475, 2.3), (-5.48, 1.7), .75, .75, "plastico.cristal", .012)
    # ventanas corridas con techo encendido visible tras el cristal
    for z0, z1, tramos in ((1.45, 2.4, [(-4.3, -3.3), (-3.2, -1.95), (-1.85, -.6), (-.5, .75), (.85, 2.1), (2.2, 3.45)]),
                           (3.05, 3.9, [(-5.1, -4.4), (-4.3, -3.05), (-2.95, -1.7), (-1.6, -.35), (-.25, 1.0), (1.1, 2.35), (2.45, 3.7), (3.8, 4.95)])):
        for a, b in tramos:
            c.ventanilla([(a, z0), (b, z0), (b, z1), (a, z1)], .035)
            c.costado([(a + .03, z1 - .2), (b - .03, z1 - .2), (b - .03, z1 - .05), (a + .03, z1 - .05)], "luz.tenue", .012)
            if p.fino:
                for i in range(2):  # respaldos en silueta
                    x = a + (b - a) * (.2 + .45 * i)
                    c.costado([(x, z0 + .02), (x + .3, z0 + .02), (x + .27, z0 + .36), (x + .04, z0 + .38)], "goma", .012)
    # puertas en el lado de la acera (izquierda) y hueco del conductor
    for a, b in ((3.75, 4.95), (-.45, .8)):
        c.costado([(a, .42), (b, .42), (b, 2.45), (a, 2.45)], "plastico.negro", .015, (1,))
        for q in (a + .05, (a + b) / 2 + .02):
            w = (b - a) / 2 - .07
            c.costado([(q, .5), (q + w, .5), (q + w, 2.38), (q, 2.38)], "plastico.cristal", .02, (1,))
            c.costado([(q + .03, 2.15), (q + w - .03, 2.15), (q + w - .03, 2.32), (q + .03, 2.32)], "luz.tenue", .024, (1,))
            p.tubo([(q + .1, 1.33, .95), (q + .1, 1.33, 1.5)], .018, "metal_pintado.amarillo", 5)
    c.ventanilla([(3.95, 1.4), (4.95, 1.4), (4.95, 2.35), (3.95, 2.35)], lados=(-1,))
    c.costado([(-5.3, 2.7), (5.2, 2.7), (5.2, 2.74), (-5.3, 2.74)], "metal_pintado.crema", .005)
    c.costado([(-5.3, .72), (-3.7, .72), (-3.7, .75), (-5.3, .75)], "plastico.negro", .004)
    for s in (-1, 1):
        q = [(x, s * (c.y(2.5) + .012), z) for x, z in ((1.2, 2.47), (3.2, 2.47), (3.2, 2.67), (1.2, 2.67))]
        p.cara(q if s < 0 else q[::-1], "rotulo", UNO if s < 0 else [(1, 0), (0, 0), (0, 1), (1, 1)][::-1])
        for a, b in ((-2.1, -.6), (-.5, .9), (1.0, 2.0), (3.5, 5.0), (-5.2, -3.65)):
            c.linea([(a, .45), (b, .45), (b, 1.2), (a, 1.2), (a, .45)], .012, lados=(s,))
        rueda(p, -2.9, s * 1.09, r, .28, n=20, llanta=.58)
        rueda(p, 2.75, s * 1.09, r, .28, n=20, llanta=.58)
        a, b = sorted((s * .68, s * 1.08))
        p.caja(5.4, 5.495, a, b, .78, 1.0, "plastico.negro", "a")
        for y in (.79, .97):
            with p.en(5.49, s * y, .89, ry=math.pi / 2):
                p.torno([(.08, 0), (.06, .015), (0, .02)], "luz.calida", 10)
        p.caja(5.4, 5.49, min(s * 1.1, s * 1.17), max(s * 1.1, s * 1.17), .8, .98, "plastico.naranja", "a")
        a, b = sorted((s * 1.0, s * 1.14))
        for z, color in ((.95, "luz.roja"), (1.15, "plastico.naranja"), (1.35, "plastico.rojo")):
            p.caja(-5.505, -5.4, a, b, z, z + .16, color, "f")
        p.tubo([(5.3, s * 1.2, 2.5), (5.62, s * 1.36, 2.45), (5.62, s * 1.36, 2.3)], .02, "plastico.negro", 5)
        p.caja(5.56, 5.66, s * 1.36 - .1, s * 1.36 + .1, 1.9, 2.32, "plastico.negro")
    p.caja(5.4, 5.53, -1.15, 1.15, .36, .62, "plastico.negro")
    p.caja(5.53, 5.536, -.26, .26, .44, .55, "plastico.blanco", "a")
    p.caja(-5.55, -5.4, -1.15, 1.15, .4, .62, "plastico.negro")
    p.caja(-5.556, -5.54, -.26, .26, .46, .57, "metal_pintado.amarillo", "f")
    for i in range(6):
        p.caja(-5.5, -5.47, -.8, .8, .8 + i * .1, .85 + i * .1, "plastico.negro", "f")
    for y in (-.5, .4):
        p.viga((5.5, y, 1.42), (5.47, y + .5, 2.0), .02, .025, "plastico.negro")
    p.luz(5.8, 0, .9, CALIDA, .4)
    p.luz(-5.8, 0, 1.0, ROJA, .25)
    p.luz(4.3, 1.6, 2.2, CALIDA, .35)


# ---------------------------------------------------------------- calle y carretera

@pieza("parada_bus", .16)
def parada_bus(p):
    m = "metal_pintado.gris"
    for y in (-1.9, 0, 1.9):
        p.viga((-.65, y, 0), (-.65, y, 2.4), .08, .08, m)
        p.viga((-.65, y, 2.4), (.75, y, 2.5), .06, .09, m, "b")
    p.caja(-.8, .85, -2.1, 2.1, 2.5, 2.56, m)
    p.caja(.8, .86, -2.1, 2.1, 2.42, 2.58, m)
    p.tira(-1.3, 1.3, .864, 2.44, 2.56, "rotulo", UNO)
    p.caja(-.3, .1, -1.6, 1.6, 2.47, 2.5, "luz.blanca", "t")
    for y0, y1 in ((-1.86, -.04), (.04, 1.86)):  # trasera: marco y vinilo, el vidrio va abierto
        for z in (.25, 1.15, 2.2):
            p.caja(-.67, -.63, y0, y1, z, z + .04, m, "id")
    p.caja(-.55, .6, 1.84, 1.98, .25, 2.2, m)  # mupi luminoso
    p.cara([(-.47, 1.836, .35), (.52, 1.836, .35), (.52, 1.836, 2.1), (-.47, 1.836, 2.1)], "rotulo", UNO)
    p.cara([(.52, 1.984, .35), (-.47, 1.984, .35), (-.47, 1.984, 2.1), (.52, 1.984, 2.1)], "rotulo", UNO)
    for i in range(3):
        p.caja(-.55 + i * .12, -.45 + i * .12, -1.5, 1.2, .46, .49, "madera")
    for y in (-1.2, .9):
        p.viga((-.65, y, .43), (-.2, y, .44), .05, .05, m, "b")
        p.viga((-.4, y, 0), (-.4, y, .42), .05, .05, m)
    p.tubo([(.7, -2.4, 0), (.7, -2.4, 3.0)], .035, m, 7, "b")
    with p.en(.7, -2.4, 2.75, rz=math.pi / 2):
        p.caja(-.02, .02, -.25, .25, -.2, .2, "metal_pintado.rojo")
        p.tira(-.22, .22, .022, -.17, .17, "rotulo", UNO)
        p.cara([(-.022, .22, -.17), (-.022, -.22, -.17), (-.022, -.22, .17), (-.022, .22, .17)], "rotulo", UNO)
    p.caja(-.62, -.6, -.95, -.25, 1.25, 2.1, "plastico.blanco", "a")
    p.luz(0, 0, 2.35, BLANCA, .7)
    p.luz(0, 1.5, 1.4, BLANCA, .3)


@pieza("quiosco", .4)
def quiosco(p):
    m = "metal_pintado.verde"
    p.caja(-1.0, .6, -1.4, 1.4, 0, .12, "piedra.gris", "s")
    p.pared(2.45, [(-1.2, 1.2, .95, 2.2)], m, .9, "metal_pintado.crema", x=.55, y0=-1.35, y1=1.35, z0=.12)
    p.caja(-.95, .55, -1.35, 1.35, .12, 2.45, m, "fs")
    p.tira(-1.2, 1.2, -.35, .95, 2.2, "metal_pintado.crema")
    for fila in range(3):  # revistas
        z = 1.05 + fila * .38
        p.caja(-.35, -.25, -1.18, 1.18, z - .03, z, "madera", "a")
        for i in range(9):
            y = -1.12 + i * .25
            p.cara([(-.26, y, z), (-.26, y + .21, z), (-.33, y + .21, z + .28), (-.33, y, z + .28)],
                   ("plastico.rojo", "plastico.blanco", "plastico.azul", "plastico.amarillo", "tela.rosa", "plastico.verde", "plastico.negro")[(i * 3 + fila * 2) % 7])
    p.caja(.5, .95, -1.3, 1.3, .9, .95, "madera")
    for i in range(8):
        y = -1.2 + i * .31
        p.caja(.56, .88, y, y + .24, .95, .97 + .03 * (i % 3), ("plastico.blanco", "tela.gris", "plastico.rojo", "plastico.blanco")[i % 4], "s")
    for i in range(4):
        y = -1.3 + i * .66
        p.moldura([(.55, .2), (.58, .24), (.58, .8), (.55, .84)], y, y + .6, m)
    planta = [(-.95, -1.35), (.55, -1.35), (.55, 1.35), (-.95, 1.35)]
    barrido(p, [(0, 2.4), (.12, 2.44), (.12, 2.72), (.2, 2.76), (.2, 2.82), (-.1, 3.0), (-.45, 3.2), (-.5, 3.28)], planta, m, True, "b")
    p.tira(-1.2, 1.2, .674, 2.48, 2.69, "rotulo", UNO)
    n = 9
    for i in range(n):  # toldo
        a, b = -1.35 + i * .3, -1.05 + i * .3
        mat = "tela.verde" if i % 2 else "tela.blanca"
        p.cara([(1.45, a, 2.1), (1.45, b, 2.1), (.68, b, 2.45), (.68, a, 2.45)], mat, doble=True)
        p.cara([(1.45, a, 1.95), (1.45, b, 1.95), (1.45, b, 2.1), (1.45, a, 2.1)], mat, doble=True)
    for y in (-1.3, 1.3):
        p.viga((.56, y, 1.9), (1.43, y, 2.1), .025, .025, "galvanizado")
    p.caja(-.1, .3, -.9, .9, 2.17, 2.195, "luz.calida", "t")
    p.luz(.5, 0, 2.0, CALIDA, .8)


@pieza("alcantarilla")
def alcantarilla(p):
    p.torno([(.36, 0), (.35, .008), (.31, .008), (.305, .002), (.29, .002)], "metal_pintado.negro", 20)
    p.torno([(.29, .002), (.288, .009), (0, .01)], "galvanizado.oscuro", 20)
    for i in range(2):
        r = .09 + i * .1
        p.torno([(r, .01), (r + .008, .014), (r + .022, .014), (r + .03, .01)], "galvanizado.oscuro", 12)
    for s in (-1, 1):
        p.caja(s * .24 - .025, s * .24 + .025, -.012, .012, .009, .0145, "plastico.negro", "s")


@pieza("valla_calle")
def valla_calle(p):
    m = "metal_pintado.blanco"
    for y in (-.96, .96):
        p.tubo([(0, y, 0), (0, y, .84)], .038, m, 8, "b")
        p.torno([(.075, 0), (.075, .015), (.04, .03)], m, 8, 0, y)
    for z in (.8, .52, .24):
        p.tubo([(0, -1.0, z), (0, 1.0, z)], .026 if z < .8 else .034, m, 8, "ab")
    for i in range(4):
        y = -.72 + i * .48
        p.viga((0, y, .24), (0, y, .8), .02, .03, m)
    for y in (-.96, .96):
        p.torno([(.04, .66), (.04, .72)], "plastico.naranja", 8, 0, y)


@pieza("verja_londres")
def verja_londres(p):
    p.caja(-.13, .13, -1.0, 1.0, 0, .3, "piedra", "s")
    p.moldura([(.13, .27), (.16, .29), (.16, .35), (0, .39), (-.16, .35), (-.16, .29), (-.13, .27)], -1.0, 1.0, "piedra")
    verja(p, (0, -.93), (0, .93), .37, 1.15, .155)


PERFIL_JERSEY = [(.3, 0), (.3, .08), (.13, .33), (.09, .81), (-.09, .81), (-.13, .33), (-.3, .08), (-.3, 0)]


@pieza("barrera_hormigon")
def barrera_hormigon(p):
    p.moldura(PERFIL_JERSEY, -.995, .995, "hormigon")
    for s in (-1, 1):
        for y in (-.6, .6):
            p.caja(min(s * .28, s * .302), max(s * .28, s * .302), y - .15, y + .15, .0, .075, "plastico.negro")
    p.caja(.09, .115, -.05, .05, .6, .7, "plastico.naranja", "a")
    p.caja(-.115, -.09, -.05, .05, .6, .7, "plastico.naranja", "f")
    p.caja(-.03, .03, -1.0, 1.0, .5, .56, "galvanizado")


@pieza("quitamiedos")
def quitamiedos(p):
    onda = [(.09, .44), (.04, .47), (.04, .52), (.1, .56), (.1, .61), (.05, .645), (.05, .675), (.1, .71), (.1, .76), (.04, .8), (.04, .84), (.09, .87)]
    q = [(x + .06, z - .1) for x, z in onda]
    p.moldura(q, -2.0, 2.0, "galvanizado", False)
    p.moldura([(x - .008, z) for x, z in q[::-1]], -2.0, 2.0, "galvanizado", False)
    for y in (-1.0, 1.0):
        p.caja(-.07, .05, y - .06, y - .045, 0, .8, "galvanizado", "s")
        p.caja(-.07, .05, y + .045, y + .06, 0, .8, "galvanizado", "s")
        p.caja(-.01, 0, y - .045, y + .045, 0, .8, "galvanizado", "s")
        p.caja(.04, .115, y - .05, y + .05, .42, .72, "galvanizado")
        p.torno([(.018, 0), (.012, .012), (0, .013)], "galvanizado", 5, .13, y, .55)
    p.caja(.11, .135, -.05, .05, .535, .575, "luz.ambar", "a")


def celosia(p, a, b, ancho, alto, tramos, g, mat, fina=.6):
    """Viga de celosía de cuatro cordones entre dos puntos."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = d.cross(Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((1, 0, 0))).normalized() * ancho / 2
    v = u.cross(d).normalized() * alto / 2
    esquinas = [u + v, v - u, -u - v, u - v]
    if not p.fino:
        tramos = max(2, tramos // 3)
    for e in esquinas:
        p.viga(a + e, b + e, g, g, mat, "ab")
    for i in range(tramos):
        q, r = a.lerp(b, i / tramos), a.lerp(b, (i + 1) / tramos)
        for k in range(4):
            e, f = esquinas[k], esquinas[(k + 1) % 4]
            if i % 2:
                e, f = f, e
            p.viga(q + e, r + f, g * fina, g * fina, mat)
            if p.fino:
                p.viga(q + e, q + f, g * fina, g * fina, mat)


@pieza("portico_autopista", .14, luz_libre=15.0)
def portico_autopista(p):
    m = "galvanizado"
    for s in (-1, 1):
        p.caja(-.6, .6, s * 8.3 - .5, s * 8.3 + .5, 0, .7, "hormigon", "s")
        for x in (-.35, .35):
            p.viga((x, s * 8.3, .7), (x, s * 8.3, 8.0), .22, .22, m, "b")
        for i in range(6):
            q = 1 if i % 2 else -1
            p.viga((-.35 * q, s * 8.3, .9 + i * 1.15), (.35 * q, s * 8.3, 2.05 + i * 1.15), .08, .08, m)
    celosia(p, (0, -8.6, 7.4), (0, 8.6, 7.4), .8, 1.1, 14, .11, m)
    p.caja(-.35, .75, -7.6, 7.6, 6.72, 6.77, "galvanizado")
    for y0, y1 in ((-7.0, -.7), (.5, 6.6)):  # paneles
        p.caja(.55, .68, y0, y1, 6.9, 9.5, "metal_pintado.verde")
        p.tira(y0 + .1, y1 - .1, .685, 7.0, 9.4, "rotulo", UNO)
        for i in range(4):
            y = y0 + .6 + i * (y1 - y0 - 1.2) / 3
            p.viga((.5, y, 6.8), (.5, y, 9.4), .08, .08, m)
            p.viga((.7, y, 6.75), (1.5, y, 6.65), .05, .05, m)
            p.caja(1.35, 1.6, y - .3, y + .3, 6.62, 6.74, "metal_pintado.negro", "t")
            p.caja(1.37, 1.58, y - .27, y + .27, 6.74, 6.75, "luz.blanca", "s")
        p.luz(1.6, (y0 + y1) / 2, 7.8, BLANCA, .8)
    barandilla(p, [(.75, -7.6), (.75, -7.1)], 6.77, 1.0)


# ---------------------------------------------------------------- puerto: contenedores y grúa

def contenedor_de(p, largo, mat):
    a, h, b = largo / 2, 2.6, 1.22
    for x in (-a + .08, a - .08):  # postes con cantoneras
        for y in (-b + .06, b - .06):
            p.caja(x - .08, x + .08, y - .06, y + .06, .1, h - .1, mat, "st")
            for z in (0, h - .12):
                p.caja(x - .089, x + .089, y - .068, y + .068, z, z + .12, mat)
    for s in (-1, 1):
        y = s * (b - .04)
        p.caja(-a + .16, a - .16, min(y - s * .06, y + s * .035), max(y - s * .06, y + s * .035), .02, .17, mat, "id")
        p.caja(-a + .16, a - .16, min(y - s * .04, y + s * .03), max(y - s * .04, y + s * .03), h - .08, h - .01, mat, "id")
        with p.en(0, s * (b - .055), 0, rz=s * math.pi / 2):
            chapa(p, -a + .16, a - .16, .17, h - .08, 0, mat, .28 if p.fino else 1.0, .045)
        if largo > 8:
            for y0 in (-1.0, 1.0):  # huecos de carretilla
                p.caja(y0 - .18, y0 + .18, min(s * (b - .02), s * (b + .001)), max(s * (b - .02), s * (b + .001)), .03, .14, "plastico.negro", "")
    p.cara([(-a + .02, -b + .01, h - .02), (a - .02, -b + .01, h - .02), (a - .02, b - .01, h - .02), (-a + .02, b - .01, h - .02)], mat)
    if p.fino:
        for i in range(round(largo / .6)):
            x = -a + .4 + i * (largo - .8) / round(largo / .6 - 1)
            p.caja(x - .1, x + .1, -b + .1, b - .1, h - .02, h - .005, mat, "s")
    with p.en(-a + .06, 0, 0, rz=math.pi):  # testero ciego
        chapa(p, -b + .12, b - .12, .17, h - .1, 0, mat, .28, .045)
        p.caja(0, .06, -b + .12, b - .12, .02, .17, mat, "a")
        p.caja(0, .06, -b + .12, b - .12, h - .12, h, mat, "a")
    x = a - .06
    p.caja(x - .05, x + .05, -b + .12, b - .12, .02, .15, mat, "a")
    p.caja(x - .05, x + .05, -b + .12, b - .12, h - .13, h, mat, "a")
    for s in (-1, 1):  # puertas
        y0, y1 = sorted((s * .01, s * (b - .12)))
        p.tira(y0, y1, x, .15, h - .13, mat)
        for i in range(4):
            z = .24 + i * .57
            p.moldura([(x, z), (x + .025, z + .05), (x + .025, z + .42), (x, z + .47)], y0 + .05, y1 - .05, mat)
        for q in (.25, .8):  # barras de cierre
            y = s * q
            p.tubo([(x + .055, y, .1), (x + .055, y, h - .06)], .02, "galvanizado", 6)
            for z in (.2, .9, 1.7, 2.35):
                p.caja(x + .02, x + .075, y - .045, y + .045, z, z + .05, "galvanizado", "a")
            p.viga((x + .075, y, 1.12), (x + .08, y + s * .3, 1.1), .02, .035, "galvanizado", "ab")
        for z in (.35, 1.0, 1.65, 2.2):
            p.caja(x, x + .05, min(s * (b - .15), s * (b - .06)), max(s * (b - .15), s * (b - .06)), z, z + .1, mat, "a")
        p.caja(x - .01, x + .012, y0, y0 + .02, .15, h - .13, "goma", "a")
    p.caja(x + .026, x + .03, .35, .72, 1.9, 2.25, "plastico.blanco", "a")


@pieza("contenedor", .19)
def contenedor(p):
    contenedor_de(p, 12.2, "chapa_ondulada.roja")


@pieza("contenedor_corto", .19)
def contenedor_corto(p):
    contenedor_de(p, 6.06, "chapa_ondulada.azul")


@pieza("grua_portico", .9, luz_libre=42.0)
def grua_portico(p):
    m, g = "metal_pintado.naranja", "galvanizado"
    for s in (-1, 1):
        y = s * 22.0
        for x in (-8, 8):  # patas y bogies
            p.anillos([[(x + a, y + b, z) for a, b in ((-w, -w * .8), (w, -w * .8), (w, w * .8), (-w, w * .8))] for z, w in ((3.2, .75), (20, .7), (36, .6))], m, False)
            p.caja(x - 2.2, x + 2.2, y - .45, y + .45, 1.5, 2.3, m)
            p.caja(x - .5, x + .5, y - .5, y + .5, 2.3, 3.2, m)
            for k in (-1.3, 1.3):
                p.caja(x + k - .8, x + k + .8, y - .35, y + .35, .7, 1.5, "metal_pintado.amarillo")
                for q in (-.45, .45):
                    with p.en(x + k + q, y, .38, rx=math.pi / 2):
                        p.torno([(0, -.16), (.38, -.16), (.38, .16), (0, .16)], g, 12)
        p.caja(-8, 8, y - .5, y + .5, 5.2, 6.8, m)  # travesaños
        p.caja(-8, 8, y - .45, y + .45, 34.6, 36, m)
        p.viga((-7.6, y, 7), (0, y, 20), .5, .5, m)
        p.viga((7.6, y, 7), (0, y, 20), .5, .5, m)
        p.viga((-7.6, y, 34.5), (0, y, 20), .5, .5, m)
        p.viga((7.6, y, 34.5), (0, y, 20), .5, .5, m)
        for x in (-8, 8):
            p.torno([(.12, 0), (.12, .2), (0, .25)], "luz.roja", 6, x, y, 36.1)
            p.luz(x, y, 36.5, ROJA, .5)
        barandilla(p, [(-7.4, y + .5), (7.4, y + .5)], 6.8, 1.0, "metal_pintado.amarillo", 2.4)
    for x in (-8, 8):  # vigas entre las dos filas de patas, a 14 m de altura libre
        p.caja(x - .5, x + .5, -22, 22, 14.2, 15.8, m)
        p.viga((x, -21.5, 16), (x, 21.5, 34.5), .35, .35, m)
    for x in (-3.2, 3.2):  # pluma doble sobre el agua (+Y)
        p.caja(x - .45, x + .45, -36, 62, 36, 38, m)
        p.viga((x, -8, 58), (x, -22, 36), .7, .7, m)
        p.viga((x, -8, 58), (x, 22, 36), .7, .7, m)
        for y in (-34, 30, 58):  # tirantes
            p.viga((x, -8, 57.6), (x, y, 38), .22, .22, m)
    for i in range(13):
        y = -34 + i * 7.8
        p.viga((-3.2, y, 37), (3.2, y, 37), .3, .5, m)
        if p.fino and i < 12:
            p.viga((-3.0, y, 37.6), (3.0, y + 7.8, 37.6), .15, .15, m)
    p.caja(-3.9, 3.9, -8.8, -7.2, 57, 58.4, m)
    p.torno([(.14, 0), (.14, .25), (0, .3)], "luz.roja", 6, 0, -8, 58.4)
    p.luz(0, -8, 59, ROJA, .7)
    p.caja(-3.0, 3.0, -33, -22, 38.2, 42.6, "metal_pintado.blanco")  # sala de máquinas
    for i in range(6):
        p.caja(3.0, 3.06, -32 + i * 1.7, -30.8 + i * 1.7, 39.4, 41.4, g, "a")
    barandilla(p, [(3.75, -36), (3.75, 60)], 38, 1.1, "metal_pintado.amarillo", 6)
    barandilla(p, [(-3.75, 60), (-3.75, -36)], 38, 1.1, "metal_pintado.amarillo", 6)
    p.caja(-3.4, 3.4, 26, 31, 35.0, 35.9, g)  # carro y cabina
    p.caja(1.0, 3.2, 31, 33.4, 32.4, 34.9, "metal_pintado.blanco", "")
    p.caja(1.1, 3.1, 33.4, 33.45, 32.7, 34.5, "plastico.cristal")
    p.caja(3.2, 3.24, 31.3, 33.2, 32.9, 34.5, "plastico.cristal", "a")
    for x in (-1.0, 1.0):
        for y in (27, 30):
            p.viga((x, y, 35), (x * .9, y, 22.6), .06, .06, "plastico.negro")
    p.caja(-1.25, 1.25, 26.6, 30.4, 22.0, 22.6, "metal_pintado.amarillo")
    p.caja(-6.1, 6.1, 27.3, 27.6, 21.6, 22.0, "metal_pintado.amarillo")
    p.caja(-6.1, 6.1, 29.4, 29.7, 21.6, 22.0, "metal_pintado.amarillo")
    for z in range(8):  # escalera en zigzag por una pata
        s = 1 if z % 2 else -1
        p.viga((-8 + s * 1.2, -23.1, 3.2 + z * 4), (-8 - s * 1.2, -23.1, 7.2 + z * 4), .7, .12, g)
        p.viga((-8 + s * 1.2, -23.5, 4.2 + z * 4), (-8 - s * 1.2, -23.5, 8.2 + z * 4), .06, .06, "metal_pintado.amarillo")
        p.caja(-8 - s * 1.2 - .5, -8 - s * 1.2 + .5, -23.6, -22.5, 7.1 + z * 4, 7.2 + z * 4, g)
    for x, y, z in ((-8, -14, 14.1), (-8, 0, 14.1), (-8, 14, 14.1), (8, -14, 14.1), (8, 0, 14.1), (8, 14, 14.1), (0, 45, 35.9), (0, -10, 35.9)):
        p.caja(x - .4, x + .4, y - .6, y + .6, z - .25, z, "metal_pintado.negro", "s")
        p.caja(x - .34, x + .34, y - .54, y + .54, z - .27, z - .25, "luz.blanca", "t")
        p.luz(x, y, z - .6, BLANCA, 3.0)


# ---------------------------------------------------------------- monumentos

def cuadrado(g):
    return [(-g, -g), (g, -g), (g, g), (-g, g)]


def ojival(p, y, w, z0, z1, x, prof, vidrio, marco="piedra", n=4):
    """Ventana apuntada sobrepuesta: vidrio en x, cerco saliente de `prof` y tracería."""
    if not p.fino:
        p.cara([(x + .03, y - w, z0), (x + .03, y + w, z0), (x + .03, y + w, z1 - w), (x + .03, y, z1), (x + .03, y - w, z1 - w)], vidrio)
        return
    arranque = z1 - w * 1.5
    lado = [(w * (1 - (i / n) ** 1.7), arranque + (z1 - arranque) * math.sin(i / n * math.pi / 2)) for i in range(n + 1)]
    contorno = [(-w, z0), (w, z0), *lado, *((-a, b) for a, b in lado[-2::-1])]
    p.cara([(x + .02, y + a, b) for a, b in contorno], vidrio)
    k = 1 + .16 / w
    fuera = [(a * k, z0 - .1 if b == z0 else b + (.2 if b > arranque else 0)) for a, b in contorno]
    cerco = [[(x, y + a, b) for a, b in fuera], [(x + prof, y + a, b) for a, b in fuera], [(x + prof, y + a, b) for a, b in contorno],
             [(x + .02, y + a, b) for a, b in contorno]]
    p.anillos(cerco if w > .5 else [[(x, y + a, b) for a, b in fuera], cerco[2], cerco[3]], marco, False)
    if w > .7:
        p.caja(x + .02, x + prof * .8, y - .06, y + .06, z0, z1 - .1, marco, "ast")
        for z in (z0 + (arranque - z0) * .5, arranque):
            p.caja(x + .02, x + prof * .7, y - w, y + w, z - .06, z + .06, marco, "aid")


def pinaculo(p, x, y, z, g, alto, mat="piedra", punta="pizarra"):
    q = math.pi / 4
    p.caja(x - g, x + g, y - g, y + g, z, z + alto * .35, mat, "s")
    p.torno([(g * 1.75, alto * .33), (g * 1.75, alto * .38), (g * 1.25, alto * .41)], mat, 4, x, y, z, q, False)
    p.torno([(g * 1.25, alto * .41), (.02, alto)], punta, 4, x, y, z, q, False)
    p.torno([(.02, alto * .95), (g * .35, alto * .98), (0, alto * 1.04)], "laton", 5, x, y, z)


@pieza("torre_reloj", .75)
def torre_reloj(p):
    g, m, r = 4.6, "piedra", math.sqrt(2)
    p.prisma(cuadrado(g + .5), 0, 1.4, m)
    p.prisma(cuadrado(g), 1.4, 36, m, "")
    for z, v in ((8.6, .45), (15.4, .35), (22.2, .35), (29.0, .35), (35.0, .6)) if p.fino else ((8.6, .45), (35.0, .6)):
        barrido(p, [(0, z), (v, z + .25), (v, z + .55), (0, z + .9)], cuadrado(g), m, True)
    k = g + .55
    for lado in range(4):
        with p.en(rz=lado * math.pi / 2):
            for z0, z1, e in ((0, 9, .95), (9, 22.6, .75), (22.6, 36, .6)):  # contrafuerte de la esquina
                p.caja(g - .5, g + e, g - .5, g + e, z0, z1, m, "s")
            if p.fino:
                for y in (-3.5, -1.75, 0, 1.75, 3.5):
                    p.caja(g, g + .22, y - .16, y + .16, 9.4, 35.0, m, "ast")
                for y in (-2.62, -.88, .88, 2.62):  # friso de arquillos bajo el reloj
                    p.caja(g, g + .3, y - .6, y + .6, 34.2, 34.7, m, "a")
            for i, z in enumerate((9.8, 16.6, 23.4, 30.0)):
                for y in (-2.62, -.88, .88, 2.62) if p.fino else (-1.75, 1.75):
                    ojival(p, y, .42 if p.fino else .8, z, z + (5.0 if i < 3 else 4.0), g, .2, "ventana" if (i + lado) % 3 == 0 else "plastico.cristal", n=3)
            ojival(p, 0, 1.3, 1.4, 7.6, g, .5, "madera.oscura")
            with p.en(z=36):  # cuerpo del reloj, algo volado
                p.pared(10.4, [], m, x=k, y0=-k, y1=k)
                if p.fino:
                    for a, b, c, d in ((-4.1, 4.1, .9, 1.2), (-4.1, 4.1, 9.1, 9.4), (-4.1, -3.8, 1.2, 9.1), (3.8, 4.1, 1.2, 9.1)):
                        p.caja(k, k + .3, a, b, c, d, "laton", "a")
                with p.en(k + .02, 0, 5.15, ry=math.pi / 2):
                    n = 28 if p.fino else 24
                    p.torno([(3.75, 0), (3.75, .26), (3.4, .26), (3.4, .1)], "laton", n)
                    p.torno([(3.41, .1), (0, .101)], "luz.calida", n)
                    if p.fino:
                        p.torno([(2.75, .11), (2.75, .15), (2.65, .15), (2.65, .11)], "metal_pintado.negro", 24)
                        for i in range(12):
                            t = i * math.pi / 6
                            p.viga((2.8 * math.cos(t), 2.8 * math.sin(t), .13), (3.36 * math.cos(t), 3.36 * math.sin(t), .13), .16 if i % 3 else .32, .05, "metal_pintado.negro")
                    p.torno([(.32, .12), (.25, .34), (0, .36)], "metal_pintado.negro", 10)
                    antes, p.umbral = p.umbral, 0
                    for largo, ancho, t in ((3.1, .2, -2.62), (2.05, .34, -1.31)):
                        c, s = math.cos(t), math.sin(t)
                        p.anillos([[(e * c - h * s, e * s + h * c, .27) for e, h in ((-.7, -ancho * .6), (largo * .75, -ancho * .5), (largo, 0), (largo * .75, ancho * .5), (-.7, ancho * .6))]], "metal_pintado.negro", False, "b")
                    p.umbral = antes
                p.luz(k + 2.5, 0, 5.15, CALIDA, 3.0)
                for y in (-3.95, 3.95) if p.fino else ():
                    for z in (1.6, 8.7):
                        p.caja(k + .3, k + .42, y - .35, y + .35, z - .35, z + .35, "laton", "a")
            with p.en(z=46.8):  # campanario abierto con luz dentro
                p.tira(-3.7, 3.7, 3.2, 0, 4.2, "luz.tenue")
                p.caja(4.05, 4.25, -4.1, 4.1, 0, .9, m, "as")
                for i in range(6):
                    y = -3.75 + i * 1.5
                    p.caja(3.7, 4.2, y - .22, y + .22, 0, 4.2, m, "st")
                for i in range(5) if p.fino else ():
                    y = -3.0 + i * 1.5
                    p.cara([(4.1, y - .53, 4.2), (4.1, y - .53, 3.2), (4.1, y - .3, 3.8), (4.1, y, 4.1), (4.1, y + .3, 3.8), (4.1, y + .53, 3.2), (4.1, y + .53, 4.2)], m)
                p.luz(4.8, 0, 2.0, CALIDA, 1.0)
            for z, x, e in ((52.4, 3.6, 1.0), (54.6, 2.6, .7)) if p.fino else ():  # buhardillas de la aguja
                p.pared(z + 1.0 * e, [], m, x=x, y0=-.45 * e, y1=.45 * e, z0=z - .3)
                p.cara([(x + .02, -.28 * e, z), (x + .02, .28 * e, z), (x + .02, .28 * e, z + .8 * e), (x + .02, -.28 * e, z + .8 * e)], "luz.calida")
                p.cara([(x + .05, -.55 * e, z + .95 * e), (x + .05, .55 * e, z + .95 * e), (x + .05, 0, z + 1.85 * e)], m)
                for s in (-1, 1):
                    q = [(x + .15, s * .6 * e, z + .9 * e), (x + .15, 0, z + 1.9 * e), (x - 1.6 * e, 0, z + 1.9 * e), (x - 1.2 * e, s * .6 * e, z + .9 * e)]
                    p.cara(q if s > 0 else q[::-1], "pizarra")
                    q = [(x, s * .45 * e, z - .3), (x - 1.2, s * .45 * e, z - .3), (x - 1.2, s * .45 * e, z + 1.0 * e), (x, s * .45 * e, z + 1.0 * e)]
                    p.cara(q if s < 0 else q[::-1], m)
            pinaculo(p, g + .35, g + .35, 46.2, .45, 6.2)
    barrido(p, [(-.4, 35.6), (.55, 36), (.55, 36.01)], cuadrado(g), m, True)
    barrido(p, [(0, 46.2), (.4, 46.35), (.4, 46.8), (-1.2, 46.81)], cuadrado(k), m, True)
    barrido(p, [(-.8, 50.9), (.5, 51.1), (.5, 51.5), (0, 51.6)], cuadrado(4.2), m, True)
    q = math.pi / 4
    p.torno([(4.2 * r, 51.55), (3.1 * r, 53.4), (2.2 * r, 55.4), (1.5 * r, 56.2)], "pizarra", 4 if p.fino else 8, giro=q, suave=False)
    p.torno([(1.5 * r, 56.2), (1.65 * r, 56.3), (1.65 * r, 56.6), (1.2 * r, 56.7), (.6 * r, 58.2), (.12, 60.4)], "pizarra", 4 if p.fino else 8, giro=q, suave=False)
    p.torno([(.1, 60.3), (.3, 60.6), (.1, 60.9), (.04, 61.8), (0, 62)], "laton", 8)
    for i in range(4):  # aristas de latón
        a = q + i * math.pi / 2
        for (r0, z0), (r1, z1) in (((4.2, 51.6), (3.1, 53.45)), ((3.1, 53.45), (2.2, 55.45)), ((1.2, 56.75), (.1, 60.3))):
            p.viga((r0 * r * math.cos(a), r0 * r * math.sin(a), z0), (r1 * r * math.cos(a), r1 * r * math.sin(a), z1), .16, .16, "laton")


@pieza("noria", .3)
def noria(p):
    m, r, eje, n = "metal_pintado.blanco", 42.0, 46.0, 32
    s = math.tau / n

    def q(x, rr, t):
        return (x, rr * math.cos(t), eje + rr * math.sin(t))

    lados = 5 if p.fino else 3
    for x in (-1.7, 1.7):  # aro doble
        p.anillos([[q(x + a, r - 1.0 + b, -i * s) for a, b in ((.24, -.24), (.24, .24), (-.24, .24), (-.24, -.24))] for i in range(n + 1)], m, False)
    p.anillos([[q(.28 * math.cos(u), r - 3.8 + .28 * math.sin(u), -i * s) for u in (k * math.tau / lados for k in range(lados))] for i in range(n + 1)], m, True)
    for i in range(n):
        a, b = i * s, (i + .5) * s
        if p.fino:
            p.viga(q(-1.7, r - 1, a), q(1.7, r - 1, a), .2, .2, m)
            for x in (-1.7, 1.7):
                p.viga(q(x, r - 1, a), q(0, r - 3.8, b), .14, .14, m)
                p.viga(q(x, r - 1, a + s), q(0, r - 3.8, b), .14, .14, m)
            p.viga(q(-1.9 if i % 2 else 1.9, 1.7, a + .06), q(0, r - 3.8, b), .08, .08, "galvanizado")
        if p.fino or i % 2:
            p.viga(q(1.9 if i % 4 > 1 else -1.9, 1.7, a), q(0, r - 3.8, a), .1 if p.fino else .3, .1, "galvanizado")
        for x in (-1.96, 1.96):  # luces del aro, a las dos caras
            u, v, w, z = q(x, r - .8, a + .02), q(x, r - 1.2, a + .02), q(x, r - 1.2, a + s - .02), q(x, r - .8, a + s - .02)
            p.cara([v, w, z, u] if x < 0 else [v, u, z, w], "luz.rosa")
        cx, cy, cz = q(0, r + .55, a)  # cápsulas por fuera del aro, siempre a plomo
        if p.fino:
            with p.en(cx, cy, cz, ry=math.pi / 2):
                p.torno([(0, -2.6), (1.0, -2.0), (1.4, -.6), (1.4, .6), (1.0, 2.0), (0, 2.6)], "plastico.cristal", 7)
            for x in (0,):
                p.anillos([[(cx + x + e, cy + 1.42 * math.cos(u), cz + 1.42 * math.sin(u)) for e in (.1, -.1)] for u in (k * math.tau / 8 for k in range(9))], m, cerrado=False)
            p.caja(cx - 1.5, cx + 1.5, cy - .7, cy + .7, cz - 1.45, cz - 1.2, m)
            for y in (-1.36, 1.36):
                p.caja(cx - 1.0, cx + 1.0, cy + min(y, y * .97), cy + max(y, y * .97), cz + .3, cz + .55, "luz.calida", "stafi" if y > 0 else "stafd")
        elif i % 2 == 0:
            with p.en(cx, cy, cz, ry=math.pi / 2):
                p.torno([(0, -2.6), (1.4, -1.0), (1.4, 1.0), (0, 2.6)], "plastico.cristal", 12)
    with p.en(z=eje, ry=math.pi / 2):
        p.torno([(0, -5.5), (1.2, -5.5), (1.2, -2.4), (2.1, -2.2), (2.1, -1.4), (1.3, -1.2), (1.3, 1.2), (2.1, 1.4), (2.1, 2.2), (1.2, 2.4), (1.2, 5.5), (0, 5.5)], m, 16)
    for x in (-5.0, 5.0):  # patas en A a cada lado del eje
        for y in (-19, 19):
            p.tubo([(x * 2.1, y, 0), (x * 1.55, y * .5, eje * .5), (x, y * .04, eje)], [1.0, 1.15, .7], m, 12)
            p.prisma([(x * 2.1 + a * 2.4, y + b * 2.4) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 0, 1.6, "hormigon")
        p.tubo([(x * 1.8, -13.5, 13), (x * 1.8, 13.5, 13)], .4, m, 10)
    p.caja(-5, 5, -26, 26, 1.4, 2.0, "hormigon.oscuro")  # embarcadero
    for x in (-5, 5):
        for i in range(7):
            p.caja(x * .8 - .4, x * .8 + .4, -24.4 + i * 8, -23.6 + i * 8, 0, 1.4, "hormigon", "st")
        p.caja(min(x, x * 1.01), max(x, x * 1.01), -26, 26, 1.55, 1.8, "luz.rosa")
        if p.fino:
            barandilla(p, [(x * .97, -25.8), (x * .97, 25.8)], 2.0, 1.1, m, 5)
    for i in range(8):
        a = i * math.tau / 8
        p.luz(*q(0, r, a), (1, .12, .5), 2.0)


@pieza("torre_puente", .6, luz_libre=15.0)
def torre_puente(p):
    m, q, media, fondo = "piedra", "piedra.gris", 12.2, 5.0
    fino, oct8 = p.fino, math.pi / 8
    for lado in range(2):
        with p.en(rz=lado * math.pi):
            x = fondo
            p.arco(-media, media, 0, 5.2, 14.4, 0, 7.6, m, x, fondo, 16 if fino else 8, q)  # arco de paso
            n = 15
            for i in range(n) if fino else ():
                a, b = math.pi * (i + .06) / n, math.pi * (i + .94) / n
                w = [(-r * math.cos(t), 5.2 + r * math.sin(t)) for r, t in ((7.6, b), (7.6, a), (8.7, a), (8.7, b))]
                p.anillos([[(x, *e) for e in w[::-1]], [(x + .28, *e) for e in w[::-1]]], q, False, "b")
            for i in range(8) if fino else ():  # sillares del arranque
                for y in (-9.1, 9.1):
                    p.caja(x, x + .14, y - (.8 if i % 2 else 1.1), y + (1.1 if i % 2 else .8), .1 + i * .64, .68 + i * .64, q, "a")
            p.pared(31.5, [], m, x=x, y0=-media, y1=media, z0=14.4)
            for y in (-6.6, -3.3, 0, 3.3, 6.6):
                ojival(p, y, .95, 16.4, 20.6, x, .4, "ventana", q)
            for y in (-7.0, 7.0):
                ojival(p, y, 1.15, 22.8, 28.6, x, .45, "ventana", q)
            ojival(p, 0, 2.5, 22.8, 30.2, x, .6, "ventana", q)
            for y in (-1.25, 1.25) if fino else ():
                p.caja(x, x + .5, y - .1, y + .1, 22.8, 28.4, q, "ast")
            for y in (-4.7, 4.7):
                p.caja(x, x + .35, y - .45, y + .45, 14.6, 31.5, q, "ast")
            for i in range(12) if fino else ():  # celosía azul sobre el arco
                a = -9.6 + i * 1.6
                p.viga((x + .75, a, 14.3), (x + .75, a + .8, 15.4), .1, .1, "metal_pintado.verdeagua")
                p.viga((x + .75, a + .8, 15.4), (x + .75, a + 1.6, 14.3), .1, .1, "metal_pintado.verdeagua")
            for z in (14.05, 15.4):
                p.caja(x + (.4 if z < 15 else .62), x + .9, -9.8, 9.8, z, z + .25, "metal_pintado.blanco", "")
            p.cara([(x + .1, -3.6, 31.4), (x + .1, 3.6, 31.4), (x + .1, 0, 38.0)], m)  # gablete central
            for s in (-1, 1):
                c = [(x + .35, s * 3.9, 31.2), (x + .35, 0, 38.3), (0, 0, 38.3), (0, s * 3.9, 31.2)]
                p.cara(c if s > 0 else c[::-1], "pizarra")
                p.viga((x + .3, s * 3.9, 31.2), (x + .3, 0, 38.4), .35, .4, q, "ab")
            ojival(p, 0, .9, 32.4, 35.8, x + .1, .3, "luz.calida", q)
            p.torno([(.12, 38.2), (.35, 38.7), (.1, 39.1), (.05, 40.2), (0, 40.3)], "laton", 6, x + .2, 0)
            p.luz(x + 3, 0, 12, CALIDA, 2.5)
            p.luz(x + 2.5, 0, 33.5, CALIDA, 1.0)
            for y in (-10.5, 10.5):
                p.luz(x + 3.2, y, 1.5, CALIDA, 2.0)
        with p.en(rz=math.pi / 2 + lado * math.pi):  # costados
            x = media
            p.pared(31.5, [], m, x=x, y0=-fondo, y1=fondo)
            for y in (-2.2, 0, 2.2):
                ojival(p, y, .6, 16.4, 20.6, x, .35, "ventana", q)
            for y in (-1.3, 1.3) if fino else ():
                ojival(p, y, .5, 8.0, 12.4, x, .35, "plastico.cristal", q)
            for y in (-3.0, 3.0):  # arranque de las pasarelas de acero
                celosia(p, (x + .2, y, 24.5), (x + 5.5, y, 24.5), 1.4, 3.0, 2, .22, "metal_pintado.verdeagua")
            p.caja(x, x + 5.5, -3.8, 3.8, 22.75, 22.95, "metal_pintado.blanco", "a")
            p.caja(x, x + 5.5, -3.8, 3.8, 26.1, 26.3, "metal_pintado.blanco", "a")
    rect = [(-fondo, -media), (fondo, -media), (fondo, media), (-fondo, media)]
    for z, v in ((14.45, .3), (21.2, .35), (31.0, .7)):
        barrido(p, [(0, z), (v, z + .3), (v, z + .65), (0, z + 1.0)], rect, q, True)
    for i in range(17) if fino else ():  # almenas
        y = -media + .7 + i * 1.42
        for x in (-fondo - .45, fondo + .45):
            if abs(y) > 4:
                p.caja(x - .2, x + .2, y - .4, y + .4, 31.6, 32.6, q, "s")
    barrido(p, [(.2, 31.6), (-1.4, 35.2), (-2.9, 39.4), (-3.4, 40.4), (-3.2, 40.5), (-3.2, 40.9), (-4.6, 41.2)], rect, "pizarra", True)
    for i in range(9):
        p.torno([(.05, 40.9), (.05, 41.8), (.13, 41.95), (0, 42.2)], "laton", 5, 0, -8 + i * 2)
    fuste = [(2.3, 0), (2.3, 2.0), (1.95, 2.6), (1.95, 14.0), (2.25, 14.4), (2.25, 15.0), (1.85, 15.4), (1.85, 21.2), (2.1, 21.6), (2.1, 22.0), (1.8, 22.4),
            (1.8, 31.0), (2.35, 31.6), (2.35, 32.4), (1.9, 32.6), (1.9, 35.6), (2.25, 36.0), (2.25, 36.5)]
    fuste = fuste if fino else [(2.0, 0), (1.9, 31.0), (2.3, 31.6), (2.3, 36.5)]
    for sx in (-1, 1):  # torreones octogonales
        for sy in (-1, 1):
            with p.en(sx * fondo, sy * media):
                p.torno(fuste, m, 8 if fino else 12, giro=oct8, suave=False)
                p.torno([(2.2, 36.5), (1.15, 40.0), (.12, 44.4)], "pizarra", 8 if fino else 12, giro=oct8, suave=False)
                p.torno([(.1, 44.2), (.35, 44.6), (.1, 44.9), (.04, 45.9), (0, 46)], "laton", 6)
                for k in range(8):
                    t, c = k * math.pi / 4, math.cos(oct8)
                    if math.cos(t) * sx + math.sin(t) * sy < .3:
                        continue
                    with p.en(rz=t):
                        p.tira(-.26, .26, 1.9 * c + .03, 33.2, 35.2, "luz.calida")
                        if fino:
                            p.tira(-.2, .2, 1.8 * c + .03, 24.0, 28.5, "plastico.cristal")
                            p.tira(-.2, .2, 1.95 * c + .03, 5.0, 11.5, "plastico.cristal")
                            p.caja(1.95 * c, 1.95 * c + .1, -.45, .45, 12.0, 12.3, q, "a")


# ---------------------------------------------------------------- pueblo de montaña y santuario

@pieza("torii", .5, luz_libre=15.0)
def torii(p):
    m, n = "metal_pintado.torii", "metal_pintado.negro"
    for s in (-1, 1):
        y = s * 8.6
        p.torno([(1.15, 0), (1.15, .5), (.95, .7)], "piedra.gris", 12, 0, y)
        p.torno([(.86, .6), (.86, 1.5)], n, 12, 0, y)
        p.tubo([(0, y, 1.5), (0, y - s * .35, 13.5)], [.8, .68], m, 14)
        p.tubo([(0, y - s * .345, 13.45), (0, y - s * .35, 13.9)], [.95, .95], n, 14, "a")
        for x in (-2.1, 2.1):  # pies auxiliares con su tejadillo
            p.torno([(.55, 0), (.55, .35), (.42, .45)], "piedra.gris", 8, x, y)
            p.tubo([(x, y, .4), (x * .97, y, 4.6)], .36, m, 8)
            p.moldura([(x - .5, 4.6), (x + .5, 4.6), (x + .6, 4.75), (x, 4.95), (x - .6, 4.75)], y - .6, y + .6, n)
        for z in (1.5, 3.5):
            p.caja(-2.5, 2.5, y - .13, y + .13, z, z + .45, m)
        for d in (-.95, .95):  # cuñas del travesaño
            p.caja(-.42, .42, s * 8.33 + d - .14, s * 8.33 + d + .14, 10.95, 11.4, n)
    p.caja(-.3, .3, -10.3, 10.3, 10.3, 11.2, m)
    p.caja(-.25, .25, -.55, .55, 11.2, 13.45, m)
    for x, orden in ((.345, 1), (-.345, -1)):  # tablilla central
        a, b = sorted((x * .72, x * .99))
        p.caja(a, b, -.85, .85, 11.35, 13.2, n)
        p.cara([(x, -.72, 11.48), (x, .72, 11.48), (x, .72, 13.07), (x, -.72, 13.07)][::orden], "laton")
    tramos = 12 if p.fino else 4
    filas = [(t * 11.6, abs(t) ** 2.6) for t in (1 - 2 * i / tramos for i in range(tramos + 1))]
    for g, z0, z1, k, mat in ((.5, 13.45, 14.25, .985, m), (.68, 14.25, 14.95, 1.0, m), (.95, 14.95, 15.25, 1.015, n)):  # dintel curvado
        p.anillos([[(-g, y * k, z0 + s), (g, y * k, z0 + s), (g, y * k, z1 + s), (-g, y * k, z1 + s)] for y, s in filas], mat, False, "ab")
    cable(p, (0, -7.6, 10.3), (0, 7.6, 10.3), .8, .17, "tela.blanca", 10)  # soga de paja con papeles en zigzag
    for i in range(5) if p.fino else ():
        y = -5.2 + i * 2.6
        z = 10.2 - .8 * (1 - (y / 7.6) ** 2)
        for k in range(3):
            d = .16 * (1 if k % 2 else -1)
            p.cara([(.02, y - .2 + d, z - .3 * k - .36), (.02, y + .2 + d, z - .3 * k - .36), (.02, y + .2, z - .3 * k), (.02, y - .2, z - .3 * k)], "plastico.blanco", doble=True)


@pieza("farol_piedra")
def farol_piedra(p):
    m = "piedra.gris"
    p.torno([(.36, 0), (.36, .1), (.3, .16), (.2, .24)], m, 6, suave=False)
    p.torno([(.13, .22), (.115, .5), (.14, .54), (.14, .6), (.115, .64), (.125, .98)], m, 8)
    p.torno([(.13, .96), (.27, 1.08), (.29, 1.16), (.17, 1.18)], m, 6, suave=False)
    for i in range(6):  # caja de fuego con ventanas
        with p.en(rz=i * math.tau / 6):
            p.viga((.185, 0, 1.17), (.185, 0, 1.46), .05, .05, m)
        with p.en(rz=(i + .5) * math.tau / 6):
            p.tira(-.09, .09, .13, 1.2, 1.44, "luz.calida")
            p.caja(.12, .165, -.09, .09, 1.17, 1.22, m, "ais")
            p.caja(.12, .165, -.09, .09, 1.41, 1.46, m, "ait")
    p.torno([(.17, 1.45), (.42, 1.5), (.45, 1.57), (.36, 1.6), (.18, 1.74), (.08, 1.79)], m, 6, suave=False)
    p.torno([(.08, 1.78), (.11, 1.82), (.05, 1.86), (.09, 1.93), (.07, 2.0), (0, 2.08)], m, 8)
    p.luz(.35, 0, 1.32, CALIDA, .4)


def tejado(p, y0, y1, linea, grueso=.12, mat="pizarra.teja", paso=.3):
    """Faldón de teja japonesa: `linea` va del alero a la cumbre [(x, z)…]; sirve hacia +X o hacia -X."""
    s = 1 if linea[0][0] > linea[-1][0] else -1
    a, b = (y0, y1) if s > 0 else (y1, y0)
    for (x0, z0), (x1, z1) in zip(linea, linea[1:]):
        p.cara([(x0, a, z0), (x0, b, z0), (x1, b, z1), (x1, a, z1)], mat)
        p.cara([(x1, a, z1 - grueso), (x1, b, z1 - grueso), (x0, b, z0 - grueso), (x0, a, z0 - grueso)], "madera.oscura")
        for y, orden in ((y0, s), (y1, -s)):
            p.cara([(x1, y, z1 - grueso), (x0, y, z0 - grueso), (x0, y, z0), (x1, y, z1)][::orden], "madera.oscura")
    x, z = linea[0]
    p.cara([(x, a, z - grueso), (x, b, z - grueso), (x, b, z), (x, a, z)], "madera.oscura")
    if not p.fino:
        return
    n = round((y1 - y0) / paso)
    for i in range(n + 1):  # tejas de cobija con su remate redondo en el alero
        y = y0 + i * (y1 - y0) / n
        curva = [(e * -s, h) for e, h in ((.06, 0), (.035, .05), (-.035, .05), (-.06, 0))]
        p.anillos([[(x, y - e, z + h) for e, h in curva[::-1]] for x, z in linea], mat, True, cerrado=False)
        disco = [(x + s * .015, y + s * .055 * math.cos(t), z - .01 + .055 * math.sin(t)) for t in (k * math.tau / 5 for k in range(5))]
        p.cara(disco, mat)


def cumbrera(p, y0, y1, x, z, mat="pizarra.teja"):
    antes, p.umbral = p.umbral, .1
    p.moldura([(x - .16, z - .1), (x + .16, z - .1), (x + .13, z + .12), (x + .17, z + .14), (x + .1, z + .28), (x - .1, z + .28), (x - .17, z + .14), (x - .13, z + .12)], y0, y1, mat)
    p.umbral = antes
    for y in (y0, y1):  # remates de los extremos
        p.caja(x - .2, x + .2, y - .06, y + .06, z - .12, z + .42, mat)
        p.caja(x - .3, x + .3, y - .05, y + .05, z - .12, z + .08, mat)


def shoji(p, a, b, c, d, x, hojas=2, barras=3, filas=4):
    """Correderas de papel con retícula de madera."""
    ancho = (b - a) / hojas
    if not p.fino:
        p.tira(a, b, x, c, d, "ventana")
        return
    for i in range(hojas):
        y, k = a + i * ancho, x - .04 * (i % 2)
        p.marco(y, y + ancho, c, d, k, "madera.oscura", [y + ancho * j / barras for j in range(1, barras)], [c + .45 + (d - c - .45) * j / filas for j in range(filas)], .05, .035)
        p.caja(k, k + .02, y + .05, y + ancho - .05, c + .05, c + .43, "madera", "a")


def cuerpo(p, x0, x1, y0, y1, z0, alto, mat, bajo=1.45):
    """Costados y trasera de una casa de entramado: enlucido, tablas abajo y postes vistos."""
    for giro, x, a, b in ((math.pi / 2, y1, -x1, -x0), (math.pi, -x0, -y1, -y0), (-math.pi / 2, -y0, x0, x1)):
        with p.en(rz=giro):
            p.pared(alto, [], mat, x=x, y0=a, y1=b, z0=z0, cortes=(bajo,) if p.fino else ())
            if not p.fino:
                continue
            p.caja(x, x + .03, a, b, z0, bajo, "madera.gris", "as")
            n = max(2, round((b - a) / 1.8))
            for i in range(n + 1):
                y = a + .07 + i * (b - a - .14) / n
                p.caja(x, x + .055, y - .07, y + .07, z0, alto, "madera.oscura", "ast")
            for z in (bajo, bajo + 1.1):
                p.caja(x, x + .045, a, b, z, z + .12, "madera.oscura", "a")
            if giro != math.pi:
                m = (a + b) / 2
                p.marco(m - .75, m + .55, bajo + .12, bajo + 1.1, x + .02, "madera.oscura", (m - .1,), (), .06, .05)


def hastiales(p, x0, x1, y0, y1, z, m, cumbre, vuelo, alero, mat):
    """Testeros triangulares con vigas vistas y tapajuntas bajo el vuelo del tejado."""
    w = (x1 - x0) / 2
    for y, s in ((y0, -1), (y1, 1)):
        q = [(x0, y, z), (x1, y, z), (x1, y, z + .3), (m + w * .55, y, z + (cumbre - z) * .42), (m, y, cumbre - .12), (m - w * .55, y, z + (cumbre - z) * .42), (x0, y, z + .3)]
        p.cara(q if s < 0 else q[::-1], mat)
        c, d = sorted((y, y + s * .06))
        for h, k in ((z + .2, .74), (z + .85, .34)):
            p.caja(m - w * k, m + w * k, c, d, h, h + .14, "madera.oscura")
        p.caja(m - .07, m + .07, c, d, z, cumbre - .2, "madera.oscura", "st")
        g = y + s * (vuelo - .04)
        for k in (-1, 1):
            p.viga((m, g, cumbre - .12), (m + k * (w + .75) * .55, g, z + (cumbre - z) * .39 - .12), .05, .22, "madera.oscura", "ab")
            p.viga((m + k * (w + .75) * .54, g, z + (cumbre - z) * .39 - .11), (m + k * (w + .72), g, alero - .1), .05, .2, "madera.oscura", "ab")


@pieza("casa_madera_1", .16)
def casa_madera_1(p):
    x0, x1, y0, y1, h, e = -3.6, 1.9, -4.5, 4.5, 3.3, "enlucido.crema"
    cuerpo(p, x0, x1, y0, y1, .5, h, e)
    p.caja(x0 + .1, x1 - .1, y0 + .1, y1 - .1, -.3, .5, "piedra.gris", "st")
    p.pared(h, [(-4.3, .9, .55, 2.45), (1.2, 2.9, .3, 2.45), (3.2, 4.2, 1.35, 2.35)], e, .16, "madera.oscura", x=x1, y0=y0, y1=y1, z0=.3, cortes=(2.8,) if p.fino else ())
    shoji(p, -4.3, .9, .55, 2.45, x1 - .08, 4)
    shoji(p, 1.2, 2.9, .3, 2.45, x1 - .08, 2, 5, 1)
    p.marco(3.2, 4.2, 1.35, 2.35, x1 - .1, "madera.oscura")
    for i in range(9):  # celosía de la ventana
        y = 3.27 + i * .108
        p.caja(x1 - .02, x1 + .03, y - .018, y + .018, 1.35, 2.35, "madera.oscura", "ast")
    for y in (-4.43, .98, 1.12, 2.98, 3.12, 4.43):
        p.caja(x1, x1 + .06, y - .07, y + .07, .3, h, "madera.oscura", "ast")
    p.caja(x1, x1 + .05, y0, y1, 2.47, 2.62, "madera.oscura", "a")
    p.caja(x1, x1 + .03, 3.05, y1, .3, 1.3, "madera.gris", "as")
    # porche con tarima
    for i in range(6) if p.fino else ():
        p.caja(x1 + .02 + i * .19, x1 + .2 + i * .19, y0, 1.0, .46, .5, "madera", "as")
    p.caja(x1, x1 + 1.14, y0, 1.0, .32, .46, "madera.oscura", "at" if p.fino else "a")
    for y in (-4.4, -2.6, -.8, .95, 3.0, 4.4):
        p.caja(x1 + .98, x1 + 1.15, y - .085, y + .085, .1, 2.62, "madera", "st")
        p.caja(x1 + .9, x1 + 1.22, y - .16, y + .16, -.3, .12, "piedra.gris", "s")
    p.caja(x1 + .98, x1 + 1.15, y0 - .2, y1 + .2, 2.58, 2.76, "madera")
    for i in range(16):
        y = y0 + .1 + i * .586
        p.viga((x1, y, 3.0), (x1 + 1.6, y, 2.62), .055, .08, "madera", "b")
    tejado(p, y0 - .4, y1 + .4, [(x1 + 1.75, 2.72), (x1 + .9, 2.92), (x1 - .02, 3.24)])
    p.caja(x1 + .2, x1 + .95, 1.5, 2.6, -.2, .28, "piedra.gris", "s")
    # cubierta a dos aguas, algo cóncava
    m = (x0 + x1) / 2
    p.pared(3.6, [], e, x=x1, y0=y0, y1=y1, z0=h)
    with p.en(rz=math.pi):
        p.pared(3.6, [], e, x=-x0, y0=-y1, y1=-y0, z0=h)
    for s in (-1, 1):
        borde = (x1 if s > 0 else x0) + s * .75
        tejado(p, y0 - .7, y1 + .7, [(borde, 3.5), (m + (borde - m) * .55, 4.35), (m, 5.75)])
    hastiales(p, x0, x1, y0, y1, h, m, 5.7, .7, 3.5, "enlucido.blanco")
    cumbrera(p, y0 - .72, y1 + .72, m, 5.72)
    farolillo(p, x1 + 1.05, 2.05, 2.2, .2)
    for i in range(3) if p.fino else ():  # leña apilada
        for k in range(5):
            y, z = 3.25 + k * .2 + (i % 2) * .1, .1 + i * .17
            p.tubo([(x1 + .1, y, z), (x1 + .5, y, z)], .095, "corteza", 6, "b")
    p.luz(x1 + .8, -2.0, 2.2, CALIDA, .5)


@pieza("casa_madera_2", .16)
def casa_madera_2(p):
    x0, x1, y0, y1, e = -3.4, 2.4, -3.6, 3.6, "enlucido.ocre"
    cuerpo(p, x0, x1, y0, y1, .3, 3.2, e)
    p.caja(x0 + .1, x1 - .1, y0 + .1, y1 - .1, -.3, .3, "piedra.gris", "st")
    p.pared(3.2, [(-3.4, -.3, .4, 2.4), (.1, 1.9, .3, 2.4), (2.2, 3.4, .9, 2.3)], e, .18, "madera.oscura", x=x1, y0=y0, y1=y1, z0=0)
    p.marco(-3.4, -.3, .4, 2.4, x1 - .15, "madera.oscura", (-2.4, -1.35), (), .06, .05)
    for i in range(22):  # celosía saliente de listones
        y = -3.36 + i * .1415
        p.caja(x1 + .06, x1 + .1, y - .025, y + .025, .42, 2.4, "madera", "ast")
    for z in (.4, 1.4, 2.36):
        p.caja(x1, x1 + .12, -3.45, -.25, z, z + .07, "madera.oscura", "a")
    shoji(p, .1, 1.9, .3, 2.4, x1 - .1, 2, 4, 4)
    p.marco(2.2, 3.4, .9, 2.3, x1 - .12, "madera.oscura", (2.8,), (1.6,), .05, .05)
    p.caja(x1, x1 + .03, 2.05, y1, 0, .85, "madera.gris", "as")
    for y in (-3.53, -.18, .02, 1.98, 2.12, 3.53):
        p.caja(x1, x1 + .06, y - .07, y + .07, 0, 3.2, "madera.oscura", "ast")
    if p.fino:
        p.tubo([(x1 + .14, .05, 2.3), (x1 + .14, 1.95, 2.3)], .018, "madera", 5)
        with p.en(x1 + .02):
            flecos(p, .13, .1, 1.9, 1.75, 2.29, 4, "tela.indigo")
    p.caja(x1 - .1, x1 + .6, .1, 1.9, -.2, .2, "piedra.gris", "as")
    for i in range(13):
        y = y0 + .1 + i * .58
        p.viga((x1, y, 2.95), (x1 + 1.15, y, 2.68), .05, .08, "madera", "b")
    tejado(p, y0 - .35, y1 + .35, [(x1 + 1.3, 2.78), (x1 + .5, 3.06), (x1 - .56, 3.5)])
    a1 = x1 - .55  # planta alta retranqueada
    p.pared(5.5, [(-3.0, -.4, 3.85, 4.95), (.4, 3.0, 3.85, 4.95)], "enlucido.blanco", .15, "madera.oscura", x=a1, y0=y0, y1=y1, z0=3.2)
    for a in (-3.0, .4):
        shoji(p, a, a + 2.6, 3.85, 4.95, a1 - .08, 2, 4, 2)
        for z in (3.68, 4.35):
            p.caja(a1 + (.3 if z > 4 else 0), a1 + .36, a - .1, a + 2.7, z, z + .07, "madera.oscura")
        for i in range(12):
            y = a - .07 + i * .249
            p.caja(a1 + .31, a1 + .35, y - .02, y + .02, 3.75, 4.35, "madera.oscura", "ast")
    for y in (-3.53, -.2, .2, 3.53):
        p.caja(a1, a1 + .05, y - .07, y + .07, 3.4, 5.5, "madera.oscura", "ast")
    cuerpo(p, x0, a1, y0, y1, 3.2, 5.5, "enlucido.blanco", 4.0)
    m = (x0 + a1) / 2
    for s in (-1, 1):
        borde = (a1 if s > 0 else x0) + s * .8
        tejado(p, y0 - .6, y1 + .6, [(borde, 5.36), (m + (borde - m) * .55, 6.02), (m, 7.15)])
    hastiales(p, x0, a1, y0, y1, 5.5, m, 7.1, .6, 5.36, "enlucido.blanco")
    cumbrera(p, y0 - .62, y1 + .62, m, 7.12)
    for y in (2.05, -.1):
        farolillo(p, x1 + .55, y, 2.2, .19)
    p.rotulo(x1 + 1.1, -1.3, 1.3, 2.98, 3.42, "madera.oscura", .06)
    for y in (-1.2, 1.2):
        p.viga((x1 + .3, y, 3.15), (x1 + 1.05, y, 3.15), .05, .05, "madera.oscura")
    p.luz(x1 + .8, 1.0, 2.1, CALIDA, .6)


@pieza("pilar_viaducto", altura=7.0)
def pilar_viaducto(p):
    m, b = "hormigon", 1.05
    p.prisma([(-1.6, -2.2), (1.6, -2.2), (1.6, 2.2), (-1.6, 2.2)], 0, .35, m)
    planta = [(.95 * math.copysign(abs(math.cos(t)) ** .45, math.cos(t)), 1.35 * math.copysign(abs(math.sin(t)) ** .45, math.sin(t))) for t in (i * math.tau / 24 for i in range(24))]
    p.anillos([[(x, y, z) for x, y in planta] for z in (.35, 1.2, 3.0, 4.6)], m)
    perfil = [(-7.2, 5.95), (-1.35, 4.3), (1.35, 4.3), (7.2, 5.95), (7.2, 6.7), (-7.2, 6.7)]  # capitel en martillo
    for a, c in ((-7.2, -4), (-4, -1.35), (-1.35, 1.35), (1.35, 4), (4, 7.2)):
        bajo = [4.3 if abs(y) < 1.4 else 4.3 + (abs(y) - 1.35) * 1.65 / 5.85 for y in (a, c)]
        q = [(a, bajo[0]), (c, bajo[1]), (c, 6.7), (a, 6.7)]
        p.cara([(b, y, z) for y, z in q], m)
        p.cara([(-b, y, z) for y, z in q[::-1]], m)
    for (ya, za), (yb, zb) in zip(perfil, perfil[1:] + perfil[:1]):
        p.cara([(-b, ya, za), (-b, yb, zb), (b, yb, zb), (b, ya, za)], m)
    for y in (-6, -3, 0, 3, 6):  # apoyos de neopreno
        for x in (-.55, .55):
            p.caja(x - .3, x + .3, y - .35, y + .35, 6.7, 6.85, m, "s")
            p.caja(x - .24, x + .24, y - .28, y + .28, 6.85, 7.0, "goma", "s")
    p.tubo([(1.12, .5, 6.7), (1.12, .5, 4.6), (1.02, .5, 4.1), (1.02, .5, .35)], .08, "plastico.gris", 7)
    p.caja(.94, 1.0, -.6, .3, .5, 1.9, "metal_pintado.amarillo", "a")
    for i in range(3):
        z = .55 + i * .45
        p.cara([(1.004, -.6, z), (1.004, .3, z + .2), (1.004, .3, z + .42), (1.004, -.6, z + .22)], "plastico.negro")
    for y in (-3.2, 3.2):
        p.caja(b, b + .15, y - .3, y + .3, 5.8, 6.0, "metal_pintado.gris", "a")
        p.caja(b + .15, b + .16, y - .27, y + .27, 5.82, 5.98, "luz.ambar", "a")
        p.luz(b + .5, y, 5.7, AMBAR, .7)


# ---------------------------------------------------------------- árboles

def bulto(p, azar, c, r, h, mat, n=6, medios=(-.45, .45)):
    """Masa interior de un lóbulo de copa: poliedro irregular que tapa el cielo por detrás de las hojas."""
    giro = azar.random()
    anillos = []
    for q in medios:
        k = math.sqrt(1 - q * q)
        anillos.append([c + Vector((k * r * w * math.cos(t), k * r * w * math.sin(t), (q + azar.uniform(-.2, .2)) * h))
                        for t, w in ((giro + (m + azar.uniform(-.25, .25)) * math.tau / n, azar.uniform(.7, 1.15)) for m in range(n))])
    abajo, arriba = c - Vector((0, 0, h * .8)), c + Vector((azar.uniform(-.2, .2) * r, azar.uniform(-.2, .2) * r, h))
    for m in range(n):
        k = (m + 1) % n
        p.cara([abajo, anillos[0][k], anillos[0][m]], mat, UNO[:3])
        p.cara([anillos[-1][m], anillos[-1][k], arriba], mat, UNO[:3])
        for a, b in zip(anillos, anillos[1:]):
            p.cara([a[m], a[k], b[k]], mat, UNO[:3])
            p.cara([a[m], b[k], b[m]], mat, UNO[:3])


def copa(p, azar, lobulos, cuantas, talla, mats, fina=True):
    """Bultos oscuros en cada lóbulo (centro, radio, alto) y encima ramilletes sueltos que rompen la silueta."""
    total = sum(r * r for _, r, _ in lobulos)
    for n, (c, r, h) in enumerate(lobulos):
        k = .74 if fina else 1.0
        bulto(p, azar, c, r * k, h * k, mats[2] if fina or n % 3 == 0 else mats[0], 5 if fina else 4, (0,))
        for _ in range(round(cuantas * r * r / total)):
            for _ in range(8):
                f = Vector((azar.gauss(0, 1), azar.gauss(0, 1), azar.gauss(.2, 1))).normalized()
                q = c + Vector((f.x * r, f.y * r, f.z * h)) * azar.uniform(.74, .98)
                if not any(m != n and ((q - o).x ** 2 + (q - o).y ** 2) / a ** 2 + ((q - o).z / b) ** 2 < .5 for m, (o, a, b) in enumerate(lobulos)):
                    break
            fuera = Vector((f.x / r, f.y / r, f.z / h)).normalized()
            lado = fuera.cross(Vector((azar.uniform(-1, 1), azar.uniform(-1, 1), azar.uniform(-1, 1)))).normalized()
            d = (lado + fuera * azar.uniform(-.05, .75) + Vector((0, 0, azar.uniform(-.5, .2)))).normalized()
            e = fuera.cross(d).normalized()
            w = talla * azar.uniform(.6, 1.35)
            p.cara([q - e * w * .3, q + d * w * .75, q + e * w * .34 + d * w * azar.uniform(-.1, .3)], mats[azar.random() < (.7 if f.z > 0 else .3)], UNO[:3])


def arbol(nombre, semilla, tronco, r, alcance, sube, radio, chato, mats, corteza, cuantas=420, talla=.5, troncos=1, alcorque=False):
    """Árbol de hoja ancha: tronco, ramas maestras, ramas menores y un lóbulo de copa en cada punta."""
    def crece(p):
        azar, fino = random.Random(semilla), p.fino
        p.umbral, p.fino = 0, True
        lobulos, medio = [], tronco + sube * .75
        p.centro = (0, 0, medio)
        n = 6 if fino else 3
        for k in range(troncos):
            t = k * math.tau / troncos + .6
            pie = Vector((math.cos(t), math.sin(t), 0)) * (r * .9 if troncos > 1 else 0)
            fin = pie * 5 + Vector((azar.uniform(-.15, .15), azar.uniform(-.15, .15), tronco))
            linea = [pie - Vector((0, 0, .3)), pie.lerp(fin, .12), pie.lerp(fin, .55) + Vector((azar.uniform(-.1, .1), azar.uniform(-.1, .1), 0)), fin]
            p.tubo(linea if fino else [linea[0], fin + Vector((0, 0, sube * .55))], [r * 1.75, r * 1.05, r * .9, r * .78] if fino else [r * 1.2, r * .8], corteza, n)
            ramas = (5 if troncos == 1 else 3)
            for i in range(ramas):
                a = t + (i + azar.uniform(-.3, .3)) * math.tau / ramas
                recto = i == ramas - 1 and troncos == 1  # una guía central
                fuera = alcance * azar.uniform(.36, .6) * (.25 if recto else 1)
                codo = fin + Vector((math.cos(a) * fuera, math.sin(a) * fuera, sube * azar.uniform(.38, .6) * (1.45 if recto else 1)))
                if fino:
                    p.tubo([fin - Vector((0, 0, .12)), fin.lerp(codo, .5) + Vector((0, 0, -.06 * sube)), codo], [r * .62, r * .45, r * .3], corteza, 4)
                for j in (-1, 1):
                    b = a + j * azar.uniform(.35, .75)
                    punta = codo + Vector((math.cos(b) * alcance * .42, math.sin(b) * alcance * .42, sube * azar.uniform(.12, .5)))
                    if fino:
                        p.tubo([codo, punta], [r * .28, r * .08], corteza, 3)
                    w = radio * azar.uniform(.8, 1.25)
                    lobulos.append((punta, w, w * chato * azar.uniform(.85, 1.2)))
        w = radio * 1.15
        lobulos.append((Vector((0, 0, tronco + sube * (.95 if troncos == 1 else .8))), w, w * chato))
        if fino:
            if alcorque:
                p.cara([(-.6, -.6, .012), (.6, -.6, .012), (.6, .6, .012), (-.6, .6, .012)], "tierra")
            copa(p, azar, lobulos, cuantas, talla, mats)
        else:
            copa(p, azar, lobulos, 14 if troncos == 1 else 4, talla * 1.6, mats, False)
    REGISTRO[nombre] = (crece, {}, {})
    REGISTRO[nombre + "_lejos"] = (crece, {}, {"fino": False})


arbol("arbol_urbano_1", 4, 2.9, .17, 2.3, 2.6, 1.2, .85, ("hojas", "hojas.clara", "hojas.sombra"), "corteza.platano", talla=.62, alcorque=True)
arbol("arbol_urbano_2", 9, 2.6, .13, 1.5, 3.1, .95, 1.1, ("hojas", "hojas.clara", "hojas.sombra"), "corteza", talla=.52, alcorque=True)
arbol("arce_1", 21, 1.3, .12, 2.5, 1.9, 1.05, .5, ("hojas.arce", "hojas.arce2", "hojas.arce_sombra"), "corteza", cuantas=350, talla=.54, troncos=2)
arbol("arce_2", 33, 1.7, .15, 2.5, 2.4, 1.15, .6, ("hojas.arce2", "hojas.arce", "hojas.arce_sombra"), "corteza", talla=.54)


def cedro(nombre, semilla, alto, r, vuelo, desde, pisos, por_piso):
    """Cedro japonés: tronco recto y frondas caídas en pisos desiguales."""
    def crece(p):
        azar, fino = random.Random(semilla), p.fino
        p.umbral, p.fino = 0, True
        p.centro = (0, 0, alto * .42)
        eje = [Vector((0, 0, -.35)), Vector((0, 0, .5)), Vector((azar.uniform(-.15, .15), azar.uniform(-.15, .15), alto * .5)), Vector((0, 0, alto * .97))]
        p.tubo(eje if fino else [eje[0], eje[3]], [r * 1.7, r, r * .62, .03] if fino else [r, .03], "corteza.cedro", 7 if fino else 3)
        faldas, lados = (7, 6) if fino else (7, 7)  # masa interior: faldas de borde quebrado, a distinta altura cada pico
        for i in range(faldas):
            f = i / faldas
            z, paso = desde + (alto - desde) * f, (alto - desde) / faldas
            w = vuelo * (1 - f) ** .8 * min(1, .75 + f * 1.7) * (.6 if fino else 1.0) + .1
            punta = Vector((0, 0, min(alto * 1.01, z + paso * 1.75)))
            orla = [Vector((k * math.cos(t), k * math.sin(t), z + azar.uniform(-.3, .3) * paso - (.35 * w if m % 2 == 0 else 0)))
                    for m, t, k in ((m, i * 2.4 + (m + azar.uniform(-.2, .2)) * math.pi / lados, w * (azar.uniform(.8, 1.25) if m % 2 == 0 else azar.uniform(.5, .68))) for m in range(lados * 2))]
            for m in range(lados * 2):
                p.cara([orla[m], orla[(m + 1) % (lados * 2)], punta], "hojas.cedro" if fino or (m // 2 + i) % 3 else "hojas.cedro2", UNO[:3])
        if not fino:
            return
        plantas, ramas, dientes = pisos, por_piso, 4
        for i in range(plantas):
            f = i / (plantas - 1)
            z = desde + (alto * .93 - desde) * f ** .92
            largo = vuelo * ((1 - f) ** .72 * min(1, .72 + f * 1.8) + .14)
            n = max(3, round(ramas * (1.15 - .5 * f)))
            giro = i * 2.4
            for k in range(n):
                t = giro + (k + azar.uniform(-.3, .3)) * math.tau / n
                w = largo * azar.uniform(.62, 1.22)
                d = Vector((math.cos(t), math.sin(t), 0))
                lado = Vector((-d.y, d.x, 0))
                a = Vector((0, 0, z + azar.uniform(-.35, .35)))
                alza = (.32 * f - .1) * w
                codo, punta = a + d * w * .55 + Vector((0, 0, alza)), a + d * w + Vector((0, 0, alza - .34 * w))
                g = .5 * (.55 + .55 * (1 - f)) * (vuelo / 2.8)
                for j in range(dientes):  # dientes a los dos lados del nervio, cada vez más cortos
                    u, v = j / dientes, (j + 1.25) / dientes
                    en = lambda q: a.lerp(codo, q / .55) if q < .55 else codo.lerp(punta, (min(q, 1.1) - .55) / .45)
                    b, c = en(u + .08), en(v)
                    for s in (-1, 1):
                        ancho = g * (1.25 - .55 * u) * azar.uniform(.8, 1.3)
                        fuera = b.lerp(c, .85) + lado * s * ancho * 1.25 + d * ancho * .5 + Vector((0, 0, -ancho * azar.uniform(.45, .95)))
                        mat = "hojas.cedro2" if azar.random() < .2 + .35 * u else "hojas.cedro"
                        p.cara([b, fuera, c] if s < 0 else [b, c, fuera], mat, UNO[:3])
        for k in range(3):  # guía
            t = k * 2.1
            p.cara([(.13 * math.cos(t), .13 * math.sin(t), alto * .9), (.13 * math.cos(t + 2.1), .13 * math.sin(t + 2.1), alto * .9), (0, 0, alto * 1.02)], "hojas.cedro2", UNO[:3])
    REGISTRO[nombre] = (crece, {}, {})
    REGISTRO[nombre + "_lejos"] = (crece, {}, {"fino": False})


cedro("cedro_1", 2, 15.5, .31, 2.7, 2.2, 14, 5)
cedro("cedro_2", 7, 11.5, .24, 2.3, 1.0, 13, 5)


# ---------------------------------------------------------------- láminas y calles de prueba

def nodos(nombre):
    """Material de vista previa: imita lo que hará el juego con texturas repetidas en metros."""
    m = material(nombre)
    if m.get("listo"):
        return
    m["listo"] = True
    m.use_nodes = True
    base, arbol = nombre.split(".")[0], m.node_tree
    m.use_backface_culling = base != "hojas"
    nuevo, une = arbol.nodes.new, arbol.links.new
    bsdf = next(n for n in arbol.nodes if n.type == "BSDF_PRINCIPLED")
    tinte = TINTES[nombre]
    bsdf.inputs["Base Color"].default_value = (*tinte, 1)
    aspero = {"metal_pintado": .4, "galvanizado": .45, "chapa_ondulada": .5, "plastico": .35, "azulejo": .25, "laton": .3,
              "asfalto": .3, "acera": .6, "pizarra": .5, "agua": .05}.get(base, .85)
    bsdf.inputs["Roughness"].default_value = .06 if nombre == "plastico.cristal" else aspero
    bsdf.inputs["Metallic"].default_value = {"galvanizado": .7, "laton": 1.0}.get(base, 0)
    uv = nuevo("ShaderNodeUVMap")
    if base == "luz":
        bsdf.inputs["Base Color"].default_value = (0, 0, 0, 1)
        bsdf.inputs["Emission Color"].default_value = (*tinte, 1)
        bsdf.inputs["Emission Strength"].default_value = 5
        return
    if base in ("ventana", "escaparate", "rotulo"):
        bsdf.inputs["Base Color"].default_value = (.01, .012, .016, 1)
        bsdf.inputs["Roughness"].default_value = .08
        azar, suma, ruido = nuevo("ShaderNodeObjectInfo"), nuevo("ShaderNodeVectorMath"), nuevo("ShaderNodeTexWhiteNoise")
        celda = nuevo("ShaderNodeVectorMath")
        celda.operation = "FLOOR"
        escala = nuevo("ShaderNodeVectorMath")
        escala.operation = "MULTIPLY"
        escala.inputs[1].default_value = {"ventana": (.45, .3, 1), "escaparate": (4, 3, 1), "rotulo": (0, 0, 0)}[base]
        une(uv.outputs[0], escala.inputs[0])
        une(escala.outputs[0], celda.inputs[0])
        une(celda.outputs[0], suma.inputs[0])
        une(azar.outputs["Random"], suma.inputs[1])
        une(suma.outputs[0], ruido.inputs["Vector"])
        if base == "ventana":
            paso = nuevo("ShaderNodeMath")
            paso.operation = "GREATER_THAN"
            paso.inputs[1].default_value = .6
            une(ruido.outputs["Value"], paso.inputs[0])
            fuerza = nuevo("ShaderNodeMath")
            fuerza.operation = "MULTIPLY"
            fuerza.inputs[1].default_value = .9
            une(paso.outputs[0], fuerza.inputs[0])
            une(fuerza.outputs[0], bsdf.inputs["Emission Strength"])
            bsdf.inputs["Emission Color"].default_value = (1, .66, .34, 1)
        else:
            mezcla = nuevo("ShaderNodeMix")
            mezcla.data_type = "RGBA"
            mezcla.inputs["Factor"].default_value = .45 if base == "escaparate" else .25
            une(ruido.outputs["Color"], mezcla.inputs["A"])
            mezcla.inputs["B"].default_value = (.95, .9, .8, 1)
            une(mezcla.outputs["Result"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 1.0
            if base == "rotulo":  # letras fingidas
                letras, rampa, otra = nuevo("ShaderNodeTexBrick"), nuevo("ShaderNodeMix"), nuevo("ShaderNodeTexVoronoi")
                otra.inputs["Scale"].default_value = 9
                une(uv.outputs[0], otra.inputs["Vector"])
                corte = nuevo("ShaderNodeMath")
                corte.operation = "GREATER_THAN"
                corte.inputs[1].default_value = .55
                une(otra.outputs["Distance"], corte.inputs[0])
                rampa.data_type = "RGBA"
                une(corte.outputs[0], rampa.inputs["Factor"])
                une(mezcla.outputs["Result"], rampa.inputs["A"])
                rampa.inputs["B"].default_value = (.02, .02, .03, 1)
                une(rampa.outputs["Result"], bsdf.inputs["Emission Color"])
        return
    piezas_textura = {"ladrillo": (.225, .075, .008, .5), "azulejo": (.1, .1, .004, 0), "pizarra": (.25, .18, .006, .5),
                      "acera": (.6, .6, .008, .5)}
    ruido = nuevo("ShaderNodeTexNoise")
    ruido.inputs["Detail"].default_value = 6
    escala = nuevo("ShaderNodeVectorMath")
    escala.operation = "MULTIPLY"
    escala.inputs[1].default_value = (30, 2, 1) if base in ("madera", "corteza") else (3, 1.6, 1)
    une(uv.outputs[0], escala.inputs[0])
    une(escala.outputs[0], ruido.inputs["Vector"])
    rango = nuevo("ShaderNodeMapRange")
    rango.inputs["From Min"].default_value, rango.inputs["From Max"].default_value = .3, .7
    rango.inputs["To Min"].default_value, rango.inputs["To Max"].default_value = .8, 1.1
    une(ruido.outputs[0], rango.inputs["Value"])
    color = nuevo("ShaderNodeMix")
    color.data_type, color.blend_type = "RGBA", "MULTIPLY"
    color.inputs["Factor"].default_value = 1
    color.inputs["A"].default_value = (*tinte, 1)
    une(rango.outputs[0], color.inputs["B"])
    if base in piezas_textura and nombre != "pizarra.teja":
        ancho, alto, junta, desplaza = piezas_textura[base]
        obra = nuevo("ShaderNodeTexBrick")
        obra.offset = desplaza
        obra.inputs["Scale"].default_value = 1
        obra.inputs["Brick Width"].default_value, obra.inputs["Row Height"].default_value = ancho, alto
        obra.inputs["Mortar Size"].default_value = junta
        obra.inputs["Color1"].default_value = (*(c * .75 for c in tinte), 1)
        obra.inputs["Color2"].default_value = (*(min(1, c * 1.2) for c in tinte), 1)
        obra.inputs["Mortar"].default_value = (*(.22 if base == "ladrillo" else c * .4 for c in tinte), 1)
        une(uv.outputs[0], obra.inputs["Vector"])
        une(obra.outputs["Color"], color.inputs["A"])
    une(color.outputs["Result"], bsdf.inputs["Base Color"])
    bulto = nuevo("ShaderNodeBump")
    bulto.inputs["Strength"].default_value = .15
    une(ruido.outputs[0], bulto.inputs["Height"])
    une(bulto.outputs[0], bsdf.inputs["Normal"])


HECHAS = {}


def crea(nombre):
    if nombre not in HECHAS:
        funcion, datos, opciones = REGISTRO[nombre]
        p = Pieza(**opciones)
        funcion(p)
        HECHAS[nombre] = (p.objeto(nombre), p, datos)
    return HECHAS[nombre]


def copia(nombre, x, y, z=0.0, rz=0.0, luces=True, potencia=14):
    original, p, _ = crea(nombre)
    objeto = bpy.data.objects.new(nombre, original.data)
    objeto.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, "Z")
    bpy.context.scene.collection.objects.link(objeto)
    for (a, alto, b), color, fuerza in p.luces if luces else ():
        foco(objeto.matrix_world @ Vector((a, -b, alto)), color, fuerza * potencia)
    return objeto


def foco(donde, color, vatios, radio=.12):
    luz = bpy.data.lights.new("foco", "POINT")
    luz.color, luz.energy, luz.shadow_soft_size = color, vatios, radio
    objeto = bpy.data.objects.new("foco", luz)
    objeto.location = donde
    bpy.context.scene.collection.objects.link(objeto)


def suelo(x0, x1, y0, y1, z, mat, grueso=0.0):
    p = Pieza()
    p.caja(x0, x1, y0, y1, z - max(grueso, .01), z, mat)
    p.objeto("suelo")


def render(ruta, camara, mira, focal=30, ancho=1280, alto=720, exposicion=0.0, orto=None, cielo=(.012, .017, .035)):
    escena = bpy.context.scene
    for m in bpy.data.materials:
        if m.name in TINTES:
            nodos(m.name)
    for objeto, _, _ in HECHAS.values():
        objeto.hide_render = True
    datos = bpy.data.cameras.new("camara")
    datos.lens, datos.clip_end = focal, 2000
    if orto:
        datos.type, datos.ortho_scale = "ORTHO", orto
    objeto = bpy.data.objects.new("camara", datos)
    objeto.location = camara
    objeto.rotation_euler = (Vector(mira) - Vector(camara)).to_track_quat("-Z", "Y").to_euler()
    escena.collection.objects.link(objeto)
    escena.camera = objeto
    mundo = bpy.data.worlds.new("noche")
    mundo.use_nodes = True
    mundo.node_tree.nodes["Background"].inputs[0].default_value = (*cielo, 1)
    mundo.node_tree.nodes["Background"].inputs[1].default_value = 1
    escena.world = mundo
    escena.render.engine = "BLENDER_EEVEE"
    escena.eevee.taa_render_samples = 24
    escena.eevee.use_raytracing = True
    escena.render.resolution_x, escena.render.resolution_y = ancho, alto
    escena.view_settings.view_transform = "AgX"
    escena.view_settings.exposure = exposicion
    escena.render.filepath = os.path.abspath(ruta)
    bpy.ops.render.render(write_still=True)


def lamina(ruta, nombres):
    """Piezas en fila, en filas de anchura parecida, con luz de farola y algo de relleno."""
    cajas = {}
    for n in nombres:
        puntos = [v.co for v in crea(n)[0].data.vertices]
        cajas[n] = [(min(p[i] for p in puntos), max(p[i] for p in puntos)) for i in range(3)]
    total = sum(c[1][1] - c[1][0] + .8 for c in cajas.values())
    filas = max(1, round(math.sqrt(total / (1.6 * max(c[2][1] for c in cajas.values()) + 1))))
    x = y = 0.0
    tope = fondo = 0.0
    alto_fila = max(c[2][1] for c in cajas.values())
    filas_hechas, ancho_max = [], 0
    for n, ((x0, x1), (y0, y1), _) in cajas.items():
        if y > total / filas:
            y, fondo = 0.0, fondo + 1
        filas_hechas.append((n, y - y0, fondo))
        y += y1 - y0 + .8
        ancho_max = max(ancho_max, y)
    n_filas = int(fondo) + 1
    paso = alto_fila + 1
    for n, donde, fila in filas_hechas:
        z = (n_filas - 1 - fila) * paso
        with_giro = 0 if n.split("_")[0] in ("tokio", "londres", "moderno", "nave") else -.5
        copia(n, 0, donde, z, with_giro, potencia=6)
        foco((max(3, alto_fila * .7), donde - 1.5, z + alto_fila * .9), (1, .75, .5), 25 * alto_fila ** 1.6, .4)
    for fila in range(n_filas):
        suelo(-alto_fila, alto_fila * .35, -1, ancho_max, fila * paso, "acera", .1)
    alto_total = n_filas * paso
    orto = max(ancho_max + 2, alto_total * 1.85) * float(os.environ.get("AMPLIA", 1))
    centro = ((ancho_max - .8) / 2, alto_total / 2)
    render(ruta, (90, centro[0] - 22, centro[1] + 22), (0, centro[0], centro[1]), orto=orto, ancho=1600, alto=1000, exposicion=.6,
           cielo=(.09, .11, .16))


ESTILOS = {
    "tokio": dict(bajos=5, pisos=5, remates=2, pared="enlucido.gris", plantas=(3, 7), calzada=8),
    "londres": dict(bajos=5, pisos=5, remates=3, pared="ladrillo.londres", plantas=(3, 5), calzada=9),
    "moderno": dict(bajos=2, pisos=3, remates=1, pared="hormigon.oscuro", plantas=(6, 11), calzada=11),
}


def calle(estilo, ruta):
    azar = random.Random(11)
    e = ESTILOS[estilo]
    borde = e["calzada"] / 2 + 2.6
    suelo(-e["calzada"] / 2, e["calzada"] / 2, -10, 140, 0, "asfalto")
    for lado in (-1, 1):
        a, b = sorted((lado * e["calzada"] / 2, lado * (borde + 3)))
        suelo(a, b, -10, 140, .14, "acera", .14)
        y = -8.0
        for edificio in range(8):
            ancho, plantas = azar.randint(3, 5), azar.randint(*e["plantas"])
            tipos = [azar.randint(1, e["pisos"]) for _ in range(2)]
            remate = azar.randint(1, e["remates"])
            giro = math.pi if lado > 0 else 0
            for i in range(ancho):
                cy = y + 1.8 + i * 3.6
                copia(f"{estilo}_bajo_{azar.randint(1, e['bajos'])}", lado * borde, cy, .14, giro, luces=cy < 60)
                for k in range(plantas):
                    copia(f"{estilo}_piso_{tipos[i % 2]}", lado * borde, cy, .14 + 4.2 + k * 3.3, giro, luces=cy < 30 and k < 2)
                copia(f"{estilo}_remate_{remate}", lado * borde, cy, .14 + 4.2 + plantas * 3.3, giro, luces=False)
            alto = .14 + 4.2 + plantas * 3.3
            a, b = sorted((lado * (borde + .02), lado * (borde + 10)))
            p = Pieza()  # medianeras, trasera y azotea del edificio
            p.caja(a, b, y, y + ancho * 3.6, 0, alto, e["pared"], "sf" if lado < 0 else "sa")
            p.objeto("medianera")
            y += ancho * 3.6 + (0 if azar.random() < .7 else 1.2)
    decorado(estilo, e["calzada"] / 2, azar)
    render(ruta, (-1.2, -4, 1.9), (.4, 30, 5.2), focal=24, ancho=1600, alto=900, exposicion=1.2)


def monte(ruta):
    """Carretera de montaña de prueba: santuario, pueblo y bosque."""
    azar = random.Random(3)
    suelo(-4, 4, -10, 160, 0, "asfalto")
    suelo(-70, 70, -10, 160, -.05, "tierra")
    for i in range(420):
        lado, y = azar.choice((-1, 1)), azar.uniform(-4, 150)
        x = 8 + azar.random() ** 1.6 * 50
        if 14 < y < 62 and x < 17:
            continue
        nombre = f"cedro_{azar.randint(1, 2)}" if azar.random() < .6 else f"arce_{azar.randint(1, 2)}"
        o = copia(nombre + ("_lejos" if y > 60 or x > 30 else ""), lado * x, y, -.25, luces=False)
        o.matrix_world = o.matrix_world @ Matrix.Rotation(azar.random() * 6.28, 4, "Z") @ Matrix.Scale(azar.uniform(.8, 1.35), 4)
    for i in range(4):
        copia("torii", 0, 66 + i * 15, 0, -math.pi / 2, luces=False)
        for lado in (-1, 1):
            foco((lado * 5.5, 64 + i * 15, 1), (1, .44, .18), 500)
            copia("farol_piedra", lado * 6, 58 + i * 15, 0, math.pi if lado > 0 else 0, potencia=30)
    for i in range(3):
        for lado in (-1, 1):
            copia(f"casa_madera_{1 + (i + (lado > 0)) % 2}", lado * 10.5, 20 + i * 15, 0, math.pi if lado > 0 else 0, potencia=130)
            foco((lado * 5, 13 + i * 15, 5), CALIDA, 250)
    foco((0, 2, 2), (.9, .95, 1), 400)
    render(ruta, (-1, -4, 1.9), (.4, 30, 4.6), focal=26, ancho=1600, alto=900, exposicion=1.2)


def decorado(estilo, borde, azar):
    """Mobiliario de la calle de prueba, con lo que haya hecho."""
    planes = {"tokio": [("poste_cables", 18, 9), ("farola_tokio", 18, 0), ("bici", 13, 4), ("vending", 26, 15), ("furgoneta", 30, 20), ("moto", 21, 12)],
              "londres": [("farola_londres", 15, 2), ("cabina", 30, 9), ("buzon", 33, 17), ("arbol_urbano_1", 22, 12), ("taxi", 20, 14), ("autobus", 60, 30), ("bolardo", 5, 3)],
              "moderno": [("farola_autopista", 24, 4), ("arbol_urbano_2", 16, 10), ("banco", 21, 13), ("parada_bus", 45, 22), ("taxi", 26, 16)]}
    for nombre, paso, inicio in planes[estilo]:
        for lado in (-1, 1):
            y = inicio + (paso / 2 if lado > 0 else 0)
            while y < 110:
                if nombre not in REGISTRO:
                    foco((lado * borde, y, 5.5), CALIDA, 160)
                    y += paso
                    continue
                if nombre in ("furgoneta", "taxi", "autobus", "moto"):
                    ancho = {"autobus": 1.4, "moto": .5}.get(nombre, 1.0)
                    copia(nombre, lado * (borde - ancho), y, 0, math.pi / 2 * -lado, luces=False)
                else:
                    fondo = 2.2 if nombre == "vending" else .5
                    copia(nombre, lado * (borde + fondo), y, .14, math.pi if lado > 0 else 0, luces=y < 70, potencia=60)
                y += paso


# ---------------------------------------------------------------- salida

def principal():
    argumentos = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if "--calle" in argumentos:
        i = argumentos.index("--calle")
        if argumentos[i + 1] == "monte":
            return monte(argumentos[i + 2])
        return calle(argumentos[i + 1], argumentos[i + 2])
    nombres = list(REGISTRO)
    if "--solo" in argumentos:
        pedidos = argumentos[argumentos.index("--solo") + 1].split(",")
        nombres = [n for n in nombres if any(n == s or (s.endswith("*") and n.startswith(s[:-1])) for s in pedidos)]
    if "--lamina" in argumentos:
        return lamina(argumentos[argumentos.index("--lamina") + 1], nombres)
    datos = {}
    for n in nombres:
        objeto, p, fijos = crea(n)
        objeto.data.calc_loop_triangles()
        cuantos = len(objeto.data.loop_triangles)
        if "alto" in fijos and n.endswith("_lejos"):
            assert cuantos <= 24 or "--cuenta" in argumentos, f"{n}: {cuantos} triángulos"
        v = [w.co for w in objeto.data.vertices]
        datos[n] = {**fijos, "luces": p.luces, **({"anclajes": p.anclajes} if p.anclajes else {}),
                    "min": [round(min(c), 3) for c in ([q.x for q in v], [q.z for q in v], [-q.y for q in v])],
                    "max": [round(max(c), 3) for c in ([q.x for q in v], [q.z for q in v], [-q.y for q in v])]}
        if "--cuenta" in argumentos:
            print(f"  {n}: {cuantos}")
    if "--cuenta" in argumentos:
        return None
    ruta = os.path.join(AQUI, "..", "assets", "juego", "ciudad.pack")
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    temporal = ruta + ".tmp"  # el juego puede estar leyendo el bueno
    empaquetar.guardar(temporal, {n: [crea(n)[0]] for n in nombres}, MATERIALES, datos, sin_oclusion=CRISTALES)
    os.replace(temporal, ruta)
    print(f"{os.path.normpath(ruta)}: {os.path.getsize(ruta) / 1024:.0f} KB, {len(nombres)} piezas")


principal()
