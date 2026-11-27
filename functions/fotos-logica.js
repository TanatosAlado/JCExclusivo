/**
 * 🖼️ Conversión de fotos viejas: reglas puras (se prueban sin Firebase).
 * Mismo formato que src/app/shared/utils/foto-optimizada.ts (la tienda deduce la miniatura del nombre):
 *   productos/1731000000_funda__jc.webp  +  productos/miniaturas/1731000000_funda__jc.webp
 */

'use strict';

const MARCA = '__jc';
const CARPETAS = ['productos', 'equipos'];

function rutaDeUrl(url) {
  const m = /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/([^/]+)\/o\/([^?#]+)/.exec(String(url || ''));
  if (!m) return null;
  try { return { bucket: m[1], ruta: decodeURIComponent(m[2]) }; } catch (e) { return null; }
}

function esOptimizada(ruta) {
  const partes = String(ruta || '').split('/');
  return partes.length === 2 && CARPETAS.includes(partes[0]) && partes[1].includes(MARCA + '.');
}

/**
 * ¿Qué hacer con esta URL?
 *  'convertir'  foto de nuestro Storage (productos/ o equipos/) sin optimizar
 *  'lista'      ya optimizada
 *  'externa'    de otro sitio o de otro bucket (no se toca)
 */
function clasificarUrl(url, bucket) {
  const r = rutaDeUrl(url);
  if (!r || r.bucket !== bucket) return 'externa';
  const partes = r.ruta.split('/');
  if (!CARPETAS.includes(partes[0]) || partes.includes('miniaturas')) return 'externa';
  return esOptimizada(r.ruta) ? 'lista' : 'convertir';
}

function nombreOptimizado(nombreOriginal, ahora = Date.now()) {
  const base = String(nombreOriginal || 'foto')
    .replace(/\.[^.]*$/, '')
    .replace(/^\d{10,}_/, '')            // saca el Date.now() que ya tenía
    .replace(/[^\w-]+/g, '_')
    .replace(new RegExp(MARCA, 'g'), '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(-50) || 'foto';
  return `${ahora}_${base}${MARCA}.webp`;
}

/** Rutas nuevas (grande y miniatura) para una foto vieja, en la misma carpeta */
function rutasNuevas(rutaVieja, ahora = Date.now()) {
  const partes = String(rutaVieja).split('/');
  const carpeta = CARPETAS.includes(partes[0]) ? partes[0] : 'productos';
  const nombre = nombreOptimizado(partes[partes.length - 1], ahora);
  return { grande: `${carpeta}/${nombre}`, miniatura: `${carpeta}/miniaturas/${nombre}` };
}

function urlConToken(bucket, ruta, token) {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(ruta)}?alt=media&token=${token}`;
}

/** Todas las URLs de fotos de un documento (producto o equipo, con sus variantes embebidas) */
function urlsDeDocumento(data) {
  const urls = new Set();
  const sumar = (o) => {
    if (!o || typeof o !== 'object') return;
    if (typeof o.imagen === 'string' && o.imagen.trim()) urls.add(o.imagen.trim());
    if (Array.isArray(o.imagenes)) o.imagenes.forEach((u) => { if (typeof u === 'string' && u.trim()) urls.add(u.trim()); });
  };
  sumar(data);
  if (Array.isArray(data && data.variantes)) data.variantes.forEach(sumar);
  return [...urls];
}

/**
 * Reemplaza las URLs en el documento. Devuelve solo los campos que cambiaron (para un update), o null.
 * @param reemplazos Map<urlVieja, urlNueva>
 */
function camposReemplazados(data, reemplazos) {
  const cambiar = (u) => (typeof u === 'string' && reemplazos.has(u.trim()) ? reemplazos.get(u.trim()) : u);
  const cambios = {};
  if (typeof data.imagen === 'string' && cambiar(data.imagen) !== data.imagen) cambios.imagen = cambiar(data.imagen);
  if (Array.isArray(data.imagenes)) {
    const nuevas = data.imagenes.map(cambiar);
    if (nuevas.some((u, i) => u !== data.imagenes[i])) cambios.imagenes = nuevas;
  }
  if (Array.isArray(data.variantes)) {
    let cambio = false;
    const variantes = data.variantes.map((v) => {
      if (!v || typeof v !== 'object') return v;
      const nv = Object.assign({}, v);
      if (typeof v.imagen === 'string' && cambiar(v.imagen) !== v.imagen) { nv.imagen = cambiar(v.imagen); cambio = true; }
      if (Array.isArray(v.imagenes)) {
        const ni = v.imagenes.map(cambiar);
        if (ni.some((u, i) => u !== v.imagenes[i])) { nv.imagenes = ni; cambio = true; }
      }
      return nv;
    });
    if (cambio) cambios.variantes = variantes;
  }
  return Object.keys(cambios).length ? cambios : null;
}

/** ¿El usuario puede convertir las fotos de esa colección? (mismo criterio que storage.rules) */
const PERMISOS_DEFECTO = ['despacho', 'clientes', 'productos', 'pedidos', 'taller', 'caja', 'cajeros', 'sucursales', 'tickets'];
function puedeConvertir(cliente, coleccion) {
  if (!cliente || cliente.administrador !== true || cliente.estado === false) return false;
  if (cliente.superAdmin === true || cliente.dueno === true) return true;
  const permisos = Array.isArray(cliente.permisos) ? cliente.permisos : PERMISOS_DEFECTO;
  return permisos.includes(coleccion === 'Equipos' ? 'equipos' : 'productos');
}

module.exports = {
  MARCA, rutaDeUrl, esOptimizada, clasificarUrl, nombreOptimizado, rutasNuevas, urlConToken,
  urlsDeDocumento, camposReemplazados, puedeConvertir
};
