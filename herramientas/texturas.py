"""Genera por programa las texturas de materiales del juego en assets/juego/materiales/*.webp.

    Blender -b --factory-startup --python herramientas/texturas.py -- [nombres] [--laminas CARPETA]

Cada imagen mide 2048×1024: a la izquierda el color (sRGB, con la oclusión fina multiplicada) y a la
derecha R = normal X, G = normal Y (hacia arriba, OpenGL) y B = rugosidad. Todas se repiten sin costura:
el ruido se filtra en frecuencia y las piezas y los sellos dan la vuelta por los bordes.
Dentro del script todo va en metros; X crece a la derecha e Y hacia abajo. Necesita `cwebp`.
"""
import os
import subprocess
import sys
import tempfile
import time
import zlib
from concurrent.futures import ThreadPoolExecutor

import numpy as np

N = 1024
SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "juego", "materiales")
F = np.float32


def suave(a, b, x):
    """Paso suave de 0 (en a) a 1 (en b); con a > b baja."""
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mezcla(a, b, t):
    return np.asarray(a, F) * (1 - t[..., None]) + np.asarray(b, F) * t[..., None]


def lineal(c):
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def caja(lx, ly, hw, hh, r):
    """Distancia con signo a un rectángulo de esquinas redondas (negativa dentro)."""
    qx, qy = np.abs(lx) - hw + r, np.abs(ly) - hh + r
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r


class Lienzo:
    def __init__(self, nombre, lado):
        self.rng = np.random.default_rng(zlib.crc32(nombre.encode()))
        self.L, self.px = lado, lado / N
        eje = (np.arange(N, dtype=F) + 0.5) * self.px
        self.X, self.Y = np.meshgrid(eje, eje)
        self.fx = np.fft.rfftfreq(N, self.px).astype(F)[None, :]
        self.fy = np.fft.fftfreq(N, self.px).astype(F)[:, None]

    def ruido(self, grueso, fino, caida=1.0, estira=(1, 1)):
        """Ruido periódico de desviación 1 con longitudes de onda entre `grueso` y `fino` (metros)."""
        f = np.hypot(self.fx * estira[0], self.fy * estira[1])
        f[0, 0] = 1
        filtro = f ** -caida * np.exp(-(f * fino) ** 2 / 2) * (1 - np.exp(-(f * grueso) ** 2 * 1.5))
        filtro[0, 0] = 0
        n = np.fft.irfft2(np.fft.rfft2(self.rng.standard_normal((N, N), F)) * filtro, s=(N, N))
        return (n / n.std()).astype(F)

    def difumina(self, a, sigma):
        g = np.exp(-2 * (np.pi * sigma) ** 2 * (self.fx ** 2 + self.fy ** 2))
        return np.fft.irfft2(np.fft.rfft2(a) * g, s=(N, N)).astype(F)

    def celdas(self, nx, ny, desorden=0.9, dx=0, dy=0):
        """Voronoi periódico, en celdas: distancia a la semilla y al borde, número de celda y vector local."""
        u, v = (self.X + dx) / self.L * nx, (self.Y + dy) / self.L * ny
        iu, iv = np.floor(u).astype(np.int32), np.floor(v).astype(np.int32)
        su, sv = (0.5 + (self.rng.random((2, ny * nx), F) - 0.5) * desorden)
        d1 = np.full((N, N), 9, F)
        borde, quien, lx, ly = d1.copy(), np.zeros((N, N), np.int32), d1.copy(), d1.copy()
        vecinas = []
        for j in (-1, 0, 1):
            for i in (-1, 0, 1):
                k = (iv + j) % ny * nx + (iu + i) % nx
                ex, ey = u - (iu + i) - su[k], v - (iv + j) - sv[k]
                d = np.sqrt(ex * ex + ey * ey)
                vecinas.append((ex, ey, d))
                cerca = d < d1
                d1 = np.where(cerca, d, d1)
                quien = np.where(cerca, k, quien)
                lx, ly = np.where(cerca, ex, lx), np.where(cerca, ey, ly)
        for ex, ey, d in vecinas:
            entre = np.hypot(ex - lx, ey - ly)
            borde = np.where(entre > 1e-3, np.minimum(borde, (d * d - d1 * d1) / (2 * np.maximum(entre, 1e-3))), borde)
        return d1, borde, quien, lx, ly

    def hiladas(self, altos, anchos, desfases, x=None, y=None):
        """Reparto en hiladas: número de pieza, posición desde su centro y medios lados."""
        x, y = self.X if x is None else x, self.Y if y is None else y
        cy = np.concatenate([[0], np.cumsum(altos)])
        y = y % self.L
        fila = np.clip(np.searchsorted(cy, y, "right") - 1, 0, len(altos) - 1)
        quien, lx, hw = np.zeros((N, N), np.int32), np.zeros((N, N), F), np.zeros((N, N), F)
        total = 0
        for f, (w, des) in enumerate(zip(anchos, desfases)):
            m = fila == f
            cx = np.concatenate([[0], np.cumsum(w)])
            xf = (x[m] + des) % self.L
            i = np.clip(np.searchsorted(cx, xf, "right") - 1, 0, len(w) - 1)
            quien[m], lx[m], hw[m] = total + i, xf - (cx[i] + cx[i + 1]) / 2, np.asarray(w)[i] / 2
            total += len(w)
        hh = (np.asarray(altos, F) / 2)[fila]
        ly = (y - ((cy[:-1] + cy[1:]) / 2)[fila]).astype(F)
        return quien, lx, ly, hw, hh

    def azar(self, quien, a=0.0, b=1.0):
        """Un valor al azar por pieza."""
        return self.rng.uniform(a, b, int(quien.max()) + 1).astype(F)[quien]

    def baraja(self, n, quien):
        """Muestrea `n` con un salto distinto por pieza: cada una tiene su propio dibujo."""
        i, j = np.ogrid[:N, :N]
        k = int(quien.max()) + 1
        return n[(i + self.rng.integers(0, N, k)[quien]) % N, (j + self.rng.integers(0, N, k)[quien]) % N]

    def inclina(self, quien, lx, ly, pendiente):
        return lx * self.azar(quien, -pendiente, pendiente) + ly * self.azar(quien, -pendiente, pendiente)

    def sellos(self, cuantos, r0, r1):
        """Huecos cuadrados repartidos al azar: índices (dan la vuelta), posición local y radio."""
        for _ in range(cuantos):
            cx, cy, r = self.rng.uniform(0, self.L), self.rng.uniform(0, self.L), self.rng.uniform(r0, r1)
            m = min(r * 1.5, self.L / 2 - self.px)
            i = np.arange(int((cy - m) / self.px), int((cy + m) / self.px) + 1)
            j = np.arange(int((cx - m) / self.px), int((cx + m) / self.px) + 1)
            lx, ly = np.meshgrid((j + 0.5) * self.px - cx, (i + 0.5) * self.px - cy)
            yield np.ix_(i % N, j % N), lx.astype(F), ly.astype(F), r

    def grietas(self, n, ondula, ancho, cuanto):
        """Red de grietas interrumpida: 1 en el centro de la grieta. `cuanto` = fracción que queda visible."""
        celda = self.L / n
        dx, dy = (self.ruido(celda, celda / 9, 1.5) * ondula for _ in "xy")
        d = self.celdas(n, n, 0.95, dx, dy)[1] * celda
        puerta = self.ruido(self.L / 2, self.L / 12, 1)
        corte = np.quantile(puerta, 1 - cuanto)
        g = suave(corte, corte + 0.5, puerta)
        return suave(ancho, ancho * 0.3, d / np.maximum(g, 0.02)) * (g > 0)

    def oclusion(self, h, fuerza, radios=(1.5, 4, 10)):
        """Oscurece lo que queda por debajo de su entorno a varias escalas (radios en píxeles)."""
        o = np.ones((N, N), F)
        for r in radios:
            o -= np.clip((self.difumina(h, r * self.px) - h) / (r * self.px), -0.08, 1.2) * fuerza
        return np.clip(o, 0.12, 1.12)

    def normal(self, h):
        gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * self.px)
        gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2 * self.px)
        n = np.stack([-gx, -gy, np.ones_like(h)], -1)
        return n / np.linalg.norm(n, axis=-1, keepdims=True)


