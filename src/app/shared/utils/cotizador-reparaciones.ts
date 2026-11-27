/**
 * 🔧 Cotizador de reparaciones (funciones puras: se prueban sin Angular).
 *
 *  - Plantilla general: rubros (Pantalla, Batería, Pin de carga…), iguales para todos los modelos.
 *  - Cada modelo tiene, por rubro, los REPUESTOS de nuestro stock que le sirven (productos), con una etiqueta opcional (ej. "OLED").
 *  - Cada opción puede tener MANO DE OBRA ($). El mismo producto puede estar dos veces (ej. "OLED con mensaje" y
 *    "OLED sin mensaje": mismo módulo, distinta mano de obra). También hay opciones SIN producto: solo mano de obra
 *    (ej. problema en placa) o con un costo en USD cargado a mano (ej. sistema).
 *  - Precio MAYORISTA: el precio mayorista del repuesto, en pesos (como siempre: sin mano de obra).
 *  - Precio MINORISTA: (precio mayorista del repuesto × dólar + mano de obra) × (1 + recargo %).
 *    Es la fórmula del Excel "Reparaciones minoristas" (recargo 25%, editable en la plantilla). Sin redondeo.
 *  - Solo se ofrecen los repuestos con stock MAYORISTA (el del local donde se repara). En Despacho se ven los sin stock, marcados.
 *    Las opciones sin producto (servicios) siempre se ofrecen.
 *  - Una opción por rubro. Con 2 o más repuestos se puede hacer un descuento en $ (en el local, no en la web).
 */

export interface RubroReparacion {
  id: string;
  nombre: string;                   // 'Pantalla'
}

export interface PlantillaReparaciones {
  rubros: RubroReparacion[];
  /** % que se suma al precio minorista (repuesto + mano de obra). Si no está, 25. */
  recargo?: number;
}

/**
 * Una opción de un rubro del modelo: un producto del stock (con su mano de obra) o un servicio sin producto.
 * (El nombre "RepuestoVinculado" quedó de cuando solo había productos.)
 */
export interface RepuestoVinculado {
  /** Identifica la opción (el mismo producto puede estar dos veces). Las viejas no lo tienen: se usa el productoId. */
  id?: string;
  /** Producto del stock. Sin producto = servicio (solo mano de obra, o costo en USD a mano). */
  productoId?: string | null;
  etiqueta?: string | null;         // lo que ve el cliente (ej. 'OLED sin mensaje'); si no hay, el nombre del producto
  /** Mano de obra en $ (solo para el precio minorista; se le suma el recargo) */
  manoObra?: number | null;
  /** Sin producto: costo del repuesto en USD cargado a mano (ej. sistema). Vacío = solo mano de obra */
  costoUsd?: number | null;
}

export interface ModeloReparacion {
  id?: string;
  nombre: string;                   // 'iPhone 13'
  activo: boolean;
  repuestos: { [rubroId: string]: RepuestoVinculado[] };
  orden?: number;
  actualizado?: any;
}

export type TipoPrecioReparacion = 'minorista' | 'mayorista';

/** Una opción para elegir (con su precio y stock de hoy) */
export interface OpcionRepuesto {
  id: string;                       // clave de la opción (lo que se guarda en la selección)
  productoId: string | null;        // null = servicio sin producto
  etiqueta: string;                 // lo que se muestra
  producto: string;                 // nombre del producto (o "Servicio")
  precio: number;                   // $ final para el cliente
  stock: number;                    // stock mayorista (servicios: 0)
  conStock: boolean;                // servicios: siempre true
  sinRepuesto: boolean;             // servicio (sin producto del stock)
  // Desglose (solo para el local; minorista)
  costo: number;                    // $ del repuesto (precio mayorista × dólar, o costo USD a mano × dólar)
  manoObra: number;                 // $ mano de obra (sin recargo)
  recargo: number;                  // $ del recargo
}

export interface RubroDelModelo {
  rubro: RubroReparacion;
  opciones: OpcionRepuesto[];
}

export interface ItemCotizacionReparacion {
  rubroId: string;
  rubro: string;
  opcionId?: string;
  productoId: string | null;        // null = servicio sin producto
  producto: string;
  etiqueta: string;
  precio: number;                   // $ final
  // Desglose (minorista): precio = costo + manoObra + recargo
  costo?: number;
  manoObra?: number;
  recargo?: number;
}

