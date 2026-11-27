/**
 * 🖼️ fotosOptimizar (callable): convierte las fotos viejas de productos y equipos al formato liviano
 * (grande 1200 px + miniatura 480 px, en WebP, con caché de 1 año) y cambia las URLs en los documentos.
 *
 *  - Se llama por tandas desde Gestiones → Productos ("Optimizar fotos"): { coleccion, desde, limite }.
 *  - NO borra las fotos originales (los pedidos y carritos viejos las siguen usando).
 *  - Recuerda cada foto convertida (colección FotosOptimizadas) para no convertirla dos veces
 *    (ej. la misma foto en varias variantes) y para poder volver atrás si hiciera falta.
 *  - Las fotos de otros sitios (URLs pegadas) no se tocan.
 */

'use strict';

const crypto = require('crypto');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldPath } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const L = require('./fotos-logica');

const CACHE = 'public, max-age=31536000, immutable';
const COLECCIONES = ['productos', 'Equipos'];

let sharpCache = null;
function sharp() {
  if (!sharpCache) sharpCache = require('sharp');
  return sharpCache;
}

/** Convierte una foto (o devuelve la ya convertida antes) → { url, antes, despues, nueva } */
async function convertir(db, bucket, url) {
  const { ruta } = L.rutaDeUrl(url);
  const claveMapa = crypto.createHash('sha1').update(ruta).digest('hex');
  const refMapa = db.doc(`FotosOptimizadas/${claveMapa}`);
  const previo = await refMapa.get();
  if (previo.exists && previo.data().nueva) return { url: previo.data().nueva, antes: 0, despues: 0, nueva: false };

  const [original] = await bucket.file(ruta).download();
  const base = sharp()(original, { failOn: 'none' }).rotate();   // rotate(): respeta la orientación de la cámara
  const grande = await base.clone()
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 }).toBuffer();
  const mini = await base.clone()
    .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 78 }).toBuffer();

  const rutas = L.rutasNuevas(ruta);
  const token = crypto.randomUUID();
  const meta = (conToken) => ({
    contentType: 'image/webp',
    resumable: false,
    metadata: { cacheControl: CACHE, ...(conToken ? { metadata: { firebaseStorageDownloadTokens: token } } : {}) }
  });
  // Primero la miniatura (la tienda la busca apenas la foto grande tiene el nombre nuevo)
  await bucket.file(rutas.miniatura).save(mini, meta(false));
  await bucket.file(rutas.grande).save(grande, meta(true));
  const nueva = L.urlConToken(bucket.name, rutas.grande, token);

  await refMapa.set({
    original: url, rutaOriginal: ruta, nueva, ruta: rutas.grande, miniatura: rutas.miniatura,
    bytesAntes: original.length, bytesGrande: grande.length, bytesMiniatura: mini.length,
    fecha: new Date().toISOString()
  });
  return { url: nueva, antes: original.length, despues: grande.length, nueva: true };
}

exports.fotosOptimizar = onCall(
  { region: 'us-central1', memory: '1GiB', timeoutSeconds: 540, maxInstances: 2 },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Iniciá sesión.');
    const coleccion = request.data && request.data.coleccion;
    if (!COLECCIONES.includes(coleccion)) throw new HttpsError('invalid-argument', 'Colección inválida.');

    const db = getFirestore();
    const cliente = (await db.doc(`Clientes/${uid}`).get()).data();
    if (!L.puedeConvertir(cliente, coleccion)) throw new HttpsError('permission-denied', 'No tenés permiso para optimizar estas fotos.');

    const limite = Math.min(25, Math.max(1, Number(request.data.limite) || 8));
    const desde = typeof request.data.desde === 'string' && request.data.desde ? request.data.desde : null;

    let q = db.collection(coleccion).orderBy(FieldPath.documentId()).limit(limite);
    if (desde) q = q.startAfter(desde);
    const snap = await q.get();

    const bucket = getStorage().bucket();
    const r = { documentos: snap.size, convertidas: 0, yaListas: 0, externas: 0, actualizados: 0, bytesAntes: 0, bytesDespues: 0, errores: [], siguiente: null };
    const hechas = new Map();   // urlVieja -> urlNueva (en esta tanda)

    for (const d of snap.docs) {
      const reemplazos = new Map();
      for (const url of L.urlsDeDocumento(d.data())) {
        const tipo = L.clasificarUrl(url, bucket.name);
        if (tipo === 'lista') { r.yaListas++; continue; }
        if (tipo === 'externa') { r.externas++; continue; }
        try {
          if (!hechas.has(url)) {
            const c = await convertir(db, bucket, url);
            hechas.set(url, c.url);
            if (c.nueva) { r.convertidas++; r.bytesAntes += c.antes; r.bytesDespues += c.despues; }
          }
          reemplazos.set(url, hechas.get(url));
        } catch (err) {
          const motivo = err && err.code === 404 ? 'La foto ya no existe en Storage.' : String((err && err.message) || err).slice(0, 160);
          if (r.errores.length < 30) r.errores.push({ id: d.id, url, motivo });
          logger.warn('No se pudo convertir una foto', { coleccion, id: d.id, url, motivo });
        }
      }
      if (!reemplazos.size) continue;
      // Se reemplaza sobre los datos actuales (por si alguien editó el producto mientras tanto)
      await db.runTransaction(async (tx) => {
        const actual = await tx.get(d.ref);
        if (!actual.exists) return;
        const cambios = L.camposReemplazados(actual.data(), reemplazos);
        if (cambios) { tx.update(d.ref, cambios); r.actualizados++; }
      });
    }

    r.siguiente = snap.size === limite ? snap.docs[snap.docs.length - 1].id : null;
    return r;
  }
);