# ------------------------------------------------------------------ materiales
# Cada uno devuelve color sRGB, altura (m), rugosidad y fuerza de la oclusión.

def hormigon(t):
    q, lx, ly, hw, hh = t.hiladas([1.0] * 3, [[1.5, 1.5]] * 3, [0, 0, 0])
    nube, medio, grano = t.ruido(1.2, 0.05, 1.3), t.ruido(0.2, 0.01, 1), t.ruido(0.02, 0.003, 0.3)
    borde = -caja(lx, ly, hw, hh, 0.001) + 0.0012 * t.ruido(0.3, 0.01)
    junta = suave(0.006, 0.001, borde)
    rebaba = suave(0.02, 0.006, borde) * suave(-0.3, 1.2, medio)
    # Veta de la tabla del encofrado, muy leve, y tongadas de vertido.
    veta = t.baraja(t.ruido(0.05, 0.004, 0.6, (1, 30)), q)
    tongada = t.ruido(0.5, 0.012, 1.2, (14, 1))
    d1, _, k, *_ = t.celdas(110, 110)
    tam = t.azar(k) ** 11 * 0.75 * suave(-0.9, 1.3, t.ruido(0.6, 0.1, 1))
    coquera = suave(1.0, 0.45, d1 / np.maximum(tam, 1e-3)) * (tam > 0.05)
    # Conos de los latiguillos: cuatro por panel.
    ax, ay = np.abs(lx) - 0.45, np.abs(ly) - 0.27
    r = np.hypot(ax, ay)
    cono = suave(0.017, 0.012, r)
    chorro = t.ruido(0.12, 0.012, 0.8, (1, 28)) * 0.6 + t.ruido(0.5, 0.05, 1, (1, 9)) * 0.6
    bajo_cono = suave(0.02, 0.0, np.abs(ax + 0.004 * medio)) * suave(0.0, 0.03, ay) * suave(0.36, 0.05, ay)
    h = (nube * 0.0012 + medio * 0.00015 + grano * 0.0001 + veta * 0.00012 + tongada * 0.0002
         + t.azar(q, -0.0012, 0.0012) + rebaba * 0.0011 - junta * 0.004 - coquera * 0.004 - cono * 0.010)
    c = 0.565 + 0.028 * nube + 0.018 * medio + 0.016 * grano + 0.012 * veta + 0.016 * tongada + t.azar(q, -0.025, 0.025)
    color = c[..., None] * np.array([1.0, 0.975, 0.93], F)
    color = mezcla(color, (0.34, 0.325, 0.30), 0.42 * suave(0.2, 2.2, chorro))
    color = mezcla(color, (0.70, 0.69, 0.66), 0.30 * suave(0.7, 2.4, -chorro))
    color = mezcla(color, (0.40, 0.31, 0.23), 0.30 * bajo_cono)
    color *= (1 - 0.35 * junta - 0.30 * coquera - 0.45 * cono)[..., None]
    return color, h, 0.80 + 0.04 * medio + 0.05 * suave(0, 2, chorro) - 0.05 * suave(0.5, 2, nube), 0.55


def ladrillo(t):
    m = 2 / 6
    q, lx, ly, hw, hh = t.hiladas([2 / 26] * 26, [[m * 2 / 3, m / 3] * 6] * 26, [0, m / 2] * 13)
    ondula = t.ruido(0.05, 0.006, 1)
    lx = lx + 0.0011 * t.ruido(0.06, 0.006, 1) + t.azar(q, -0.002, 0.002)
    ly = ly + 0.0011 * ondula + t.azar(q, -0.0013, 0.0013) + lx * t.azar(q, -0.008, 0.008)
    d = caja(lx, ly, hw - 0.0055 + t.azar(q, -0.0012, 0.001), hh - 0.0055, 0.004) + 0.0016 * np.maximum(t.ruido(0.05, 0.010, 1), 0) ** 2
    cara = suave(0.0015, -0.0035, d)
    medio, grano = t.baraja(t.ruido(0.09, 0.008, 1.1), q), t.ruido(0.012, 0.002, 0.2)
    poro = suave(1.5, 2.6, t.ruido(0.012, 0.004, 0.2)) * cara
    pliegue = suave(1.7, 2.8, t.baraja(t.ruido(0.05, 0.005, 0.8, (4, 1)), q)) * cara
    h = (cara * (0.0065 + t.azar(q, -0.0014, 0.0014)) + t.inclina(q, lx, ly, 0.018) * cara
         + cara * medio * 0.00026 + grano * (0.00014 + 0.00022 * (1 - cara)) - poro * 0.0022 - pliegue * 0.0012)
    # Gault amarillo, pardo, rosado, gris y alguno requemado; poco saturados porque el juego los tiñe.
    tonos = np.array([(.65, .59, .485), (.595, .53, .435), (.615, .53, .46), (.56, .515, .455), (.69, .64, .545), (.415, .37, .33)], F)
    cual = t.rng.choice(6, q.max() + 1, p=[.30, .26, .15, .13, .10, .06])
    color = tonos[cual][q] * (1 + t.azar(q, -0.09, 0.09))[..., None]
    color = color * (1 + 0.055 * medio + 0.045 * grano)[..., None]
    humo = suave(0.1, 1.8, t.baraja(t.ruido(0.16, 0.02, 1.2), q)) * t.azar(q) ** 1.5
    color = mezcla(color, (.30, .265, .235), 0.6 * humo)
    color = mezcla(color, (.31, .27, .23), 0.45 * np.maximum(poro, pliegue))
    ceniza = suave(2.3, 3.0, t.ruido(0.01, 0.003, 0.1)) * cara
    color = mezcla(color, (.17, .15, .14), 0.75 * ceniza)
    mortero = np.array([.60, .57, .515], F) * (1 + 0.07 * grano + 0.06 * t.ruido(0.3, 0.02, 1))[..., None]
    color = mezcla(mortero, color, suave(0.001, -0.0012, d))
    hollin = t.ruido(1.0, 0.03, 1.2) * 0.6 + t.ruido(0.3, 0.03, 1, (1, 6)) * 0.5
    color *= (1 - 0.17 * suave(0, 2.2, hollin) + 0.05 * suave(0, 2, -hollin))[..., None]
    return color, h, 0.90 - 0.05 * cara + 0.03 * medio - 0.05 * humo, 0.6


def piedra(t):
    filas = 10
    anchos, desfases = [], []
    for f in range(filas):
        w = t.rng.uniform(0.75, 1.25, 5)
        anchos.append(w / w.sum() * t.L)
        desfases.append((f % 2) * 0.3 + t.rng.uniform(-0.05, 0.05))
    q, lx, ly, hw, hh = t.hiladas([t.L / filas] * filas, anchos, desfases)
    mella = np.maximum(t.ruido(0.07, 0.016, 1.2) - 1.0, 0)
    d = caja(lx, ly + 0.0008 * t.ruido(0.1, 0.01), hw - 0.003, hh - 0.003, 0.003) + 0.0035 * mella
    cara, chaflan = suave(0.002, -0.003, d), suave(0.0, -0.012, d)
    nube, medio, grano = t.baraja(t.ruido(0.4, 0.02, 1.3), q), t.baraja(t.ruido(0.06, 0.008, 1), q), t.ruido(0.015, 0.003, 0.3)
    # Labra: golpes de cincel casi paralelos, con dirección propia en cada sillar.
    ang = t.azar(q, -0.5, 0.5) + 1.2
    labra = np.sin((lx * np.cos(ang) + ly * np.sin(ang)) * 2 * np.pi / 0.017 + medio * 1.6) * suave(-1.0, 1.4, t.ruido(0.3, 0.03, 1)) * t.azar(q)
    veta = t.baraja(t.ruido(0.08, 0.006, 1, (7, 1)), q)
    poro = suave(2.4, 3.6, t.baraja(t.ruido(0.04, 0.010, 0.7), q) + 0.5 * nube) * cara
    h = (cara * 0.004 + chaflan * 0.002 + cara * (t.azar(q, -0.0013, 0.0013) + t.inclina(q, lx, ly, 0.006) + nube * 0.0010
         + medio * 0.00022 + labra * 0.00030 + veta * 0.00012) + grano * 0.0001 - poro * 0.0025)
    tonos = np.array([(.70, .655, .565), (.665, .63, .56), (.72, .665, .555), (.62, .59, .53)], F)
    color = tonos[t.rng.integers(0, 4, q.max() + 1)][q] * (1 + t.azar(q, -0.08, 0.06))[..., None]
    color *= (1 + 0.045 * nube + 0.025 * medio + 0.018 * grano + 0.03 * veta + 0.012 * labra)[..., None]
    chorro = t.ruido(0.25, 0.02, 1.1, (1, 9)) * 0.45 + t.ruido(1.2, 0.03, 1.2) * 0.75
    junto = suave(-0.05, 0.0, d + 0.008 * medio)
    hollin = np.clip(0.52 * suave(-0.2, 2.6, chorro) + 0.36 * junto * suave(-1, 1.5, chorro) + 0.4 * poro, 0, 1)
    color = mezcla(color, (.215, .20, .185), 0.85 * hollin)
    color = mezcla(np.array([.44, .42, .375], F) * (1 + 0.08 * grano)[..., None], color, suave(0.0015, -0.001, d))
    return color, h, 0.84 + 0.03 * medio - 0.05 * labra * 0.3 + 0.06 * hollin, 0.55