export interface CotizacionReparacion {
  modeloId: string | null;
  modelo: string;
  tipoPrecio: TipoPrecioReparacion;
  items: ItemCotizacionReparacion[];
  subtotal: number;                 // $ (minorista: con mano de obra y recargo · mayorista: solo repuestos)
  descuento: number;                // $
  total: number;                    // $
  dolar: number | null;             // con el que se pasaron los repuestos en USD
  /** Minorista: % de recargo con que se calculó */
  recargoPct?: number | null;
}

/** Elección: una opción por rubro (su id; null = tildado pero sin elegir; ausente = ese rubro no se repara) */
export type SeleccionReparacion = { [rubroId: string]: string | null | undefined };

export const MAX_RUBROS_REPARACION = 30;
export const MAX_REPUESTOS_POR_RUBRO = 20;
export const AVISO_MANO_DE_OBRA = 'El precio es solo de los repuestos: falta sumar la mano de obra.';
/** % de recargo del precio minorista si la plantilla no tiene uno (el del Excel) */
export const RECARGO_INICIAL = 25;
export const MAX_RECARGO = 300;
export const MAX_MANO_OBRA = 10_000_000;
export const MAX_COSTO_USD = 100_000;

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const limpiarTexto = (t: any) => String(t ?? '').trim().replace(/\s+/g, ' ');

