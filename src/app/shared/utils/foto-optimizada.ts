/**
 * 🖼️ Fotos optimizadas (funciones puras: se prueban sin Angular).
 *
 * Cada foto de producto o equipo se guarda en dos versiones (en WebP, livianas):
 *   productos/1731000000_funda__jc.webp              → grande (hasta 1200 px), para el detalle
 *   productos/miniaturas/1731000000_funda__jc.webp   → miniatura (hasta 480 px), para las tarjetas
 *
 * La marca "__jc" en el nombre indica que la foto tiene miniatura. Así la tienda la deduce de la URL
 * de la foto grande, sin guardar nada más en los productos. Las carpetas productos/ y equipos/ son
 * de lectura pública (storage.rules), por eso la miniatura se puede pedir sin token.
 * Las fotos viejas (sin la marca) se siguen mostrando tal cual hasta que se conviertan.
 */

export const MARCA_OPTIMIZADA = '__jc';
export const LADO_GRANDE = 1200;
export const LADO_MINIATURA = 480;
export const CALIDAD_GRANDE = 0.82;
export const CALIDAD_MINIATURA = 0.78;
/** Las fotos optimizadas no cambian nunca (nombre nuevo cada vez): el navegador las guarda 1 año */
export const CACHE_FOTOS = 'public, max-age=31536000, immutable';

const CARPETAS = ['productos', 'equipos'];

/** Carpeta y archivo de una URL de Firebase Storage ("productos", "123_x__jc.webp"), o null */
export function rutaDeUrl(url: string | null | undefined): { bucket: string; ruta: string } | null {
  const m = /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/([^/]+)\/o\/([^?#]+)/.exec(String(url || ''));
  if (!m) return null;
  try {
    return { bucket: m[1], ruta: decodeURIComponent(m[2]) };
  } catch {
    return null;
  }
}

/** ¿La foto ya está optimizada (tiene miniatura)? */
export function esFotoOptimizada(url: string | null | undefined): boolean {
  const r = rutaDeUrl(url);
  if (!r) return false;
  const partes = r.ruta.split('/');
  const nombre = partes[partes.length - 1] || '';
  return partes.length === 2 && CARPETAS.includes(partes[0]) && nombre.includes(MARCA_OPTIMIZADA + '.');
}

/** Ruta de la miniatura de una ruta optimizada: productos/x__jc.webp → productos/miniaturas/x__jc.webp */
export function rutaMiniatura(ruta: string): string {
  const i = ruta.lastIndexOf('/');
  return `${ruta.slice(0, i)}/miniaturas/${ruta.slice(i + 1)}`;
}

/** URL pública (sin token) de un archivo de Storage */
export function urlPublica(bucket: string, ruta: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(ruta)}?alt=media`;
}

/** URL de la miniatura (si la foto está optimizada); si no, la misma foto */
export function miniaturaDe(url: string | null | undefined): string {
  const u = String(url || '');
  if (!esFotoOptimizada(u)) return u;
  const r = rutaDeUrl(u)!;
  return urlPublica(r.bucket, rutaMiniatura(r.ruta));
}

/** Nombre del archivo optimizado: "Foto Funda 1.HEIC" → "1731000000_Foto_Funda_1__jc.webp" */
export function nombreOptimizado(nombreOriginal: string, extension: 'webp' | 'jpg', ahora = Date.now()): string {
  const base = String(nombreOriginal || 'foto')
    .replace(/\.[^.]*$/, '')
    .replace(/[^\w\-]+/g, '_')
    .replace(new RegExp(MARCA_OPTIMIZADA, 'g'), '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(-50) || 'foto';
  return `${ahora}_${base}${MARCA_OPTIMIZADA}.${extension}`;
}

/** Medidas para achicar sin deformar ni agrandar */
export function medidasDestino(ancho: number, alto: number, maxLado: number): { ancho: number; alto: number } {
  const w = Math.max(1, Math.round(Number(ancho) || 1));
  const h = Math.max(1, Math.round(Number(alto) || 1));
  const escala = Math.min(1, maxLado / Math.max(w, h));
  return { ancho: Math.max(1, Math.round(w * escala)), alto: Math.max(1, Math.round(h * escala)) };
}