def enlucido(t):
    nube, medio, grano = t.ruido(1.5, 0.08, 1.4), t.ruido(0.15, 0.012, 1.1), t.ruido(0.016, 0.004, 0.4)
    llana = t.ruido(0.5, 0.03, 1.5, (2, 1))
    fisura = t.grietas(4, 0.08, 0.0042, 0.55)
    # El desconchado nace alrededor de las fisuras y en zonas húmedas.
    campo = t.ruido(0.45, 0.03, 1.7) + 0.10 * t.ruido(0.05, 0.010, 1) + 5 * t.difumina(fisura, 0.03)
    c1, c2 = np.quantile(campo, [0.968, 0.986])
    pintura = suave(c1, c1 + 0.06, campo)  # falta la pintura
    yeso = suave(c2, c2 + 0.10, campo)     # falta también el enlucido
    borde = suave(c1 - 0.5, c1, campo) * (1 - pintura)
    h = (nube * 0.0016 + llana * 0.0004 + medio * 0.00012 + grano * 0.00016 * (1 - pintura)
         + borde * 0.0006 - pintura * 0.0009 - yeso * (0.0035 - 0.0008 * t.ruido(0.03, 0.005, 0.7)) - fisura * 0.0022)
    c = 0.735 + 0.018 * nube + 0.010 * medio + 0.006 * grano + 0.008 * llana
    color = c[..., None] * np.array([1, .98, .935], F)
    vieja = np.array([.63, .625, .585], F) * (1 + 0.04 * medio)[..., None]
    color = mezcla(color, vieja, pintura)
    color = mezcla(color, np.array([.50, .455, .39], F) * (1 + 0.10 * t.ruido(0.02, 0.004, 0.4))[..., None], yeso)
    chorro = t.ruido(0.2, 0.012, 0.9, (1, 22)) * 0.7 + t.ruido(1.0, 0.06, 1.1) * 0.6
    color = mezcla(color, (.36, .345, .31), 0.40 * suave(0.1, 2.4, chorro))
    color = mezcla(color, (.43, .44, .34), 0.22 * suave(0.8, 2.6, t.ruido(0.8, 0.02, 1.2)))
    color *= (1 - 0.5 * fisura - 0.08 * borde)[..., None]
    return color, h, 0.66 + 0.04 * medio + 0.22 * np.maximum(pintura, yeso) + 0.08 * suave(0, 2, chorro), 0.6


def azulejo(t):
    q, lx, ly, hw, hh = t.hiladas([0.05] * 30, [[0.1] * 15] * 30, [0, 0.05] * 15)
    lx, ly = lx + t.azar(q, -0.0006, 0.0006), ly + t.azar(q, -0.0004, 0.0004)
    d = caja(lx, ly, hw - 0.0025, hh - 0.0025, 0.0025)
    cara = suave(0.0008, -0.0022, d)
    onda, grano = t.baraja(t.ruido(0.05, 0.010, 1.2), q), t.ruido(0.008, 0.002, 0.2)
    panza = (1 - (lx / hw) ** 2) * 0.00035 + (1 - (ly / hh) ** 2) * 0.00030
    h = cara * (0.0024 + panza + t.azar(q, -0.0003, 0.0003) + t.inclina(q, lx, ly, 0.016) + onda * 0.00007) + (1 - cara) * grano * 0.00022
    # Esmalte de horno: más oscuro donde se acumula y tostado en los cantos.
    color = np.array([.62, .575, .50], F) * (1 + t.azar(q, -0.11, 0.09))[..., None]
    color = mezcla(color, (.47, .40, .33), t.azar(q) ** 3 * 0.75)
    color *= (1 + 0.035 * onda)[..., None]
    color = mezcla(color, (.43, .34, .26), 0.45 * suave(-0.006, -0.001, d + 0.0012 * onda))
    mota = suave(2.2, 2.9, t.baraja(t.ruido(0.007, 0.003, 0.1), q))
    color = mezcla(color, (.26, .20, .16), 0.55 * mota)
    mugre = t.ruido(0.4, 0.02, 1, (1, 8)) * 0.6 + t.ruido(0.7, 0.03, 1.1) * 0.7
    junta = np.array([.42, .41, .385], F) * (1 + 0.07 * grano - 0.13 * suave(-0.5, 2, mugre))[..., None]
    color = mezcla(junta, color, suave(0.0006, -0.0012, d))
    color *= (1 - 0.14 * suave(0.2, 2.3, mugre))[..., None]
    r = 0.13 + t.azar(q, 0, 0.07) + 0.02 * onda + 0.20 * suave(0.2, 2.3, mugre)
    return color, h, 0.88 * (1 - cara) + r * cara, 0.5