/** Id corto para un rubro (r…) o una opción (o…) nueva */
export function idReparacion(prefijo: 'r' | 'o' = 'r'): string {
  return prefijo + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/** Plantilla con la que arranca (el admin la cambia como quiera) */
export function plantillaInicial(): PlantillaReparaciones {
  return {
    rubros: [
      { id: 'pantalla', nombre: 'Pantalla' },
      { id: 'bateria', nombre: 'Batería' },
      { id: 'pin', nombre: 'Pin de carga' },
      { id: 'camara-trasera', nombre: 'Cámara trasera' },
      { id: 'camara-frontal', nombre: 'Cámara frontal' },
      { id: 'tapa', nombre: 'Tapa trasera' },
      { id: 'parlante', nombre: 'Parlante / auricular' }
    ]
  };
}

/** Limpia y revisa la plantilla. Devuelve la plantilla limpia o el primer error. */
export function validarPlantilla(p: PlantillaReparaciones): { plantilla: PlantillaReparaciones | null; error: string | null } {
  const err = (e: string) => ({ plantilla: null, error: e });
  const rubros: RubroReparacion[] = [];
  const nombres = new Set<string>();
  const ids = new Set<string>();
  for (const [i, r] of (p?.rubros || []).entries()) {
    const nombre = limpiarTexto(r?.nombre);
    if (!nombre) return err(`Escribí el nombre del rubro ${i + 1} (o borralo).`);
    if (nombre.length > 60) return err(`El rubro "${nombre.slice(0, 20)}…" tiene un nombre muy largo.`);
    if (nombres.has(nombre.toLowerCase())) return err(`El rubro "${nombre}" está repetido.`);
    nombres.add(nombre.toLowerCase());
    const id = String(r?.id || '').trim() || idReparacion();
    if (ids.has(id)) return err('Hay rubros con el mismo identificador. Volvé a abrir la plantilla.');
    ids.add(id);
    rubros.push({ id, nombre });
  }
  if (!rubros.length) return err('Cargá al menos un rubro (por ejemplo, Pantalla).');
  if (rubros.length > MAX_RUBROS_REPARACION) return err(`Hasta ${MAX_RUBROS_REPARACION} rubros.`);
  const recargo = p?.recargo === undefined || p?.recargo === null || (p.recargo as any) === '' ? RECARGO_INICIAL : Number(p.recargo);
  if (!isFinite(recargo) || recargo < 0 || recargo > MAX_RECARGO) return err(`El recargo tiene que ser un % entre 0 y ${MAX_RECARGO}.`);
  return { plantilla: { rubros, recargo: r2(recargo) }, error: null };
}

/** % de recargo de la plantilla (25 si no tiene) */
export function recargoDe(p: PlantillaReparaciones | null | undefined): number {
  const n = Number(p?.recargo);
  return p?.recargo === undefined || p?.recargo === null || !isFinite(n) || n < 0 ? RECARGO_INICIAL : n;
}

/** Clave de una opción: su id (las viejas no tienen: el productoId) */
export function claveOpcion(v: RepuestoVinculado | null | undefined, i = 0): string {
  return String(v?.id || v?.productoId || `o${i}`);
}

/** Modelo vacío para el formulario */
export function modeloReparacionVacio(): ModeloReparacion {
  return { nombre: '', activo: true, repuestos: {} };
}

/** Repuestos vinculados del modelo (los modelos viejos no tienen el campo) */
export function repuestosDe(m: ModeloReparacion | null | undefined, rubroId: string): RepuestoVinculado[] {
  const l = (m?.repuestos as any)?.[rubroId];
  return Array.isArray(l) ? l : [];
}

/** Ids de todos los productos vinculados al modelo (sin repetir; los servicios sin producto no cuentan) */
export function productosDelModelo(m: ModeloReparacion | null | undefined): string[] {
  return [...new Set<string>(Object.values(m?.repuestos || {}).flatMap((l: any) => (Array.isArray(l) ? l : []).map((x: any) => String(x?.productoId || ''))).filter(Boolean))];
}

/** Revisa un modelo: deja solo rubros de la plantilla, sin productos repetidos y con etiquetas limpias. */
export function validarModeloReparacion(m: ModeloReparacion, plantilla: PlantillaReparaciones): { modelo: ModeloReparacion | null; error: string | null } {
  const err = (e: string) => ({ modelo: null, error: e });
  const nombre = limpiarTexto(m?.nombre);
  if (nombre.length < 2) return err('Ingresá el nombre del modelo.');
  if (nombre.length > 80) return err('El nombre es muy largo.');

  const repuestos: { [rubroId: string]: RepuestoVinculado[] } = {};
  let cantidad = 0;
  const numero = (v: any) => v === null || v === undefined || String(v).trim() === '' ? null : Number(v);
  for (const r of plantilla?.rubros || []) {
    const ids = new Set<string>();
    const repetidos = new Set<string>();
    const lista: RepuestoVinculado[] = [];
    for (const x of repuestosDe(m, r.id)) {
      const productoId = String(x?.productoId || '').trim() || null;
      const etiqueta = limpiarTexto(x?.etiqueta);
      if (etiqueta.length > 40) return err(`La etiqueta "${etiqueta.slice(0, 20)}…" de ${r.nombre} es muy larga.`);

      const mano = numero(x?.manoObra);
      if (mano !== null && (!isFinite(mano) || mano < 0 || mano > MAX_MANO_OBRA)) return err(`${r.nombre}: revisá la mano de obra de "${etiqueta || 'una opción'}".`);
      const costo = productoId ? null : numero(x?.costoUsd);
      if (costo !== null && (!isFinite(costo) || costo < 0 || costo > MAX_COSTO_USD)) return err(`${r.nombre}: revisá el costo en USD de "${etiqueta || 'una opción'}".`);

      if (!productoId) {
        // Servicio sin producto: necesita nombre y algo de precio
        if (!etiqueta) return err(`${r.nombre}: poné el nombre del servicio (ej. "Problema en placa").`);
        if (!(mano || 0) && !(costo || 0)) return err(`${r.nombre}: "${etiqueta}" no tiene mano de obra ni costo.`);
      }

      // Mismo producto con la misma etiqueta = repetido (con otra etiqueta sí se puede: con / sin mensaje)
      const firma = `${productoId || ''}|${etiqueta.toLowerCase()}`;
      if (repetidos.has(firma)) continue;
      repetidos.add(firma);

      let id = String(x?.id || '').trim();
      if (!id || ids.has(id)) id = ids.has(productoId || '') || !productoId ? idReparacion('o') : (productoId as string);
      ids.add(id);

      lista.push({
        id, productoId, etiqueta: etiqueta || null,
        manoObra: mano !== null ? r2(mano) : null,
        costoUsd: costo !== null ? r2(costo) : null
      });
    }
    if (lista.length > MAX_REPUESTOS_POR_RUBRO) return err(`${r.nombre}: hasta ${MAX_REPUESTOS_POR_RUBRO} opciones.`);
    if (lista.length) { repuestos[r.id] = lista; cantidad += lista.length; }
  }
  if (!cantidad) return err('Cargá al menos una opción (un repuesto del stock o un servicio).');

  return {
    modelo: { ...(m.id ? { id: m.id } : {}), nombre, activo: m.activo !== false, repuestos, orden: Number(m.orden) || 0 },
    error: null
  };
}

/** Nombre para mostrar de un producto del stock */
export function nombreProducto(p: any): string {
  if (!p) return 'Producto';
  const base = limpiarTexto(p.nombre) || limpiarTexto(p.descripcion) || 'Producto';
  const extra = [p.modelo, p.color].map(limpiarTexto).filter(x => x && !base.toLowerCase().includes(x.toLowerCase()));
  return [base, ...extra].join(' · ');
}

/** Stock mayorista del producto */
export function stockRepuesto(p: any): number {
  return Math.max(0, Math.floor(Number(p?.stockMayorista) || 0));
}

/** Precio en $ del producto según la lista (los de USD se pasan con el dólar) */
export function precioRepuesto(p: any, tipo: TipoPrecioReparacion, dolar: number | null): number {
  const base = Number(tipo === 'mayorista' ? p?.precioMayorista : p?.precioMinorista) || 0;
  if (!(base > 0)) return 0;
  if (p?.moneda === 'USD') {
    const d = Number(dolar) || 0;
    return d > 0 ? Math.round(base * d) : 0;
  }
  return r2(base);
}

/**
 * Precio de una opción. Mayorista: el precio mayorista del repuesto (sin mano de obra; los servicios no se ofrecen).
 * Minorista: (precio mayorista del repuesto × dólar + mano de obra) × (1 + recargo %).
 * Devuelve null si no se puede ofrecer (sin precio, o producto que no está).
 */
export function precioOpcion(
  v: RepuestoVinculado,
  producto: any,
  tipo: TipoPrecioReparacion,
  dolar: number | null,
  recargoPct: number
): { precio: number; costo: number; manoObra: number; recargo: number } | null {
  const conProducto = !!v?.productoId;
  if (conProducto && !producto) return null;
  if (tipo === 'mayorista') {
    if (!conProducto) return null;
    const precio = precioRepuesto(producto, 'mayorista', dolar);
    return precio > 0 ? { precio, costo: precio, manoObra: 0, recargo: 0 } : null;
  }
  const d = Number(dolar) || 0;
  let costo = 0;
  if (conProducto) {
    // El costo es el precio MAYORISTA del repuesto (como en el Excel)
    const base = Number(producto?.precioMayorista) || 0;
    if (!(base > 0)) return null;
    if (producto?.moneda === 'USD') { if (!(d > 0)) return null; costo = base * d; }
    else costo = base;
  } else {
    const usd = Number(v?.costoUsd) || 0;
    if (usd > 0) { if (!(d > 0)) return null; costo = usd * d; }
  }
  const manoObra = Math.max(0, Number(v?.manoObra) || 0);
  if (!(costo + manoObra > 0)) return null;
  const factor = 1 + (Number(recargoPct) || 0) / 100;
  const precio = r2((costo + manoObra) * factor);
  const costoR = r2(costo);
  const manoR = r2(manoObra);
  return { precio, costo: costoR, manoObra: manoR, recargo: r2(precio - costoR - manoR) };
}

/**
 * Rubros que se ofrecen en el modelo con sus opciones (en el orden de la plantilla y de lo cargado).
 * @param productos los productos del stock por id (los que no están o no tienen precio no se ofrecen)
 * @param incluirSinStock en Despacho se muestran (marcados); en la web no
 */
export function rubrosDelModelo(
  plantilla: PlantillaReparaciones | null,
  modelo: ModeloReparacion | null,
  productos: { [id: string]: any },
  tipo: TipoPrecioReparacion = 'minorista',
  dolar: number | null = null,
  incluirSinStock = false
): RubroDelModelo[] {
  if (!plantilla || !modelo) return [];
  const recargoPct = recargoDe(plantilla);
  return plantilla.rubros
    .map(rubro => ({
      rubro,
      opciones: repuestosDe(modelo, rubro.id)
        .map((v, i): OpcionRepuesto | null => {
          const p = v.productoId ? productos?.[v.productoId] : null;
          const calc = precioOpcion(v, p, tipo, dolar, recargoPct);
          if (!calc) return null;
          const sinRepuesto = !v.productoId;
          const stock = sinRepuesto ? 0 : stockRepuesto(p);
          const producto = sinRepuesto ? 'Servicio' : nombreProducto(p);
          return {
            id: claveOpcion(v, i), productoId: v.productoId || null,
            etiqueta: limpiarTexto(v.etiqueta) || producto, producto,
            precio: calc.precio, stock, conStock: sinRepuesto || stock > 0, sinRepuesto,
            costo: calc.costo, manoObra: calc.manoObra, recargo: calc.recargo
          };
        })
        .filter((o): o is OpcionRepuesto => !!o && (incluirSinStock || o.conStock))
    }))
    .filter(x => x.opciones.length > 0);
}

/**
 * Calcula la cotización (solo repuestos).
 * @param seleccion un producto por rubro
 * @param descuento $ (solo con 2 o más repuestos; tiene que ser menor al subtotal)
 */
export function calcularCotizacionReparacion(
  plantilla: PlantillaReparaciones | null,
  modelo: ModeloReparacion | null,
  productos: { [id: string]: any },
  seleccion: SeleccionReparacion,
  opciones: { tipo?: TipoPrecioReparacion; dolar?: number | null; descuento?: number | null } = {}
): { resultado: CotizacionReparacion | null; error: string | null } {
  if (!modelo) return { resultado: null, error: null };
  const tipo: TipoPrecioReparacion = opciones.tipo === 'mayorista' ? 'mayorista' : 'minorista';
  const ofrecidos = rubrosDelModelo(plantilla, modelo, productos, tipo, opciones.dolar ?? null, true);
  const items: ItemCotizacionReparacion[] = [];
  for (const r of ofrecidos) {
    const elegido = seleccion?.[r.rubro.id];
    if (!elegido) continue;
    const o = r.opciones.find(x => x.id === elegido);
    if (!o) return { resultado: null, error: `Esa opción de ${r.rubro.nombre} ya no está disponible.` };
    if (!o.conStock) return { resultado: null, error: `${o.etiqueta} (${r.rubro.nombre}) no tiene stock.` };
    items.push({
      rubroId: r.rubro.id, rubro: r.rubro.nombre, opcionId: o.id, productoId: o.productoId, producto: o.producto, etiqueta: o.etiqueta,
      precio: o.precio, costo: o.costo, manoObra: o.manoObra, recargo: o.recargo
    });
  }
  if (!items.length) return { resultado: null, error: null };

  const subtotal = r2(items.reduce((a, x) => a + x.precio, 0));
  const d = r2(Number(opciones.descuento) || 0);
  if (d < 0) return { resultado: null, error: 'El descuento no puede ser negativo.' };
  if (d > 0 && items.length < 2) return { resultado: null, error: 'El descuento se puede hacer con 2 repuestos o más.' };
  if (d > 0 && d >= subtotal) return { resultado: null, error: 'El descuento no puede ser igual o mayor al total.' };
  const dolar = Number(opciones.dolar) > 0 ? Number(opciones.dolar) : null;
  return {
    resultado: {
      modeloId: modelo.id || null, modelo: modelo.nombre, tipoPrecio: tipo, items, subtotal, descuento: d, total: r2(subtotal - d), dolar,
      recargoPct: tipo === 'minorista' ? recargoDe(plantilla) : null
    },
    error: null
  };
}

/** "Pantalla (OLED) + Batería (Original)" */
export function textoReparaciones(r: { items?: ItemCotizacionReparacion[] } | null): string {
  return (r?.items || []).map(i => `${i.rubro} (${i.etiqueta})`).join(' + ');
}

/** "$ 125.000" (sin decimales si es entero; "$ 46.250,50" si tiene centavos) */
export function textoPesos(n: number): string {
  const v = r2(Number(n) || 0);
  return '$ ' + v.toLocaleString('es-AR', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
}

/**
 * Para la orden del taller: cuánto es mano de obra y cuánto repuestos (con el recargo repartido),
 * de forma que sumen el total (el descuento se descuenta de la mano de obra).
 */
export function repartoParaOrden(r: CotizacionReparacion): { manoObra: number | null; repuestos: number | null } {
  if (r.tipoPrecio !== 'minorista') return { manoObra: null, repuestos: r.total > 0 ? r.total : null };
  const factor = 1 + (Number(r.recargoPct) || 0) / 100;
  let mano = r2(r.items.reduce((a, i) => a + (Number(i.manoObra) || 0) * factor, 0) - (Number(r.descuento) || 0));
  let repuestos = r2(r.total - mano);
  if (mano < 0) { repuestos = r2(repuestos + mano); mano = 0; }
  if (repuestos < 0) { mano = r2(mano + repuestos); repuestos = 0; }
  return { manoObra: mano > 0 ? mano : null, repuestos: repuestos > 0 ? repuestos : null };
}
