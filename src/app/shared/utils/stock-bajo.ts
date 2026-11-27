/**
 * 📉 STOCK BAJO (funciones puras, se prueban sin Angular).
 *
 * El stock MINORISTA (la suma de las sucursales, Taller incluido) y el MAYORISTA son independientes:
 * cada uno se controla por separado contra el "Stock mínimo" del producto. Hay stock bajo cuando
 * CUALQUIERA de los dos queda en el mínimo o por debajo (no se suman).
 *
 * Cada canal se controla solo si el producto se vende por ahí ("Venta minorista" / "Venta mayorista").
 * Sin stock mínimo cargado (> 0), el producto no se controla.
 * Cada variante es un producto aparte (cada una tiene su stock y su mínimo).
 */

export type Canal = 'minorista' | 'mayorista';
export type NivelStock = 'ok' | 'bajo' | 'agotado';

export const NOMBRE_CANAL: Record<Canal, string> = { minorista: 'Minorista', mayorista: 'Mayorista' };

export interface EstadoCanal {
  total: number;
  /** ¿Se controla? (tiene mínimo cargado y el producto se vende por este canal) */
  controlado: boolean;
  nivel: NivelStock;
}

export interface EstadoStock {
  minimo: number;
  minorista: EstadoCanal;
  mayorista: EstadoCanal;
  /** ¿Algún canal se controla? */
  controlado: boolean;
  /** El peor de los canales controlados ('ok' si ninguno se controla) */
  nivel: NivelStock;
}

/** Stock por sucursal: viene como array [{sucursalId, cantidad}] o como mapa viejo {sucursalId: cantidad} */
function cantidadesSucursales(stock: any): number[] {
  if (!stock) return [];
  if (Array.isArray(stock)) return stock.map(s => Number(s?.cantidad) || 0);
  if (typeof stock === 'object') return Object.values(stock).map(c => Number(c) || 0);
  return [];
}

/** Stock minorista: la suma de las sucursales (Taller incluido) */
export function stockMinoristaDe(p: any): number {
  return cantidadesSucursales(p?.stockSucursales).reduce((a, c) => a + c, 0);
}

export function stockMayoristaDe(p: any): number {
  return Number(p?.stockMayorista) || 0;
}

/** ¿Se vende por este canal? Si el producto no tiene el dato (productos viejos), se toma que sí */
function seVende(p: any, canal: Canal): boolean {
  const v = canal === 'minorista' ? p?.ventaMinorista : p?.ventaMayorista;
  return v === undefined || v === null ? true : v === true;
}

const nivelDe = (total: number, minimo: number, controlado: boolean): NivelStock =>
  total <= 0 ? 'agotado' : (controlado && total <= minimo ? 'bajo' : 'ok');

export function estadoStock(p: any): EstadoStock {
  const minimo = Math.max(0, Number(p?.stockMinimo) || 0);
  const canal = (c: Canal, total: number): EstadoCanal => {
    const controlado = minimo > 0 && seVende(p, c);
    return { total, controlado, nivel: nivelDe(total, minimo, controlado) };
  };
  const minorista = canal('minorista', stockMinoristaDe(p));
  const mayorista = canal('mayorista', stockMayoristaDe(p));
  const controlados = [minorista, mayorista].filter(c => c.controlado);
  const nivel: NivelStock = controlados.some(c => c.nivel === 'agotado') ? 'agotado'
    : controlados.some(c => c.nivel === 'bajo') ? 'bajo' : 'ok';
  return { minimo, minorista, mayorista, controlado: controlados.length > 0, nivel };
}

/** ¿Este canal está en el mínimo o por debajo? */
export function canalBajo(e: EstadoStock, canal: Canal): boolean {
  const c = e[canal];
  return c.controlado && c.total <= e.minimo;
}

/** ¿Algún canal (de los que se controlan) está en el mínimo o por debajo? Incluye los agotados */
export function tieneStockBajo(p: any): boolean {
  const e = estadoStock(p);
  return canalBajo(e, 'minorista') || canalBajo(e, 'mayorista');
}