def madera(t):
    n = 14
    anchos = t.rng.uniform(0.85, 1.15, n)
    anchos = anchos / anchos.sum() * t.L
    # Tablas = hiladas giradas: se reparte sobre Y y se usan los ejes cambiados.
    largos = [[t.L]] * n
    q, ly, lx, hh, hw = t.hiladas(anchos, largos, t.rng.uniform(0, t.L, n), x=t.Y, y=t.X)
    canto = hw - np.abs(lx) + 0.0008 * t.ruido(0.4, 0.01, 1, (1, 6))
    testa = hh - np.abs(ly)
    borde = np.minimum(canto, np.where(t.azar(q) > 0.45, testa, 1))
    hueco = suave(0.0045, 0.0015, borde)
    deriva = t.baraja(t.ruido(0.5, 0.03, 1.5, (1, 5)), q)
    # Anillos de corte tangencial: la distancia a la médula dibuja las llamas.
    fase = np.hypot(lx - t.azar(q, -0.05, 0.05), 0.030 + 0.016 * deriva) + 0.0012 * t.baraja(t.ruido(0.1, 0.006, 1, (1, 12)), q)
    nudo = np.zeros((N, N), F)
    for ij, sx, sy, r in t.sellos(16, 0.010, 0.022):
        e = np.hypot(sx, sy * 0.7) / r
        nudo[ij] = np.maximum(nudo[ij], suave(1.15, 0.75, e))
        fase[ij] += 0.022 * np.exp(-e * e * 1.6) * suave(1.45, 0.9, np.maximum(np.abs(sx), np.abs(sy)) / r)
    anillo = 0.5 + 0.5 * np.sin(fase * 2 * np.pi / 0.0085)
    anillo = anillo ** 1.8
    fibra = t.baraja(t.ruido(0.02, 0.003, 0.4, (1, 45)), q)
    raja = suave(2.0, 2.7, t.baraja(t.ruido(0.03, 0.005, 0.5, (1, 38)), q))
    h = (t.azar(q, -0.0016, 0.0016) + t.azar(q, -0.05, 0.05) * lx - (lx / hw) ** 2 * t.azar(q, -0.001, 0.0016)
         + anillo * 0.00065 + fibra * 0.00028 - raja * 0.0024 - hueco * 0.009 + nudo * 0.0006)
    tonos = np.array([(.50, .455, .40), (.46, .42, .375), (.53, .465, .385), (.42, .375, .325), (.485, .425, .35)], F)
    color = tonos[t.rng.integers(0, 5, q.max() + 1)][q] * (1 + t.azar(q, -0.10, 0.10))[..., None]
    color *= (1.04 - 0.30 * anillo + 0.065 * fibra + 0.05 * deriva)[..., None]
    gris = suave(-0.6, 1.8, t.ruido(0.8, 0.02, 1.1, (1, 3)))
    color = mezcla(color, color.mean(-1, keepdims=True) * np.array([1.08, 1.05, 0.99], F), 0.6 * gris)
    color = mezcla(color, (.17, .13, .10), 0.62 * nudo)
    color = mezcla(color, (.12, .10, .085), np.clip(0.75 * raja + 0.92 * hueco, 0, 1))
    # Clavos cada metro con su chorretón de óxido.
    cx, cy = np.abs(lx) - hw * 0.55, (t.Y + 0.004 * t.azar(q, -1, 1)) % 1.0 - 0.5
    clavo = suave(0.005, 0.003, np.hypot(cx, cy))
    lloro = suave(0.006, 0.0, np.abs(cx + 0.0015 * deriva)) * suave(-0.004, 0.01, cy) * suave(0.13, 0.01, cy)
    color = mezcla(color, (.20, .135, .09), np.maximum(0.45 * lloro, 0.9 * clavo))
    h -= clavo * 0.0012
    return color, h, 0.84 + 0.05 * fibra * 0.5 - 0.06 * anillo - 0.15 * clavo, 0.6


def rayas(t, cuantas, largo, ancho):
    """Arañazos rectos casi horizontales o en diagonal; dan la vuelta por los bordes."""
    s = np.zeros((N, N), F)
    for _ in range(cuantas):
        a, l = t.rng.normal(0, 0.5) + t.rng.integers(0, 2) * 1.57, t.rng.uniform(0.2, 1) * largo
        p = np.arange(0, l, t.px * 0.5)
        x = (t.rng.uniform(0, t.L) + p * np.cos(a)) / t.px
        y = (t.rng.uniform(0, t.L) + p * np.sin(a) + 0.02 * (p / largo) ** 2) / t.px
        fuerza = np.sin(np.pi * p / l) * t.rng.uniform(0.3, 1)
        i, j = np.floor(y).astype(int), np.floor(x).astype(int)
        for di in (0, 1):
            for dj in (0, 1):
                peso = np.abs(1 - di - (y - i)) * np.abs(1 - dj - (x - j))
                np.maximum.at(s, ((i + di) % N, (j + dj) % N), (fuerza * peso).astype(F))
    return np.clip(t.difumina(s, ancho) * 2.2, 0, 1)


def metal_pintado(t):
    piel, abolla, medio = t.ruido(0.012, 0.004, 0.3), t.ruido(0.8, 0.12, 1.6), t.ruido(0.2, 0.012, 1.1)
    campo = t.ruido(0.3, 0.02, 1.4) + 0.14 * t.ruido(0.03, 0.008, 0.9)
    c = np.quantile(campo, 0.991)
    salta = suave(c, c + 0.10, campo)
    halo = suave(c - 0.55, c + 0.05, campo) * (1 - salta)
    puntos = suave(3.0, 3.5, t.ruido(0.02, 0.006, 0.3) + 0.5 * medio)
    raya = rayas(t, 110, 0.35, 0.0009)
    oxido = t.ruido(0.03, 0.004, 0.6)
    # El óxido llora hacia abajo: arrastre de los desconchones en columnas.
    lloro, resto = np.zeros((N, N), F), np.maximum(salta, puntos) * suave(-0.5, 1, t.ruido(0.05, 0.008, 0.5, (1, 20)))
    for k in range(7):
        lloro += np.roll(resto, 2 ** k, 0) * (0.62 ** k)
        resto = 0.5 * (resto + np.roll(resto, 2 ** k, 0))
    lloro = np.clip(t.difumina(lloro, 0.002), 0, 1)
    h = (abolla * 0.0020 + piel * 0.000035 + medio * 0.00008 + halo * 0.00035 - salta * (0.0004 - 0.0002 * oxido)
         - puntos * 0.0002 - raya * 0.0002)
    color = (0.60 + 0.012 * abolla + 0.012 * medio + 0.004 * piel)[..., None] * np.array([1, 1.0, .985], F)
    mugre = t.ruido(0.3, 0.012, 0.9, (1, 16)) * 0.6 + t.ruido(0.9, 0.05, 1.1) * 0.6
    color = mezcla(color, (.29, .275, .25), 0.36 * suave(0.1, 2.3, mugre))
    color = mezcla(color, (.70, .70, .69), 0.45 * raya)
    color = mezcla(color, (.40, .245, .145), np.clip(0.55 * lloro + 0.35 * halo ** 2, 0, 1))
    roja = np.array([.32, .175, .105], F) * (1 + 0.22 * oxido)[..., None]
    color = mezcla(color, roja, np.maximum(salta, 0.8 * puntos))
    r = 0.36 + 0.03 * medio + 0.22 * suave(0.1, 2.3, mugre) + 0.12 * raya
    return color, h, r + (0.88 - r) * np.maximum(salta, 0.6 * lloro), 0.5


def galvanizado(t):
    dx, dy = t.ruido(0.05, 0.008, 1) * 0.0022, t.ruido(0.05, 0.008, 1) * 0.0022
    _, _, q, lx, ly = t.celdas(74, 74, 1.0, dx, dy)
    _, _, q2, mx, my = t.celdas(150, 150, 1.0, dx, dy)
    chico = t.azar(q) > 0.55  # unas flores grandes y otras partidas en pequeñas
    q, lx, ly = np.where(chico, q2 + q.max() + 1, q), np.where(chico, mx, lx), np.where(chico, my, ly)
    a = t.azar(q, 0, np.pi)
    # Dendritas: rayado fino en la dirección del cristal.
    pluma = np.sin((lx * np.cos(a) + ly * np.sin(a)) * 24 + np.abs(-lx * np.sin(a) + ly * np.cos(a)) * 17)
    brillo, medio, nube = t.azar(q, -1, 1), t.ruido(0.1, 0.008, 1), t.ruido(1.0, 0.06, 1.2)
    raya = rayas(t, 240, 0.45, 0.0008)
    h = nube * 0.0010 + medio * 0.00006 + brillo * 0.00004 + pluma * 0.00002 - raya * 0.00016
    h += (lx * np.cos(a) + ly * np.sin(a)) * 0.00006
    c = 0.60 + 0.065 * brillo + 0.020 * pluma + 0.018 * medio + 0.02 * nube
    color = c[..., None] * np.array([.975, 1.0, 1.02], F)
    blanco = suave(1.0, 2.6, t.ruido(0.3, 0.008, 1.0) + 0.3 * medio)
    color = mezcla(color, (.76, .77, .765), 0.45 * blanco)
    mugre = t.ruido(0.25, 0.012, 0.9, (1, 18)) * 0.6 + t.ruido(0.8, 0.04, 1.1) * 0.6
    color = mezcla(color, (.31, .30, .28), 0.42 * suave(0.2, 2.3, mugre))
    color = mezcla(color, (.80, .81, .82), 0.35 * raya)
    r = 0.42 + 0.07 * t.azar(q, -1, 1) + 0.02 * medio + 0.28 * blanco + 0.18 * suave(0.2, 2.3, mugre) - 0.08 * raya
    return color, h, r, 0.4


