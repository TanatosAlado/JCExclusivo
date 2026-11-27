/**
 * 🖼 Fondo de la tienda (funciones puras, se prueban sin Angular).
 * Se edita en Gestiones → Fondo de la tienda y se guarda en InfoEmpresa/general.fondoTienda.
 *
 *  - original: el logo "JC" repetido en diagonal (el de siempre).
 *  - mosaico:  una imagen propia repetida (con tamaño y giro), como el original.
 *  - completa: una imagen propia que cubre toda la pantalla.
 * En todos los casos la opacidad la elige el dueño (el fondo va detrás del contenido, bien suave).
 */

export type ModoFondo = 'original' | 'mosaico' | 'completa';

export interface FondoTienda {
  modo: ModoFondo;
  imagenUrl: string | null;   // imagen propia (mosaico / completa)
  opacidad: number;           // 0 a 100 (%)
  tamano: number;             // mosaico: ancho de cada repetición en px
  rotacion: number;           // mosaico: giro en grados
}

export const IMAGEN_FONDO_ORIGINAL = 'assets/imagenes/fondo-jc.png';

/** El fondo de siempre (logo JC en diagonal, 11%) */
export const FONDO_ORIGINAL: FondoTienda = { modo: 'original', imagenUrl: null, opacidad: 11, tamano: 92, rotacion: -24 };

export const LIMITES_FONDO = { opacidadMax: 60, tamanoMin: 40, tamanoMax: 600, rotacionMax: 45 };

const entre = (v: any, min: number, max: number, defecto: number) => {
  const n = Number(v);
  return isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : defecto;
};

/** Lo que se guarda o se lee (con valores válidos). Sin imagen propia vuelve al original. */
export function limpiarFondo(v: any): FondoTienda {
  const modo: ModoFondo = v?.modo === 'mosaico' || v?.modo === 'completa' ? v.modo : 'original';
  const url = typeof v?.imagenUrl === 'string' && /^https:\/\//.test(v.imagenUrl) ? v.imagenUrl : null;
  if (modo !== 'original' && !url) return { ...FONDO_ORIGINAL };
  return {
    modo,
    imagenUrl: modo === 'original' ? null : url,
    opacidad: entre(v?.opacidad, 0, LIMITES_FONDO.opacidadMax, FONDO_ORIGINAL.opacidad),
    tamano: entre(v?.tamano, LIMITES_FONDO.tamanoMin, LIMITES_FONDO.tamanoMax, FONDO_ORIGINAL.tamano),
    rotacion: entre(v?.rotacion, -LIMITES_FONDO.rotacionMax, LIMITES_FONDO.rotacionMax, FONDO_ORIGINAL.rotacion)
  };
}

/**
 * Estilos del <div> del fondo. En celulares el mosaico va un poco más chico (como el original).
 * El div ocupa el doble de la pantalla cuando va girado, así no se ven los bordes.
 */
export function estiloFondo(f: FondoTienda, celular = false): { [prop: string]: string } {
  const opacidad = String(Math.round(f.opacidad) / 100);
  if (f.modo === 'completa') {
    return {
      top: '0', left: '0', width: '100%', height: '100%',
      'background-image': `url("${f.imagenUrl}")`,
      'background-size': 'cover', 'background-position': 'center', 'background-repeat': 'no-repeat',
      transform: 'none', opacity: opacidad
    };
  }
  const escala = celular ? 0.8 : 1;
  const tamano = f.modo === 'original'
    ? `${Math.round(92 * escala)}px ${Math.round(106 * escala)}px`   // la imagen original es 92 × 106
    : `${Math.round(f.tamano * escala)}px auto`;
  const rotacion = f.modo === 'original' ? FONDO_ORIGINAL.rotacion : f.rotacion;
  return {
    top: '-50%', left: '-50%', width: '200%', height: '200%',
    'background-image': `url("${f.modo === 'original' ? IMAGEN_FONDO_ORIGINAL : f.imagenUrl}")`,
    'background-size': tamano, 'background-position': '0 0', 'background-repeat': 'repeat',
    transform: `rotate(${rotacion}deg)`, opacity: opacidad
  };
}
