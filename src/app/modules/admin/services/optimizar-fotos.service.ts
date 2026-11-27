import { Injectable } from '@angular/core';
import { getApp } from 'firebase/app';
import { getFunctions, httpsCallable } from 'firebase/functions';

/** Resultado de una tanda (lo devuelve la función fotosOptimizar) */
export interface TandaFotos {
  documentos: number;
  convertidas: number;
  yaListas: number;
  externas: number;
  actualizados: number;
  bytesAntes: number;
  bytesDespues: number;
  errores: { id: string; url: string; motivo: string }[];
  siguiente: string | null;
}

export interface AvanceFotos {
  coleccion: string;
  documentos: number;
  convertidas: number;
  yaListas: number;
  externas: number;
  actualizados: number;
  bytesAntes: number;
  bytesDespues: number;
  errores: { coleccion: string; id: string; url: string; motivo: string }[];
  terminado: boolean;
  cancelado: boolean;
}

export const COLECCIONES_FOTOS = ['productos', 'Equipos'];

export function avanceInicial(): AvanceFotos {
  return {
    coleccion: COLECCIONES_FOTOS[0], documentos: 0, convertidas: 0, yaListas: 0, externas: 0, actualizados: 0,
    bytesAntes: 0, bytesDespues: 0, errores: [], terminado: false, cancelado: false
  };
}

/** Suma una tanda al avance */
export function sumarTanda(a: AvanceFotos, coleccion: string, t: TandaFotos): AvanceFotos {
  return {
    ...a,
    coleccion,
    documentos: a.documentos + (t.documentos || 0),
    convertidas: a.convertidas + (t.convertidas || 0),
    yaListas: a.yaListas + (t.yaListas || 0),
    externas: a.externas + (t.externas || 0),
    actualizados: a.actualizados + (t.actualizados || 0),
    bytesAntes: a.bytesAntes + (t.bytesAntes || 0),
    bytesDespues: a.bytesDespues + (t.bytesDespues || 0),
    errores: [...a.errores, ...(t.errores || []).map(e => ({ ...e, coleccion }))].slice(0, 100)
  };
}

/** "12,4 MB" */
export function textoBytes(b: number): string {
  const n = Number(b) || 0;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`;
}

/**
 * 🖼️ Convierte las fotos viejas de productos y equipos al formato liviano (función fotosOptimizar del servidor).
 * Va por tandas chicas para mostrar el avance y poder cortarlo; se puede volver a correr cuando se quiera
 * (las fotos ya convertidas se saltean).
 */
@Injectable({ providedIn: 'root' })
export class OptimizarFotosService {

  /** Para las pruebas (en la app se usa la función real) */
  llamar: (datos: { coleccion: string; desde: string | null; limite: number }) => Promise<TandaFotos> = async (datos) => {
    const fn = httpsCallable<any, TandaFotos>(getFunctions(getApp(), 'us-central1'), 'fotosOptimizar', { timeout: 540000 });
    return (await fn(datos)).data;
  };

  async optimizarTodo(alAvanzar: (a: AvanceFotos) => void, cancelar: () => boolean, limite = 8): Promise<AvanceFotos> {
    let avance = avanceInicial();
    for (const coleccion of COLECCIONES_FOTOS) {
      let desde: string | null = null;
      do {
        if (cancelar()) {
          avance = { ...avance, cancelado: true };
          alAvanzar(avance);
          return avance;
        }
        const tanda = await this.llamar({ coleccion, desde, limite });
        avance = sumarTanda(avance, coleccion, tanda);
        alAvanzar(avance);
        desde = tanda.siguiente;
      } while (desde);
    }
    avance = { ...avance, terminado: true };
    alAvanzar(avance);
    return avance;
  }
}