def asfalto(t):
    nube, medio, fino = t.ruido(1.6, 0.1, 1.2), t.ruido(0.25, 0.02, 1), t.ruido(0.02, 0.006, 0.2)
    parche, canto = np.zeros((N, N), F), np.zeros((N, N), F)
    tiembla = 0.012 * t.ruido(0.4, 0.04, 1.3)
    for cx, cy, a, b in ((1.05, 0.95, 0.62, 0.36), (2.95, 2.75, 0.34, 0.66)):
        d = caja((t.X - cx + 2) % 4 - 2 + tiembla, (t.Y - cy + 2) % 4 - 2 + tiembla, a, b, 0.03)
        parche = np.maximum(parche, suave(0.006, -0.006, d))
        canto = np.maximum(canto, suave(0.022, 0.012, np.abs(d) + 0.004 * medio))
    # Árido grueso y fino; el tránsito descubre más piedra en unas zonas que en otras.
    d1, _, q, *_ = t.celdas(300, 300)
    e1, _, p, *_ = t.celdas(470, 470)
    visto = 0.62 + 0.13 * nube - 0.20 * parche
    grueso = suave(0.62, 0.30, d1) * suave(-0.08, 0.08, visto - t.azar(q))
    menudo = suave(0.62, 0.25, e1) * suave(-0.1, 0.1, 0.55 - t.azar(p)) * (1 - grueso)
    lisa = t.grietas(3, 0.065, 0.022, 0.62)
    fisura = t.grietas(12, 0.022, 0.009, 0.24)
    fisura *= (1 - parche) * (1 - lisa)
    brea = np.maximum(lisa, canto * suave(-0.5, 0.9, t.ruido(0.5, 0.03, 1)))
    h = (nube * 0.0022 + medio * 0.0002 + fino * 0.0002 + (grueso * 0.0017 + menudo * 0.0009) * (1 - 0.88 * brea)
         + brea * 0.0012 - fisura * 0.0045 + parche * 0.0015)
    piedra_g = 0.36 + 0.16 * t.azar(q) ** 2 + 0.05 * t.azar(q, -1, 1)
    piedra_m = 0.33 + 0.12 * t.azar(p) ** 2
    c = 0.215 + 0.012 * fino + 0.010 * medio
    c = c + (piedra_g - c) * grueso * 0.80 + (piedra_m - c) * menudo * 0.65
    c *= 1 + 0.045 * nube + 0.03 * medio - 0.02 * parche
    tinte = t.azar(q, -1, 1) * grueso * 0.035
    color = np.stack([c * (1.0 + tinte), c * 0.985, c * (0.965 - tinte)], -1)
    polvo = suave(0.4, 2.4, t.ruido(0.8, 0.02, 1.1))
    color = mezcla(color, (.37, .35, .315), 0.20 * polvo)
    aceite = np.zeros((N, N), F)
    for ij, sx, sy, r in t.sellos(34, 0.03, 0.15):
        e = np.hypot(sx, sy) / r + 0.16 * medio[ij]
        aceite[ij] = np.maximum(aceite[ij], suave(1.0, 0.25, e) * t.rng.uniform(0.25, 0.9))
    color *= (1 - 0.30 * aceite)[..., None]
    color = mezcla(color, (.135, .135, .14), 0.72 * brea)
    color = mezcla(color, (.10, .095, .09), 0.75 * fisura)
    r = 0.86 - 0.10 * grueso + 0.03 * medio + 0.05 * polvo - 0.17 * aceite - 0.05 * parche
    r = np.clip(r + (0.58 - r) * brea * 0.9, 0.55, 0.95)
    lin = lineal(color)
    return srgb(lin * 0.062 / lin.mean()), h, r, 0.42


def acera(t):
    # 3 m no es múltiplo de 0,9: cada hilada mezcla losas de 0,9 y de 0,6 a mata junta.
    ordenes = [[.9, .6, .9, .6], [.6, .9, .6, .9], [.9, .9, .6, .6], [.6, .9, .9, .6], [.9, .6, .6, .9]]
    q, lx, ly, hw, hh = t.hiladas([0.6] * 5, ordenes, [0.0, 0.33, 0.75, 0.21, 0.48])
    nube, medio, grano = t.baraja(t.ruido(0.7, 0.03, 1.2), q), t.ruido(0.12, 0.01, 1), t.ruido(0.012, 0.003, 0.2)
    mella = np.maximum(t.ruido(0.08, 0.018, 1.2) - 1.3, 0)
    d = caja(lx, ly + lx * t.azar(q, -0.003, 0.003), hw - 0.003 + t.azar(q, -0.0015, 0.001), hh - 0.003, 0.006) + 0.006 * mella
    cara = suave(0.001, -0.007, d)
    # Dos losas partidas, con la grieta cosida a su diagonal.
    rota = np.isin(q, t.rng.choice(q.max() + 1, 3, replace=False))
    a = t.azar(q, -0.9, 0.9)
    parte = suave(0.0045, 0.001, np.abs(lx * np.cos(a) + ly * np.sin(a) * 0.8 + 0.018 * t.ruido(0.5, 0.03, 1.7))) * rota * cara
    d1, _, k, *_ = t.celdas(330, 330)
    arido = suave(0.6, 0.25, d1) * (t.azar(k) < 0.42)
    poro = suave(1.9, 2.7, t.ruido(0.016, 0.005, 0.3))
    h = (cara * (0.007 + t.azar(q, -0.002, 0.002) + t.inclina(q, lx, ly, 0.005) + nube * 0.0006) + medio * 0.00025
         + grano * 0.0002 + arido * 0.00045 * cara - poro * 0.0012 * cara - parte * 0.004)
    tonos = np.array([(.505, .49, .455), (.475, .465, .44), (.535, .51, .465), (.455, .435, .405)], F)
    color = tonos[t.rng.integers(0, 4, q.max() + 1)][q] * (1 + t.azar(q, -0.07, 0.07))[..., None]
    color *= (1 + 0.045 * nube + 0.03 * medio + 0.045 * grano)[..., None]
    color = mezcla(color, (np.array([.62, .59, .54], F) * (0.65 + 0.5 * t.azar(k))[..., None]), 0.42 * arido)
    pisado = suave(-0.4, 2.0, t.ruido(1.0, 0.04, 1.1))
    color = mezcla(color, (.29, .275, .25), 0.34 * pisado + 0.22 * suave(-0.035, 0, d + 0.012 * medio))
    chicle = np.zeros((N, N), F)
    for ij, sx, sy, r in t.sellos(120, 0.007, 0.019):
        e = np.hypot(sx, sy * t.rng.uniform(0.75, 1.3)) / r + 0.20 * medio[ij]
        m = suave(1.0, 0.72, e)
        tono = np.array([.25, .24, .225] if t.rng.random() < 0.72 else [.60, .575, .545], F)
        fuerza = t.rng.uniform(0.5, 0.95)
        color[ij] = mezcla(color[ij], tono, m * fuerza)
        chicle[ij] = np.maximum(chicle[ij], m * fuerza)
    h += chicle * 0.0009
    tierra_j = np.array([.235, .215, .18], F) * (1 + 0.14 * grano)[..., None]
    musgo = suave(0.4, 1.8, t.ruido(0.3, 0.02, 1))
    tierra_j = mezcla(tierra_j, (.20, .225, .125), 0.6 * musgo)
    color = mezcla(tierra_j, color, suave(0.0015, -0.002, d))
    color = mezcla(color, (.17, .16, .145), 0.75 * parte)
    r = 0.86 + 0.03 * medio - 0.09 * pisado * cara - 0.16 * chicle
    return color, h, r, 0.5


