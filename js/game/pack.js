// Lee los ficheros .pack que escribe herramientas/empaquetar.py: piezas modeladas en Blender.

/** Descarga con aviso de avance: `onBytes(n)` recibe los bytes de cada trozo. */
export async function download(url, onBytes = () => {}) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No se pudo cargar ${url}`);
  const reader = response.body.getReader();
  return new Response(new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) return controller.close();
      onBytes(value.length);
      controller.enqueue(value);
    },
  }));
}

export const PIECE_VERTEX_BYTES = 24;

/** Devuelve { pieces, data }: los vértices y los índices de cada pieza, y los datos sueltos. */
export async function loadPack(url, onBytes) {
  const packed = await download(url, onBytes);
  const buffer = await new Response(packed.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const headerSize = new DataView(buffer).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headerSize)));
  const start = 8 + headerSize;
  const pieces = {};
  for (const [name, p] of Object.entries(header.piezas)) {
    const count = p.triangulos * 3;
    pieces[name] = {
      vertices: new Uint8Array(buffer, start + p.vertices, p.cuantos * PIECE_VERTEX_BYTES),
      indices: new Uint8Array(buffer, start + p.indices, count * 4),
      count,
      scale: 1 / p.escala,
    };
  }
  return { pieces, data: header.datos };
}
