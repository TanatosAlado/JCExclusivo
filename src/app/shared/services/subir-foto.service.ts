import { Injectable } from '@angular/core';
import { Storage, ref, uploadBytes, getDownloadURL } from '@angular/fire/storage';
import {
  CACHE_FOTOS, CALIDAD_GRANDE, CALIDAD_MINIATURA, LADO_GRANDE, LADO_MINIATURA, medidasDestino, nombreOptimizado, rutaMiniatura
} from '../utils/foto-optimizada';

/**
 * 🖼️ Sube fotos de productos y equipos ya achicadas (ver utils/foto-optimizada.ts).
 *  - Grande (hasta 1200 px) + miniatura (hasta 480 px), en WebP (JPG si el navegador no sabe hacer WebP).
 *  - Con caché de 1 año (el nombre es nuevo cada vez, así que nunca queda una foto vieja guardada).
 *  - Si el navegador no puede abrir la foto se sube la original como antes, SALVO que sea HEIC/HEIF
 *    (formato del iPhone): esa se rechaza con un aviso, porque Chrome / Edge / Firefox no la muestran.
 */
/** ¿Es una foto HEIC/HEIF del iPhone? (por tipo o por extensión: Windows a veces no informa el tipo) */
export function esHeic(file: { name?: string; type?: string }): boolean {
  return /image\/hei[cf]/i.test(String(file?.type || '')) || /\.(heic|heif)$/i.test(String(file?.name || ''));
}

@Injectable({ providedIn: 'root' })
export class SubirFotoService {

  constructor(private storage: Storage) { }

  /** Sube la foto y devuelve la URL de la versión grande */
  async subir(file: File, carpeta: 'productos' | 'equipos' | 'fondos'): Promise<string> {
    let grande: Blob | null = null;
    let miniatura: Blob | null = null;
    let extension: 'webp' | 'jpg' = 'webp';
    try {
      const imagen = await this.abrir(file);
      try {
        grande = await this.achicar(imagen, LADO_GRANDE, CALIDAD_GRANDE);
        extension = grande.type === 'image/webp' ? 'webp' : 'jpg';
        miniatura = await this.achicar(imagen, LADO_MINIATURA, CALIDAD_MINIATURA, grande.type);
      } finally {
        (imagen as any).close?.();
      }
    } catch (e) {
      console.warn('No se pudo optimizar la foto: se sube la original', e);
      grande = null;
      miniatura = null;
    }

    if (!grande || !miniatura) return this.subirOriginal(file, carpeta);

    const nombre = nombreOptimizado(file.name, extension);
    const ruta = `${carpeta}/${nombre}`;
    const meta = { contentType: grande.type, cacheControl: CACHE_FOTOS };
    const refGrande = ref(this.storage, ruta);
    // Primero la miniatura: si la grande existe, la tienda da por hecho que la miniatura también
    await uploadBytes(ref(this.storage, rutaMiniatura(ruta)), miniatura, meta);
    await uploadBytes(refGrande, grande, meta);
    return getDownloadURL(refGrande);
  }

  /** Como antes (sin achicar), para fotos que el navegador no puede abrir */
  private async subirOriginal(file: File, carpeta: string): Promise<string> {
    if (esHeic(file)) {
      throw new Error(`"${file.name}" es una foto HEIC (formato del iPhone) y la mayoría de los navegadores no la muestran. ` +
        'Pasala a JPG o subila desde el iPhone (ahí se convierte sola).');
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error(`No se pudo achicar "${file.name}" y pesa más de 10 MB. Probá con otra foto (JPG o PNG).`);
    }
    const limpio = file.name.replace(/[^\w.\-]+/g, '_').slice(-60);
    const r = ref(this.storage, `${carpeta}/${Date.now()}_${limpio}`);
    await uploadBytes(r, file, { contentType: file.type || 'image/jpeg', cacheControl: 'public, max-age=86400' });
    return getDownloadURL(r);
  }

  /** Abre la foto respetando la orientación de la cámara */
  private async abrir(file: File): Promise<ImageBitmap | HTMLImageElement> {
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(file, { imageOrientation: 'from-image' } as any);
      } catch {
        // algunos navegadores no aceptan opciones: se prueba con <img>
      }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private achicar(img: ImageBitmap | HTMLImageElement, maxLado: number, calidad: number, tipo = 'image/webp'): Promise<Blob> {
    const anchoOrig = (img as HTMLImageElement).naturalWidth || img.width;
    const altoOrig = (img as HTMLImageElement).naturalHeight || img.height;
    const { ancho, alto } = medidasDestino(anchoOrig, altoOrig, maxLado);
    const canvas = document.createElement('canvas');
    canvas.width = ancho;
    canvas.height = alto;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.reject(new Error('Sin canvas'));
    const dibujar = (fondoBlanco: boolean) => {
      ctx.clearRect(0, 0, ancho, alto);
      // En JPG no hay transparencia: fondo blanco para que no quede negro (en WebP se mantiene)
      if (fondoBlanco) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ancho, alto); }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, ancho, alto);
    };
    dibujar(tipo === 'image/jpeg');
    return new Promise((resolve, reject) => {
      canvas.toBlob(b => {
        if (!b) return reject(new Error('No se pudo achicar la foto'));
        // Sin WebP el navegador devuelve PNG (pesado): se rehace en JPG
        if (b.type !== 'image/webp' && b.type !== 'image/jpeg') {
          dibujar(true);
          canvas.toBlob(j => j ? resolve(j) : reject(new Error('No se pudo achicar la foto')), 'image/jpeg', calidad);
          return;
        }
        resolve(b);
      }, tipo, calidad);
    });
  }
}