def hojas(t, color, h, rug, cuantas, r0, r1):
    """Hojarasca: cada hoja se estampa encima de lo que haya, curvada y con su nervio."""
    tonos = np.array([(.47, .27, .11), (.53, .36, .14), (.37, .20, .10), (.44, .31, .17), (.31, .21, .13), (.56, .43, .19), (.41, .17, .085)], F)
    for n, (ij, sx, sy, r) in enumerate(t.sellos(cuantas, r0, r1)):
        a = t.rng.uniform(0, 2 * np.pi)
        u, v = (sx * np.cos(a) + sy * np.sin(a)) / r, (-sx * np.sin(a) + sy * np.cos(a)) / r
        s = np.clip((u + 1) / 2, 0, 1)
        lobulos = 1 + (0.30 * np.sin(s * 21 + 1) if n % 3 == 0 else 0.03 * np.sin(s * 60))
        ancho = t.rng.uniform(0.42, 0.62) * np.sin(np.pi * s ** 0.8) ** 0.75 * lobulos
        m = suave(0.06, -0.06, np.abs(v) - ancho) * (np.abs(u) < 1)
        rabo = suave(0.05, 0.01, np.abs(v)) * (u > 0.9) * (u < 1.35)
        nervio = suave(0.07, 0.0, np.abs(v)) + 0.45 * suave(0.75, 1.0, np.sin((u * 1.0 + np.abs(v)) * 26))
        # Las de abajo están más podridas y oscuras.
        edad = 0.42 + 0.58 * (n / cuantas) ** 0.7
        base = tonos[t.rng.integers(0, 7)] * t.rng.uniform(0.75, 1.12) * edad
        tono = base * (1 - 0.16 * nervio + 0.10 * np.sin(v * 5 + u * 3))[..., None]
        m = np.maximum(m, rabo)
        color[ij] = mezcla(color[ij], tono, m)
        curva = r * (t.rng.uniform(-0.05, 0.22) * v * v + t.rng.uniform(-0.05, 0.12) * u * u + t.rng.uniform(-0.08, 0.08) * u)
        suelo = float((h[ij] * m).sum() / max(m.sum(), 1))
        h[ij] = h[ij] * (1 - m) + (0.55 * suelo + 0.45 * h[ij] + 0.0016 + curva - 0.0004 * nervio) * m
        rug[ij] = rug[ij] * (1 - m) + (0.62 + 0.2 * (1 - edad)) * m


def tierra(t):
    nube, medio, grano = t.ruido(1.5, 0.08, 1.3), t.ruido(0.2, 0.012, 1), t.ruido(0.03, 0.006, 0.4)
    d1, _, q, *_ = t.celdas(170, 170)
    tam = t.azar(q)
    china = suave(0.55, 0.15, d1 / (0.4 + tam)) * (tam > 0.86)
    h = nube * 0.010 + medio * 0.0022 + grano * 0.0006 + china * 0.003
    c = 1 + 0.10 * nube + 0.12 * medio + 0.10 * grano
    color = np.array([.265, .205, .15], F) * c[..., None]
    color = mezcla(color, np.array([.44, .41, .36], F) * (0.6 + 0.6 * t.azar(q))[..., None], 0.8 * china)
    rug = np.full((N, N), 0.93, F) - 0.1 * china
    hojas(t, color, h, rug, 2400, 0.026, 0.062)
    # Ramillas.
    rama = rayas(t, 130, 0.22, 0.0022)
    color = mezcla(color, (.20, .15, .11), np.clip(rama * 1.6, 0, 0.9))
    color *= (1 + 0.08 * nube)[..., None]
    return color, h + rama * 0.004, rug, 0.42


def corteza(t):
    dx, dy = t.ruido(0.25, 0.03, 1.4, (1, 2)) * 0.012, t.ruido(0.4, 0.04, 1.4) * 0.035
    _, borde, q, lx, ly = t.celdas(17, 5, 1.0, dx, dy)
    _, raja, p, *_ = t.celdas(30, 20, 1.0, dx, dy * 0.6)
    placa = suave(0.02, 0.20, borde + 0.02 * t.ruido(0.05, 0.008, 1, (1, 3)))
    trozo = suave(0.0, 0.09, raja)
    fibra, medio, grano = t.ruido(0.05, 0.004, 0.8, (1, 7)), t.ruido(0.06, 0.006, 0.9, (1, 2)), t.ruido(0.01, 0.003, 0.3)
    lamina = t.baraja(t.ruido(0.03, 0.004, 0.9, (3, 1)), p)
    h = (placa * (0.013 + t.azar(q, -0.003, 0.003)) + placa * trozo * (0.0035 + t.azar(p, -0.0015, 0.0015))
         + t.inclina(p, lx, ly, 0.003) * placa + fibra * 0.0006 + medio * 0.0005 + lamina * 0.0003 * placa + grano * 0.0001)
    color = np.array([.40, .345, .285], F) * (1 + t.azar(p, -0.13, 0.13) + 0.07 * fibra + 0.06 * medio + 0.05 * lamina + 0.03 * grano)[..., None]
    color = mezcla((.135, .10, .075), color, 0.12 + 0.88 * placa * (0.55 + 0.45 * trozo))
    liquen = suave(0.9, 2.0, t.ruido(0.35, 0.008, 0.9)) * placa
    color = mezcla(color, (.43, .455, .36), 0.42 * liquen)
    return color, h, 0.90 - 0.05 * placa + 0.02 * medio, 0.36


def pizarra(t):
    filas = 10
    anchos = [(lambda w: w / w.sum() * t.L)(t.rng.uniform(0.93, 1.07, 8)) for _ in range(filas)]
    # El borde inferior de cada hilada va picado a mano: se deforma antes de repartir.
    pico = 0.0016 * t.ruido(0.08, 0.014, 1.2)
    q, lx, ly, hw, hh = t.hiladas([t.L / filas] * filas, anchos, [(f % 2) * 0.125 for f in range(filas)], y=t.Y + pico)
    s = (ly + hh) / (2 * hh)  # 0 arriba, 1 en el canto visto
    junta = suave(0.0035, 0.0012, hw - np.abs(lx) + 0.0008 * t.ruido(0.05, 0.006))
    capa = t.baraja(t.ruido(0.25, 0.012, 1.6, (1, 1.8)), q)
    escama = np.floor(capa * 0.9 + 0.10 * t.baraja(t.ruido(0.04, 0.008, 1), q)) * 0.0005
    grano = t.ruido(0.014, 0.003, 0.4)
    h = s * (0.0062 + t.azar(q, -0.001, 0.0018)) + t.inclina(q, lx, ly, 0.008) + t.difumina(escama, 0.002) + capa * 0.0003 + grano * 0.00005 - junta * 0.006 * (0.4 + 0.6 * s)
    tonos = np.array([(.335, .35, .375), (.30, .315, .345), (.36, .365, .38), (.335, .325, .355), (.275, .29, .305)], F)
    color = tonos[t.rng.integers(0, 5, q.max() + 1)][q] * (1 + t.azar(q, -0.12, 0.12) + 0.05 * capa + 0.03 * grano)[..., None]
    color *= (1 + 9 * t.difumina(escama, 0.002))[..., None]
    chorro = t.ruido(0.12, 0.01, 0.8, (1, 10))
    color = mezcla(color, (.46, .46, .44), 0.22 * suave(0.5, 2.4, chorro))
    liquen = suave(1.9, 2.5, t.ruido(0.05, 0.008, 0.6) + 0.55 * t.ruido(0.7, 0.1, 1))
    color = mezcla(color, (.50, .50, .39), 0.5 * liquen)
    musgo = suave(0.10, 0.0, s) * suave(0.2, 1.6, t.ruido(0.4, 0.015, 0.9))
    color = mezcla(color, (.20, .22, .13), 0.7 * musgo)
    # Sombra bajo el canto de la hilada de arriba.
    color *= (1 - 0.45 * suave(0.055, 0.0, s) - 0.55 * junta)[..., None]
    return color, h, 0.54 + 0.07 * t.azar(q, -1, 1) + 0.02 * capa + 0.22 * np.maximum(liquen, musgo), 0.5