/** "Minorista: sin stock · Mayorista: bajo" (solo los canales con problema) */
export function textoEstado(p: any): string {
  const e = estadoStock(p);
  if (!e.controlado) return 'Sin mínimo';
  const partes = (['minorista', 'mayorista'] as Canal[])
    .filter(c => canalBajo(e, c))
    .map(c => `${NOMBRE_CANAL[c]}: ${e[c].total <= 0 ? 'sin stock' : 'bajo'}`);
  return partes.length ? partes.join(' · ') : 'OK';
}

/** Cuántos faltan para llegar al mínimo en un canal (0 si no se controla o ya está por encima) */
export function faltanParaMinimo(p: any, canal: Canal): number {
  const e = estadoStock(p);
  return e[canal].controlado ? Math.max(0, e.minimo - e[canal].total) : 0;
}

/** "iPhone 13 - Negro" (descripción + modelo / color si tiene nombre) */
export function nombreConVariante(p: any): string {
  const color = p?.color && !String(p.color).startsWith('#') ? p.color : null;
  const extra = [p?.modelo, color].filter(Boolean).join(' ');
  return `${p?.descripcion || p?.nombre || 'Sin nombre'}${extra ? ' - ' + extra : ''}`;
}

// ---------------------------------------------------------------------------------------------
// 🔔 Avisos: detectar los canales que ACABAN de quedar con stock bajo
// ---------------------------------------------------------------------------------------------

export interface AlertaStock {
  id: string;
  canal: Canal;
  nombre: string;
  total: number;
  minimo: number;
  agotado: boolean;
  imagen?: string | null;
  colorHex?: string | null;
}

/** Lo que se recuerda de cada producto (por canal) entre una lectura y la siguiente */
export type FotoStock = Map<string, Record<Canal, { total: number; bajo: boolean }>>;

/** Foto del stock de todos los productos (la primera lectura no avisa nada: es la base) */
export function fotoStock(productos: any[]): FotoStock {
  const foto: FotoStock = new Map();
  for (const p of productos || []) {
    if (!p?.id) continue;
    const e = estadoStock(p);
    foto.set(p.id, {
      minorista: { total: e.minorista.total, bajo: canalBajo(e, 'minorista') },
      mayorista: { total: e.mayorista.total, bajo: canalBajo(e, 'mayorista') }
    });
  }
  return foto;
}

/**
 * Compara con la lectura anterior y devuelve los avisos, canal por canal:
 *  - el stock de ese canal BAJÓ (venta, taller, ajuste…) y quedó en el mínimo o por debajo, viniendo de arriba; o
 *  - ya estaba bajo y ahora se quedó en 0.
 * No avisa si solo cambió el mínimo (no bajó el stock), ni por productos nuevos.
 * Pasar stock de un canal al otro avisa solo por el canal que bajó.
 */
export function detectarAlertas(anterior: FotoStock, productos: any[]): { alertas: AlertaStock[]; foto: FotoStock } {
  const foto = fotoStock(productos);
  const alertas: AlertaStock[] = [];
  for (const p of productos || []) {
    if (!p?.id) continue;
    const antesP = anterior.get(p.id);
    if (!antesP) continue;
    const ahoraP = foto.get(p.id)!;
    for (const canal of ['minorista', 'mayorista'] as Canal[]) {
      const antes = antesP[canal];
      const ahora = ahoraP[canal];
      if (ahora.total >= antes.total || !ahora.bajo) continue;
      const recienBajo = !antes.bajo;
      const recienAgotado = antes.total > 0 && ahora.total <= 0;
      if (!recienBajo && !recienAgotado) continue;
      alertas.push({
        id: p.id,
        canal,
        nombre: nombreConVariante(p),
        total: ahora.total,
        minimo: Math.max(0, Number(p.stockMinimo) || 0),
        agotado: ahora.total <= 0,
        imagen: p.imagen || null,
        colorHex: typeof p.color === 'string' && p.color.startsWith('#') ? p.color : null
      });
    }
  }
  return { alertas, foto };
}
