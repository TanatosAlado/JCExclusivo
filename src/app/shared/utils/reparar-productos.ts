/**
 * 🩹 Variantes dañadas (funciones puras, se prueban sin Angular).
 *
 * Por un error (ya corregido) del Ingreso de stock, algunas variantes quedaron "vacías" en la base:
 * sin descripción, rubro, subrubro, marca ni producto padre, en pesos y con precios en 0
 * (conservan el código, el color, las fotos y el stock). Su campo "nombre" sigue siendo
 * "<descripción> - <color>", y con eso se encuentra la familia a la que pertenecen.
 */

export interface Reparacion {
  id: string;
  codigo: string;
  nombre: string;
  /** Familia encontrada (null = no se pudo saber a cuál pertenece) */
  productoPadre: string | null;
  descripcion: string;
  cambios: { [campo: string]: any } | null;
}

const norm = (t: any) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** ¿Está dañado? Sin descripción pero con nombre (los productos normales siempre tienen descripción) */
export function estaDaniado(p: any): boolean {
  return !String(p?.descripcion ?? '').trim() && !!String(p?.nombre ?? '').trim();
}

/** Campos que se copian de una hermana sana (los de la familia; no el código, color, fotos ni stock) */
const CAMPOS_FAMILIA = [
  'descripcion', 'subdescripcion', 'rubro', 'subrubro', 'marca', 'productoPadre', 'tipoVariantes',
  'ventaMinorista', 'ventaMayorista', 'moneda', 'precioCosto', 'precioSinImpuestos', 'precioMinorista',
  'precioMayorista', 'oferta', 'precioOferta', 'stockMinimo', 'destacado'
];

export function planReparacion(productos: any[]): Reparacion[] {
  const sanos = (productos || []).filter(p => !estaDaniado(p) && p?.productoPadre);
  return (productos || []).filter(estaDaniado).map(p => {
    const nombre = String(p.nombre).trim();
    const base = norm(nombre.split(' - ')[0]);
    const familia = sanos.filter(s => norm(s.descripcion) === base);
    const padres = [...new Set(familia.map(s => s.productoPadre))];
    // Si hay más de una familia con esa descripción, se desempata por el código (ej. 199199.5 → 199199.x)
    let padre: string | null = padres.length === 1 ? padres[0] : null;
    if (padres.length > 1) {
      const prefijo = String(p.codigoBarras || '').split('.')[0];
      const porCodigo = [...new Set(familia.filter(s => prefijo && String(s.codigoBarras || '').split('.')[0] === prefijo).map(s => s.productoPadre))];
      if (porCodigo.length === 1) padre = porCodigo[0];
    }
    const hermana = padre ? familia.find(s => s.productoPadre === padre) : null;
    const cambios = hermana
      ? Object.fromEntries(CAMPOS_FAMILIA.filter(c => hermana[c] !== undefined).map(c => [c, hermana[c]]))
      : null;
    return {
      id: p.id, codigo: String(p.codigoBarras || ''), nombre,
      productoPadre: padre, descripcion: hermana?.descripcion || '', cambios
    };
  });
}