def adoquin(t):
    n = 22
    # Aparejo de arcos segmentados: las hiladas se curvan con dos arcos por textura.
    u = (t.X % 1.0) - 0.5
    y = t.Y + 0.36 * u * u + 0.0018 * t.ruido(0.15, 0.03, 1.2)
    anchos = [(lambda w: w / w.sum() * t.L)(t.rng.uniform(0.80, 1.20, n)) for _ in range(n)]
    q, lx, ly, hw, hh = t.hiladas([t.L / n] * n, anchos, [(f % 2) * 0.045 for f in range(n)], y=y)
    lx = lx + 0.36 * 2 * u * ly * 0.8 + 0.0016 * t.ruido(0.06, 0.02, 1.2)  # las juntas siguen el radio del arco
    ly = ly + lx * t.azar(q, -0.05, 0.05)
    d = caja(lx, ly, hw - 0.0045 - t.azar(q, 0, 0.003), hh - 0.0045, 0.015) + 0.0014 * t.baraja(t.ruido(0.06, 0.016, 1.2), q)
    cara = suave(0.003, -0.006, d)
    domo = np.sqrt(np.clip(-d / 0.045, 0, 1))
    medio, grano, arena = t.baraja(t.ruido(0.06, 0.008, 1), q), t.ruido(0.008, 0.002, 0.1), t.ruido(0.012, 0.003, 0.3)
    h = (cara * (0.006 + 0.0085 * domo + t.azar(q, -0.0025, 0.0025) + t.inclina(q, lx, ly, 0.045) + medio * 0.0004 + grano * 0.00006)
         + (1 - cara) * (arena * 0.0007 + t.ruido(0.3, 0.03, 1) * 0.001))
    tonos = np.array([(.47, .465, .455), (.42, .42, .42), (.51, .49, .46), (.45, .425, .40), (.375, .38, .385), (.49, .445, .415)], F)
    color = tonos[t.rng.integers(0, 6, q.max() + 1)][q] * (1 + t.azar(q, -0.10, 0.10) + 0.05 * medio)[..., None]
    # Granito: cuarzo claro y mica negra.
    color *= (1 + 0.10 * grano)[..., None]
    color = mezcla(color, (.17, .17, .17), 0.6 * suave(1.5, 2.3, t.ruido(0.007, 0.003, 0.1)))
    pulido = suave(0.35, 0.9, domo)
    color = mezcla(color, (.245, .23, .205), 0.55 * (1 - pulido))
    junta = np.array([.205, .185, .155], F) * (1 + 0.16 * arena)[..., None]
    junta = mezcla(junta, (.185, .21, .11), 0.7 * suave(0.5, 1.7, t.ruido(0.35, 0.02, 1)))
    color = mezcla(junta, color, cara)
    color *= (1 - 0.12 * suave(0, 2, t.ruido(0.9, 0.04, 1.1)))[..., None]
    return color, h, 0.93 - cara * (0.16 + 0.22 * pulido) + 0.03 * medio, 0.40


def hierba(t):
    M = 2 * N  # se dibuja al doble y se reduce para suavizar las briznas
    nube, calva = t.ruido(1.2, 0.08, 1.2), t.ruido(0.5, 0.04, 1)
    n, pasos = 75_000, 40
    x, y = t.rng.uniform(0, t.L, (2, n)).astype(F)
    en = ((y / t.px).astype(int) % N, (x / t.px).astype(int) % N)
    largo = t.rng.uniform(0.025, 0.075, n).astype(F) * (1 + 0.16 * nube[en])
    a = t.rng.uniform(0, 2 * np.pi, n).astype(F) + 0.5 * calva[en]
    giro, alza = t.rng.normal(0, 0.45, n).astype(F), t.rng.uniform(0.2, 0.75, n).astype(F)
    s = np.linspace(0, 1, pasos, dtype=F)[:, None]
    rumbo = a + giro * s
    px, py = x + s * largo * np.cos(rumbo), y + s * largo * np.sin(rumbo)
    alto = 0.036 * alza * np.sin(s * 2.0) * (largo / 0.05)
    tonos = np.array([(.31, .37, .18), (.36, .42, .20), (.27, .33, .16), (.41, .45, .23), (.55, .50, .30), (.46, .39, .24)], F)
    cual = t.rng.choice(6, n, p=[.30, .24, .22, .13, .07, .04])
    tono = tonos[cual] * t.rng.uniform(0.78, 1.18, n).astype(F)[:, None] * (1 + 0.07 * nube[en])[:, None]
    orden = np.argsort(alto, axis=None, kind="stable")
    brizna = np.broadcast_to(np.arange(n), alto.shape).ravel()[orden]
    # A igual píxel gana la última escrita, que es la más alta. Tres trazos dan el ancho (4 mm) y la punta afilada.
    encima = np.full(M * M, -1, np.int64)
    ancho = 1.3 * t.L / M * np.sqrt(1 - s * 0.95)
    for lado in (-1, 1, 0):
        i = ((py + lado * ancho * np.cos(rumbo)).ravel()[orden] / t.L * M).astype(np.int64) % M
        j = ((px - lado * ancho * np.sin(rumbo)).ravel()[orden] / t.L * M).astype(np.int64) % M
        encima[i * M + j] = np.maximum(encima[i * M + j], np.arange(len(i)))
    hay = encima >= 0
    hg, cg = np.zeros(M * M, F), np.tile(np.array([.12, .10, .07], F), (M * M, 1))
    hg[hay] = alto.ravel()[orden][encima[hay]]
    cg[hay] = tono[brizna[encima[hay]]] * (0.50 + 0.62 * np.clip(hg[hay] / 0.03, 0, 1))[:, None]
    h = hg.reshape(N, 2, N, 2).mean((1, 3))
    color = cg.reshape(N, 2, N, 2, 3).mean((1, 3))
    color = mezcla(color, (.36, .33, .20), 0.22 * suave(0.6, 2.2, calva))
    return color, t.difumina(h, 0.0025) * 0.45 + nube * 0.003, 0.72 + 0.12 * suave(0.02, 0, h), 0.42


def carbono(t):
    n = 64  # mechas por lado: 3,9 mm cada una
    a = t.L / n
    i, j = np.floor(t.X / a).astype(int), np.floor(t.Y / a).astype(int)
    u, v = t.X / a - i - 0.5, t.Y / a - j - 0.5
    k = (i + j) % 4
    arriba = k < 2  # la mecha vertical pasa por encima de dos y por debajo de dos
    # Avance a lo largo del tramo visto (-1 a 1) y a lo ancho de la mecha.
    largo_v = np.where(k == 0, v - 0.5, v + 0.5)
    largo_h = np.where(k == 2, u - 0.5, u + 0.5)
    largo, ancho = np.where(arriba, largo_v, largo_h), np.where(arriba, u, v)
    mecha = np.where(arriba, i, j + n)
    lomo = np.sqrt(np.clip(1 - (ancho * 1.9) ** 2, 0, 1)) * 0.00010 + (1 - largo ** 2) * 0.00022
    hv, hh_ = t.ruido(0.002, 0.0006, 0.2, (1, 30)), t.ruido(0.002, 0.0006, 0.2, (30, 1))
    hilo = np.where(arriba, hv, hh_)
    h = lomo + hilo * 0.0000045 + t.ruido(0.05, 0.008, 1.3) * 0.00004
    hueco = suave(0.40, 0.5, np.abs(ancho))
    c = 0.150 + 0.045 * (1 - largo ** 2) + np.where(arriba, -0.012, 0.022) + 0.013 * hilo + t.azar(mecha, -0.010, 0.010)
    c *= 1 - 0.55 * hueco
    color = c[..., None] * np.array([.98, 1.0, 1.035], F)
    return color, h, 0.30 + 0.03 * hilo + 0.12 * hueco, 0.35


# Metros que cubre un lado de cada textura.
MATERIALES = {
    hormigon: 3, ladrillo: 2, piedra: 3, enlucido: 3, azulejo: 1.5, madera: 2, metal_pintado: 2, galvanizado: 2,
    asfalto: 4, acera: 3, tierra: 4, corteza: 1.5, pizarra: 2, adoquin: 2, hierba: 3, carbono: 0.25,
}
TOPE_KB = 460


# ------------------------------------------------------------------ comprobación y láminas

def comprueba_costura(nombre, img):
    """El salto entre bordes opuestos no puede superar al mayor salto entre filas o columnas interiores."""
    for eje in (0, 1):
        salto = np.abs(img - np.roll(img, 1, eje)).mean(axis=(1 - eje, 2))
        assert salto[0] <= salto[1:].max() * 1.15 + 1e-3, f"{nombre}: costura en el eje {eje} ({salto[0]:.4f})"


def alumbra(color, n, rug, l, v, luz):
    """Difusa y brillo GGX de una luz; vectores ya normalizados."""
    m = l + v
    m /= np.linalg.norm(m, axis=-1, keepdims=True)
    nl, nv = np.clip((n * l).sum(-1), 0, 1), np.clip((n * v).sum(-1), 0.05, 1)
    nm, a2 = np.clip((n * m).sum(-1), 0, 1), np.maximum(rug, 0.05) ** 4
    d = a2 / (np.pi * (nm * nm * (a2 - 1) + 1) ** 2)
    k = (rug + 1) ** 2 / 8
    g = 1 / ((nl * (1 - k) + k) * (nv * (1 - k) + k)) / 4
    f = 0.04 + 0.96 * (1 - np.clip((v * m).sum(-1), 0, 1)) ** 5
    return (color / np.pi + (d * g * f)[..., None]) * nl[..., None] * luz


def lamina(img, lado):
    """Color, normal, plano a luz rasante y el material repetido en perspectiva bajo farolas."""
    color, dat = lineal(img[:, :N]), img[:, N:]
    n = np.dstack([dat[..., :2] * 2 - 1, np.zeros((N, N))])
    n[..., 2] = np.sqrt(np.clip(1 - (n ** 2).sum(-1), 0, 1))
    farola = np.array([1, .70, .40])
    normaliza = lambda w: w / np.linalg.norm(w, axis=-1, keepdims=True)
    eje = (np.arange(N) + .5) / N
    X, Y = np.meshgrid(eje, eje)
    l = normaliza(np.dstack([-0.25 - X, 0.25 + Y, np.full((N, N), 0.42)]))
    rasante = alumbra(color, n, dat[..., 2], l, np.array([0, 0, 1.0]), farola * 11)
    # Suelo visto a 1,5 m de altura, con niveles de detalle para que no centellee.
    niveles = [np.dstack([color, n, dat[..., 2:]])]
    while niveles[-1].shape[0] > 8:
        a = niveles[-1]
        niveles.append((a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4)
    baja = np.array(0.10) + eje[:, None] * 0.75
    esc = lado / 3
    dist = 1.5 * esc / baja * np.ones((1, N))
    gx, gy = (X - 0.5) * 1.1 * dist, dist
    nivel = np.clip(np.log2(np.maximum(dist * 1.1 / N, dist ** 2 * .75 / N / 1.5 / esc * .5) / (lado / N)), 0, len(niveles) - 1).round().astype(int)
    m = np.zeros((N, N, 7))
    for k, a in enumerate(niveles):
        s = nivel == k
        t = a.shape[0]
        m[s] = a[(-gy[s] / lado * t).astype(int) % t, (gx[s] / lado * t).astype(int) % t]
    pos = np.dstack([gx, gy, np.zeros((N, N))])
    v = normaliza(np.array([0, 0, 1.5 * esc]) - pos)
    vista = np.zeros((N, N, 3))
    for fx, fy in ((-2.2, 3.5), (2.6, 7.5), (-2.2, 12)):
        r = np.array([fx, fy, 2.2]) * esc - pos
        q = (r ** 2).sum(-1, keepdims=True) / esc ** 2
        vista += alumbra(m[..., :3], normaliza(m[..., 3:6]), m[..., 6], normaliza(r), v, farola * 60) / q
    vista += m[..., :3] * np.array([.02, .03, .05])
    tono = lambda c: srgb(1 - np.exp(-c * 1.3))
    return np.hstack([img, tono(rasante), tono(vista)])


def guarda_png(ruta, img):
    alto, ancho = img.shape[:2]
    filas = np.dstack([img]).reshape(alto, -1)
    crudo = np.hstack([np.zeros((alto, 1), np.uint8), (np.clip(filas, 0, 1) * 255 + .5).astype(np.uint8)]).tobytes()
    trozo = lambda t, d: len(d).to_bytes(4, "big") + t + d + zlib.crc32(t + d).to_bytes(4, "big")
    cab = ancho.to_bytes(4, "big") + alto.to_bytes(4, "big") + bytes([8, 2, 0, 0, 0])
    with open(ruta, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", cab) + trozo(b"IDAT", zlib.compress(crudo, 1)) + trozo(b"IEND", b""))


def genera(funcion, laminas):
    nombre, lado = funcion.__name__, MATERIALES[funcion]
    t = Lienzo(nombre, lado)
    color, h, rug, fuerza = funcion(t)
    h = t.difumina(h, 0.6 * t.px)  # el grano de un solo píxel centellea y no comprime
    color = np.clip(color * t.oclusion(h, fuerza)[..., None], 0, 1)
    n = t.normal(h)
    datos = np.dstack([n[..., :2] * 0.5 + 0.5, np.clip(rug, 0.04, 1)])
    comprueba_costura(nombre, np.dstack([color, datos]))
    img = np.hstack([color, datos])
    with tempfile.TemporaryDirectory() as tmp:
        png = os.path.join(tmp, "t.png")
        guarda_png(png, img)
        ruta = os.path.join(SALIDA, nombre + ".webp")
        orden = ["cwebp", "-quiet", "-m", "5", "-sharp_yuv", png, "-o", ruta]
        subprocess.run(orden + ["-q", "87"], check=True)
        if os.path.getsize(ruta) > TOPE_KB * 1024:
            subprocess.run(orden + ["-size", str(TOPE_KB * 1000), "-pass", "8"], check=True)
    print(f"{nombre:14s} {lado:5} m  {os.path.getsize(ruta) / 1024:4.0f} KB  lineal medio {lineal(color).mean():.3f}"
          f"  rugosidad {rug.min():.2f}-{rug.max():.2f}  pendiente media {np.degrees(np.arccos(n[..., 2])).mean():.1f}°", flush=True)
    if laminas:
        # La lámina enseña el fichero ya comprimido, que es lo que verá el juego.
        ppm = subprocess.run(["dwebp", "-quiet", ruta, "-ppm", "-o", "-"], check=True, capture_output=True).stdout
        fiel = np.frombuffer(ppm[-N * N * 6:], np.uint8).reshape(N, 2 * N, 3).astype(F) / 255
        for parte, a, b in (("color", 0, N), ("normal y rugosidad", N, 2 * N)):
            print(f"  {nombre}: error medio del webp en {parte}: {np.abs(fiel - img)[:, a:b].mean() * 255:.1f}/255")
        img, color = fiel, fiel[:, :N]
        s = lamina(img, lado)
        guarda_png(os.path.join(laminas, nombre + ".png"), s)
        guarda_png(os.path.join(laminas, nombre + "_2x2.png"), np.tile(color, (2, 2, 1))[::2, ::2])
        return s.reshape(N // 4, 4, N, 4, 3).mean((1, 3))


def principal():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    laminas = None
    if "--laminas" in args:
        i = args.index("--laminas")
        laminas = args[i + 1]
        del args[i:i + 2]
        os.makedirs(laminas, exist_ok=True)
    por_nombre = {f.__name__: f for f in MATERIALES}
    if malos := set(args) - set(por_nombre):
        sys.exit(f"No existen: {', '.join(sorted(malos))}. Hay: {', '.join(por_nombre)}")
    os.makedirs(SALIDA, exist_ok=True)
    inicio = time.time()
    with ThreadPoolExecutor(5) as grupo:
        tiras = list(grupo.map(lambda f: genera(f, laminas), [por_nombre[a] for a in args] or list(MATERIALES)))
    if laminas and not args:
        guarda_png(os.path.join(laminas, "lamina_general.png"), np.hstack([np.vstack(tiras[:8]), np.vstack(tiras[8:])]))
    print(f"Hecho en {time.time() - inicio:.0f} s")


if __name__ == "__main__":
    # Blender no devuelve error si el script falla: se fuerza la salida.
    try:
        principal()
    except Exception:
        import traceback
        traceback.print_exc()
        os._exit(1)
