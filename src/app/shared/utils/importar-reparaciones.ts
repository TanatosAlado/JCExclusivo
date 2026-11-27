/**
 * 📥 Importar el Excel "Reparaciones minoristas" al cotizador (funciones puras, se prueban sin Angular).
 *
 * El Excel tiene: una fila por equipo (columna A) y una columna por reparación. Encabezados en 3 filas:
 *   fila "grupo"    → MODULO, BATERIA, PIN DE CARGA, LIMPIEZA, CAMARA DELANTERA… (las celdas combinadas se repiten)
 *   fila "variante" → C/MENSAJE, S/MENSAJE, COMPLETA, SPEAKE (ARRIBA)…
 *   fila "EQUIPO"   → INCELL, OLED, ORIGINAL, C/CONDICION, S/FACE ID…
 * Cada celda es `((USD × dólar) + mano de obra) × 1,25` (o un monto fijo, ej. limpieza).
 *
 * De cada celda sale una (o varias) opciones del modelo:
 *  - USD > 0 → los repuestos del stock que le sirven (por modelo y calidad), cada uno con esa mano de obra.
 *    Si hay varios (ej. Incell, Incell JK, Incell Premium), van todos: el cliente elige.
 *  - USD 0 y mano > 0 → servicio sin repuesto (solo mano de obra). Monto fijo → servicio (mano = monto / (1 + recargo)).
 *  - "Sistema" no tiene producto: va como servicio con el costo en USD del Excel.
 *  - Todo en 0 → no se ofrece.
 */

import { ModeloReparacion, PlantillaReparaciones, RepuestoVinculado, RubroReparacion, idReparacion } from './cotizador-reparaciones';

/** Una celda tal como la da la librería de Excel: valor y fórmula (sin el "=") */
export interface CeldaExcel {
  v?: any;
  f?: string | null;
}

export interface OpcionImportada {
  rubroId: string;
  opcion: RepuestoVinculado;
  celda: string;               // "E6"
  usd: number;                 // USD del Excel (0 = sin repuesto)
  manoObra: number;
  producto?: any | null;
  /** Precio mayorista del producto en USD (para comparar con el Excel) */
  usdProducto?: number | null;
}

export interface ModeloImportado {
  clave: string;
  nombre: string;              // como queda en el cotizador
  nombreExcel: string;
  existente: ModeloReparacion | null;
  opciones: OpcionImportada[];
  /** Opciones que ya tenía el modelo en esos rubros y se reemplazan */
  reemplaza: number;
}

export interface Faltante {
  modelo: string;
  rubro: string;
  etiqueta: string;
  celda: string;
  usd: number;
  manoObra: number;
}

export interface AvisoImportacion {
  modelo: string;
  rubro: string;
  celda: string;
  tipo: 'recargo' | 'mano' | 'precio' | 'formato';
  texto: string;
}

export interface PlanImportacion {
  rubrosNuevos: RubroReparacion[];
  /** La plantilla como queda (con los rubros nuevos al final) */
  plantilla: PlantillaReparaciones;
  modelos: ModeloImportado[];
  faltantes: Faltante[];
  avisos: AvisoImportacion[];
  columnas: { columna: string; rubro: string; etiqueta: string }[];
  error: string | null;
}

// -------------------------------------------------------------------------------------------
// Textos
// -------------------------------------------------------------------------------------------

const sinAcentos = (t: any) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = (t: any) => sinAcentos(t).toLowerCase().replace(/\s+/g, ' ').trim();
const limpio = (t: any) => String(t ?? '').replace(/\s+/g, ' ').trim();

/** "C/MENSAJE" → "con mensaje", "S/FACE ID" → "sin Face ID", "INCELL" → "Incell" */
export function humanizar(t: any): string {
  let s = limpio(t);
  if (!s) return '';
  s = s.replace(/\bC\s*\//gi, 'con ').replace(/\bS\s*\//gi, 'sin ');
  const especiales: { [k: string]: string } = {
    oled: 'OLED', incell: 'Incell', original: 'Original', 'face id': 'Face ID', speake: 'speaker', condicion: 'condición'
  };
  s = s.toLowerCase();
  for (const [k, v] of Object.entries(especiales)) s = s.replace(new RegExp(`\\b${k}\\b`, 'g'), v);
  s = s.replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Letra de columna de Excel (0 → A) */
export function letraColumna(c: number): string {
  let s = '';
  let n = c + 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

// -------------------------------------------------------------------------------------------
// Modelos de iPhone: "IP 13 P M", "IP X S MAX", "Iphone 12/12Pro" → clave "13promax", "xsmax", ["12", "12pro"]
// -------------------------------------------------------------------------------------------

const SUFIJOS: { [k: string]: string } = { pro: 'pro', p: 'pro', max: 'max', m: 'max', plus: 'plus', mini: 'mini', e: 'e', s: 's' };

/** Separa "12mini" → "12 mini", "xsm" → "xs max", "13pm" → "13 pro max" */
function tokensModelo(t: string): string[] {
  let s = norm(t).replace(/[(),.]/g, ' ');
  s = s.replace(/([a-z])(\d)/g, '$1 $2');              // ip14 → ip 14 · se3 → se 3
  s = s.replace(/(\d+)([a-z]+)/g, '$1 $2');            // 12mini → 12 mini · 6s → 6 s
  s = s.replace(/\bxsm\b/g, 'xs max').replace(/\bpm\b/g, 'pro max').replace(/\bsp\b/g, 's plus');   // 6SP = 6S Plus
  return s.split(' ').filter(Boolean);
}

/** Clave de un modelo a partir de sus palabras (desde la generación). null si no empieza con una generación. */
function claveDesdeTokens(tokens: string[]): string | null {
  if (!tokens.length) return null;
  let i = 0;
  let gen = tokens[0];
  if (/^\d{1,2}$/.test(gen)) {
    // ok: 6..17
  } else if (['x', 'xs', 'xr', 'se', 'se2', 'se3', 'air'].includes(gen)) {
    if (gen === 'x' && tokens[1] === 's') { gen = 'xs'; i++; }
    if (gen === 'x' && tokens[1] === 'r') { gen = 'xr'; i++; }
    if (gen === 'se' && /^\d$/.test(tokens[1] || '')) { gen = 'se' + tokens[1]; i++; }
  } else {
    return null;
  }
  const partes = [gen];
  const sinPro = /^[678]s?$/.test(gen);   // el 6, 7 y 8 no tienen Pro: "7P" es 7 Plus
  for (let j = i + 1; j < tokens.length; j++) {
    let s = SUFIJOS[tokens[j]];
    if (!s) break;
    if (s === 'pro' && sinPro) s = 'plus';
    if (tokens[j] === 'm' && !partes.includes('pro')) s = 'mini';   // "12M" = 12 mini · "13 P M" = 13 Pro Max
    // "p m" / "p max" = pro max · "s" solo justo después del número (6 s plus)
    if (s === 's' && partes.length > 1) break;
    if (partes[partes.length - 1] === s) continue;
    partes.push(s);
  }
  // "6 s" → "6s", "16 e" → "16e"
  return partes.join('');
}

/** Clave del modelo de un nombre del Excel o del cotizador ("IP 13 P M", "iPhone 13 Pro Max", "15 PRO MAX") */
export function claveModelo(nombre: any): string | null {
  let tokens = tokensModelo(nombre);
  while (tokens.length && ['ip', 'iphone', 'apple'].includes(tokens[0])) tokens = tokens.slice(1);
  return claveDesdeTokens(tokens);
}

/** "13promax" → "iPhone 13 Pro Max", "xsmax" → "iPhone XS Max", "16e" → "iPhone 16e", "12mini" → "iPhone 12 mini" */
export function nombreModelo(clave: string): string {
  const m = /^(\d{1,2}|xs|xr|x|se\d?|air)(.*)$/.exec(clave);
  if (!m) return 'iPhone ' + clave;
  let gen = m[1];
  let resto = m[2];
  if (/^\d/.test(gen) && (resto.startsWith('s') || resto.startsWith('e'))) { gen += resto[0]; resto = resto.slice(1); }
  const genTxt = /^\d/.test(gen) ? gen.toUpperCase().replace(/E$/, 'e') : gen === 'air' ? 'Air' : gen.toUpperCase();
  const sufijos: string[] = [];
  for (const s of ['pro', 'max', 'plus', 'mini']) {
    if (resto.startsWith(s)) { sufijos.push(s === 'mini' ? 'mini' : s.charAt(0).toUpperCase() + s.slice(1)); resto = resto.slice(s.length); }
  }
  return ['iPhone', genTxt, ...sufijos].join(' ');
}

/** Desde dónde empieza el modelo en el nombre de un producto (después de "iPhone", o desde la primera generación) */
function textoModeloProducto(descripcion: any): string | null {
  const t = norm(descripcion);
  const m = /\b(?:i?phone)\b(.*)$/.exec(t);
  if (m) return m[1];
  // Sin "iPhone" (ej. "BUZZER 13 PRO MAX", "LENTE VIDRIO DE CAMARA 12M/12")
  const g = /(?:^|[\s/])((?:\d{1,2}[a-z]*|xs|xr|x|se\d?|air)(?=$|[\s/]).*)$/.exec(t);
  return g ? g[1] : null;
}

/** Claves de los modelos que nombra un producto ("Bateria Ampsentrix Iphone 12/12Pro" → ["12", "12pro"]) */
export function clavesModeloProducto(descripcion: any): string[] {
  const texto = textoModeloProducto(descripcion);
  if (texto === null) return [];
  const segmentos = texto.split('/');
  const claves: string[] = [];
  let ultimaGen = '';
  for (const seg of segmentos) {
    let tokens = tokensModelo(seg);
    if (tokens.length && !claveDesdeTokens(tokens) && ultimaGen) tokens = [ultimaGen, ...tokens];   // "12/Pro" → 12 pro
    const c = claveDesdeTokens(tokens);
    if (!c) continue;
    claves.push(c);
    ultimaGen = tokens[0];
  }
  return [...new Set(claves)];
}

// -------------------------------------------------------------------------------------------
// Rubros y repuestos
// -------------------------------------------------------------------------------------------

interface ReglaRubro {
  id: string;
  nombre: string;
  alias: string[];                    // nombres del grupo en el Excel (normalizados)
  subrubros: string[];                // subrubros del stock donde buscar (normalizados)
  palabras?: RegExp;                  // el nombre del producto tiene que tener esto (si se indica)
  sinProducto?: boolean;              // no se busca producto: el USD va como costo a mano (sistema)
}

const REGLAS: ReglaRubro[] = [
  { id: 'pantalla', nombre: 'Pantalla', alias: ['modulo', 'pantalla', 'modulos'], subrubros: ['modulos'] },
  { id: 'bateria', nombre: 'Batería', alias: ['bateria', 'baterias'], subrubros: ['baterias'] },
  { id: 'pin', nombre: 'Pin de carga', alias: ['pin de carga', 'pin'], subrubros: ['flex de carga'] },
  { id: 'limpieza', nombre: 'Limpieza', alias: ['limpieza'], subrubros: [] },
  { id: 'camara-frontal', nombre: 'Cámara frontal', alias: ['camara delantera', 'camara frontal'], subrubros: ['camaras delanteras'] },
  { id: 'camara-trasera', nombre: 'Cámara trasera', alias: ['camara trasera'], subrubros: ['camaras traseras'] },
  { id: 'tapa', nombre: 'Tapa trasera', alias: ['tapa', 'tapa trasera'], subrubros: ['tapas'] },
  { id: 'carcasa', nombre: 'Carcasa', alias: ['carcasa'], subrubros: ['tapas', 'carcasas'], palabras: /carcasa/ },
  { id: 'lente', nombre: 'Lente de cámara', alias: ['lente camara', 'lente de camara'], subrubros: ['lente de camara'] },
  { id: 'parlante', nombre: 'Parlante / auricular', alias: ['cambio parlante', 'parlante'], subrubros: ['parlantes'] },
  { id: 'sistema', nombre: 'Sistema', alias: ['sistema'], subrubros: [], sinProducto: true },
  { id: 'placa', nombre: 'Problema en placa', alias: ['problema en placa', 'placa'], subrubros: [] },
  { id: 'faceid', nombre: 'Face ID', alias: ['face id'], subrubros: [] }
];

/** Calidad que pide la columna (para filtrar módulos) */
function calidadDe(etiquetaColumna: string): RegExp | null {
  const t = norm(etiquetaColumna);
  if (/\bincell\b/.test(t)) return /\bincell\b/;
  if (/\boled\b/.test(t)) return /\boled\b/;
  if (/\boriginal\b/.test(t)) return /\boriginal\b/;
  return null;
}

/**
 * "Modulo Incell JK Iphone 13" → "Incell JK" (lo que distingue al producto). Con color: "Tapa trasera iPhone 13" Negro → "Negro".
 */
export function varianteProducto(descripcion: any, color: any = null): string {
  let t = limpio(descripcion);
  if (/\b(?:i?phone)\b/i.test(t)) t = t.replace(/\b(?:i?phone)\b.*$/i, '');           // saca el modelo
  else t = t.replace(/(?:^|\s)(?:\d{1,2}[a-z]*|xs|xr|x|se\d?|air)(?=$|[\s/]).*$/i, '');
  t = t.replace(/^(m[oó]dulo|bater[ií]a|flex de carga|flex|c[aá]mara (trasera|delantera|frontal)|tapa( trasera)?|lente( vidrio)?( de c[aá]mara)?|parlante|carcasa)\s*/i, '');
  t = limpio(t);
  const palabras = t ? t.split(' ').map(w => /^[A-Z0-9]{2,4}$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()) : [];
  const c = limpio(color);
  if (c && !c.startsWith('#') && !palabras.some(w => norm(w) === norm(c))) palabras.push(c.charAt(0).toUpperCase() + c.slice(1));
  return palabras.join(' ');
}

/** Para comparar con el Excel: precio mayorista en USD (null si está en pesos o sin precio) */
function usdDeProducto(p: any): number | null {
  const n = Number(p?.precioMayorista) || 0;
  return p?.moneda === 'USD' && n > 0 ? n : null;
}

// -------------------------------------------------------------------------------------------
// Celdas
// -------------------------------------------------------------------------------------------

/** "((10*A3)+20000)*1.25" → { usd: 10, mano: 20000, factor: 1.25 } */
export function leerFormula(f: any): { usd: number; mano: number; factor: number } | null {
  const s = String(f ?? '').replace(/\s+/g, '').replace(/^=/, '').replace(/\$/g, '').replace(/,/g, '.');
  const m = /^\(\(([\d.]+)\*[A-Z]+\d+\)\+([\d.]+)\)\*([\d.]+)$/i.exec(s)
    || /^\(([\d.]+)\*[A-Z]+\d+\+([\d.]+)\)\*([\d.]+)$/i.exec(s);
  if (!m) return null;
  const [usd, mano, factor] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return [usd, mano, factor].every(isFinite) ? { usd, mano, factor } : null;
}

// -------------------------------------------------------------------------------------------
// Armar el plan
// -------------------------------------------------------------------------------------------

/**
 * Lee la hoja y arma lo que se va a cargar (no guarda nada).
 * @param hoja filas × columnas (0 = columna A)
 * @param stock todos los productos
 * @param conCostoSinProducto si un repuesto no está en el stock, cargarlo igual como servicio con el USD del Excel
 */
export function armarPlanImportacion(
  hoja: CeldaExcel[][],
  plantilla: PlantillaReparaciones,
  modelosActuales: ModeloReparacion[],
  stock: any[],
  recargoPct: number,
  conCostoSinProducto = false
): PlanImportacion {
  const vacio = (error: string): PlanImportacion =>
    ({ rubrosNuevos: [], plantilla, modelos: [], faltantes: [], avisos: [], columnas: [], error });
  const texto = (r: number, c: number) => limpio(hoja[r]?.[c]?.v);

  // 1. Encabezados: la fila que dice "EQUIPO" en la columna A
  const filaEquipo = hoja.findIndex(fila => norm(fila?.[0]?.v) === 'equipo');
  if (filaEquipo < 2) return vacio('No encontré la fila de encabezados (la que dice "EQUIPO" en la columna A).');
  const fGrupo = filaEquipo - 2;
  const fVariante = filaEquipo - 1;
  const ancho = Math.max(...hoja.map(f => f?.length || 0));

  // 2. Columnas → grupo (rubro) y etiqueta
  interface Columna { c: number; regla: ReglaRubro; etiqueta: string; grupo: string; }
  const columnas: Columna[] = [];
  let grupo = '';
  let bloqueInicio = 1;
  let etiquetasBloque: string[] = [];
  const bloques: { inicio: number; fin: number; variante: string }[] = [];
  const cerrarBloque = (fin: number) => {
    if (fin < bloqueInicio) return;
    const variantes = [];
    for (let c = bloqueInicio; c <= fin; c++) if (texto(fVariante, c)) variantes.push(texto(fVariante, c));
    bloques.push({ inicio: bloqueInicio, fin, variante: variantes.join(' ') });
  };
  const grupoDe: string[] = [];
  for (let c = 1; c < ancho; c++) {
    const g = texto(fGrupo, c);
    const sub = norm(texto(filaEquipo, c));
    // Columna sin ningún encabezado: no es una reparación (no hereda el grupo de la anterior)
    if (!g && !sub && !texto(fVariante, c)) { cerrarBloque(c - 1); bloqueInicio = c + 1; grupo = ''; grupoDe[c] = ''; continue; }
    if (g) {
      cerrarBloque(c - 1);
      grupo = g; bloqueInicio = c; etiquetasBloque = [];
    } else if (sub && etiquetasBloque.includes(sub)) {
      // Se repite la calidad dentro del mismo grupo (INCELL OLED ORIGINAL | INCELL OLED ORIGINAL): bloque nuevo
      cerrarBloque(c - 1);
      bloqueInicio = c; etiquetasBloque = [];
    }
    if (sub) etiquetasBloque.push(sub);
    grupoDe[c] = grupo;
  }
  cerrarBloque(ancho - 1);

  const rubrosNuevos: RubroReparacion[] = [];
  const rubros = [...(plantilla?.rubros || [])];
  const rubroPara = (regla: ReglaRubro): RubroReparacion => {
    const nombres = [regla.nombre, ...regla.alias].map(norm);
    let r = rubros.find(x => x.id === regla.id || nombres.includes(norm(x.nombre)));
    if (!r) {
      r = { id: rubros.some(x => x.id === regla.id) ? idReparacion() : regla.id, nombre: regla.nombre };
      rubros.push(r);
      rubrosNuevos.push(r);
    }
    return r;
  };

  for (let c = 1; c < ancho; c++) {
    const g = grupoDe[c];
    if (!g) continue;
    const regla = REGLAS.find(x => x.alias.includes(norm(g)));
    if (!regla) continue;
    const bloque = bloques.find(b => c >= b.inicio && c <= b.fin);
    // La variante de la propia columna (SPEAKER / BUZZER); si no tiene, la del bloque (C/MENSAJE va sobre 3 columnas)
    const variante = texto(fVariante, c) || bloque?.variante || '';
    const etiqueta = [humanizar(texto(filaEquipo, c)), humanizar(variante).toLowerCase()].filter(Boolean).join(' ');
    columnas.push({ c, regla, etiqueta: etiqueta.charAt(0).toUpperCase() + etiqueta.slice(1), grupo: g });
  }
  if (!columnas.length) return vacio('No reconocí ninguna columna de reparación (Módulo, Batería, Pin de carga…).');

  // 3. Stock de repuestos por modelo
  const repuestos = (stock || []).filter(p => /repuesto/.test(norm(p?.rubro)));
  const clavesPorProducto = new Map<string, string[]>();
  repuestos.forEach(p => clavesPorProducto.set(p.id, clavesModeloProducto(p.descripcion || p.nombre)));

  const porClaveActual = new Map<string, ModeloReparacion>();
  (modelosActuales || []).forEach(m => { const k = claveModelo(m.nombre); if (k && !porClaveActual.has(k)) porClaveActual.set(k, m); });

  const factorEsperado = 1 + (Number(recargoPct) || 0) / 100;
  const modelos = new Map<string, ModeloImportado>();
  const faltantes: Faltante[] = [];
  const avisos: AvisoImportacion[] = [];

  // Mano de obra típica de cada columna (para avisar las que parecen mal tipeadas, ej. 4.000 entre 40.000)
  const manosColumna = new Map<number, number[]>();

  for (let r = filaEquipo + 1; r < hoja.length; r++) {
    const nombreExcel = texto(r, 0);
    if (!nombreExcel) continue;
    const clave = claveModelo(nombreExcel);
    if (!clave) {
      avisos.push({ modelo: nombreExcel, rubro: '', celda: `A${r + 1}`, tipo: 'formato', texto: 'No reconocí el modelo: se saltea la fila.' });
      continue;
    }
    const existente = porClaveActual.get(clave) || null;
    const modelo: ModeloImportado = modelos.get(clave) || {
      clave, nombre: existente?.nombre || nombreModelo(clave), nombreExcel, existente, opciones: [], reemplaza: 0
    };
    modelos.set(clave, modelo);

    for (const col of columnas) {
      const celda = hoja[r]?.[col.c];
      const ref = `${letraColumna(col.c)}${r + 1}`;
      if (!celda || (celda.v === null || celda.v === undefined || celda.v === '') && !celda.f) continue;
      const rubro = rubroPara(col.regla);

      let usd = 0;
      let mano = 0;
      if (celda.f) {
        const l = leerFormula(celda.f);
        if (!l) {
          avisos.push({ modelo: modelo.nombre, rubro: rubro.nombre, celda: ref, tipo: 'formato', texto: `Fórmula que no reconozco (=${celda.f}): se saltea.` });
          continue;
        }
        usd = l.usd; mano = l.mano;
        if (Math.abs(l.factor - factorEsperado) > 1e-9 && (usd > 0 || mano > 0)) {
          avisos.push({ modelo: modelo.nombre, rubro: rubro.nombre, celda: ref, tipo: 'recargo',
            texto: `En el Excel multiplica por ${String(l.factor).replace('.', ',')} y no por ${String(factorEsperado).replace('.', ',')}: se usa el recargo del cotizador.` });
        }
      } else if (typeof celda.v === 'number' && isFinite(celda.v)) {
        // Monto fijo (ej. limpieza): es el precio final → mano de obra sin el recargo
        mano = Math.round((celda.v / factorEsperado) * 100) / 100;
      } else {
        if (limpio(celda.v)) avisos.push({ modelo: modelo.nombre, rubro: rubro.nombre, celda: ref, tipo: 'formato', texto: `"${limpio(celda.v)}" no es un precio: se saltea.` });
        continue;
      }
      if (!(usd > 0) && !(mano > 0)) continue;   // en 0: no se ofrece
      if (mano > 0) (manosColumna.get(col.c) || manosColumna.set(col.c, []).get(col.c)!).push(mano);

      const etiquetaColumna = col.etiqueta;

      // Servicio: sin repuesto
      if (!(usd > 0) || col.regla.sinProducto) {
        modelo.opciones.push({
          rubroId: rubro.id, celda: ref, usd, manoObra: mano,
          opcion: {
            id: idReparacion('o'), productoId: null,
            etiqueta: (etiquetaColumna || rubro.nombre).slice(0, 40),
            manoObra: mano || null, costoUsd: usd > 0 ? usd : null
          }
        });
        continue;
      }

      // Repuesto del stock: los del modelo, del subrubro y de la calidad que pide la columna
      const calidad = col.regla.id === 'pantalla' ? calidadDe(etiquetaColumna) : null;
      const candidatos = repuestos
        .filter(p => col.regla.subrubros.includes(norm(p.subrubro)))
        .filter(p => (clavesPorProducto.get(p.id) || []).includes(clave))
        .filter(p => !col.regla.palabras || col.regla.palabras.test(norm(p.descripcion || p.nombre)))
        .filter(p => !calidad || calidad.test(norm(p.descripcion || p.nombre)))
        .filter(p => !(col.regla.id === 'tapa' && /carcasa/.test(norm(p.descripcion || p.nombre))))
        .filter(p => {
          if (col.regla.id !== 'parlante') return true;
          const n = norm(p.descripcion || p.nombre);
          const e = norm(etiquetaColumna);
          if (/speaker|arriba|auricular/.test(e)) return /speaker|parlante interno|auricular/.test(n);
          if (/buzzer|abajo|altavoz/.test(e)) return /buzzer|altavoz/.test(n);
          return true;
        })
        .sort((a, b) => (Number(a.precioMayorista) || 0) - (Number(b.precioMayorista) || 0));

      if (!candidatos.length) {
        if (conCostoSinProducto) {
          modelo.opciones.push({
            rubroId: rubro.id, celda: ref, usd, manoObra: mano,
            opcion: { id: idReparacion('o'), productoId: null, etiqueta: (etiquetaColumna || rubro.nombre).slice(0, 40), manoObra: mano || null, costoUsd: usd }
          });
        } else {
          faltantes.push({ modelo: modelo.nombre, rubro: rubro.nombre, etiqueta: etiquetaColumna, celda: ref, usd, manoObra: mano });
        }
        continue;
      }

      // Lo que se agrega a la etiqueta para distinguir la columna (con / sin mensaje, con / sin Face ID…)
      const extraColumna = calidad ? etiquetaColumna.replace(/^(incell|oled|original)\s*/i, '') : etiquetaColumna;
      for (const p of candidatos) {
        const variante = varianteProducto(p.descripcion || p.nombre, p.color) || etiquetaColumna || rubro.nombre;
        const etiqueta = [variante, extraColumna && !norm(variante).includes(norm(extraColumna)) ? extraColumna.toLowerCase() : '']
          .filter(Boolean).join(' ').slice(0, 40);
        const usdProducto = usdDeProducto(p);
        modelo.opciones.push({
          rubroId: rubro.id, celda: ref, usd, manoObra: mano, producto: p, usdProducto,
          opcion: { id: idReparacion('o'), productoId: p.id, etiqueta, manoObra: mano || null }
        });
        if (usdProducto !== null && Math.abs(usdProducto - usd) / usd > 0.15) {
          avisos.push({ modelo: modelo.nombre, rubro: rubro.nombre, celda: ref, tipo: 'precio',
            texto: `${variante}: en el Excel USD ${usd}, en el stock USD ${usdProducto}. Se usa el del stock.` });
        } else if (usdProducto === null) {
          avisos.push({ modelo: modelo.nombre, rubro: rubro.nombre, celda: ref, tipo: 'precio',
            texto: `${variante}: el producto ${Number(p.precioMayorista) > 0 ? 'está en pesos' : 'no tiene precio mayorista'} (en el Excel USD ${usd}).` });
        }
      }
    }
  }

  // 4. Mano de obra que parece mal tipeada (menos de un cuarto de la más común de la columna)
  for (const m of modelos.values()) {
    for (const o of m.opciones) {
      const col = columnas.find(c => `${letraColumna(c.c)}` === o.celda.replace(/\d+$/, ''));
      const lista = col ? manosColumna.get(col.c) || [] : [];
      if (!(o.manoObra > 0) || lista.length < 4) continue;
      const orden = [...lista].sort((a, b) => a - b);
      const mediana = orden[Math.floor(orden.length / 2)];
      if (o.manoObra < mediana / 4 && !avisos.some(a => a.celda === o.celda && a.tipo === 'mano')) {
        avisos.push({ modelo: m.nombre, rubro: rubros.find(r => r.id === o.rubroId)?.nombre || '', celda: o.celda, tipo: 'mano',
          texto: `Mano de obra $ ${o.manoObra.toLocaleString('es-AR')}: parece baja (en esa columna suele ser $ ${mediana.toLocaleString('es-AR')}). Revisala.` });
      }
    }
  }

  // 5. Etiquetas repetidas dentro del mismo rubro (dos productos con el mismo nombre): se numeran
  for (const m of modelos.values()) {
    const vistas = new Map<string, number>();
    for (const o of m.opciones) {
      const k = `${o.rubroId}|${norm(o.opcion.etiqueta)}`;
      const n = (vistas.get(k) || 0) + 1;
      vistas.set(k, n);
      if (n > 1) o.opcion.etiqueta = `${String(o.opcion.etiqueta || '').slice(0, 36)} (${n})`;
    }
    const porRubro = new Map<string, number>();
    m.opciones.forEach(o => porRubro.set(o.rubroId, (porRubro.get(o.rubroId) || 0) + 1));
    porRubro.forEach((n, rid) => {
      if (n > 20) avisos.push({ modelo: m.nombre, rubro: rubros.find(r => r.id === rid)?.nombre || '', celda: '', tipo: 'formato',
        texto: `Tiene ${n} opciones: se cargan las primeras 20 (el máximo por rubro).` });
    });
    const rubrosTocados = new Set(m.opciones.map(o => o.rubroId));
    m.reemplaza = m.existente
      ? Object.entries(m.existente.repuestos || {}).filter(([rid]) => rubrosTocados.has(rid)).reduce((a, [, l]) => a + (Array.isArray(l) ? l.length : 0), 0)
      : 0;
  }

  return {
    rubrosNuevos,
    plantilla: { ...plantilla, rubros },
    modelos: [...modelos.values()].filter(m => m.opciones.length),
    faltantes,
    avisos,
    columnas: columnas.map(c => ({ columna: letraColumna(c.c), rubro: rubroPara(c.regla).nombre, etiqueta: c.etiqueta })),
    error: null
  };
}

/**
 * Los modelos como quedan para guardar: a los que ya existían se les reemplazan los rubros del Excel
 * (los demás rubros quedan como estaban); los nuevos quedan activos (la web sigue apagada aparte).
 */
export function modelosParaGuardar(plan: PlanImportacion): ModeloReparacion[] {
  return plan.modelos.map(m => {
    const repuestos: { [rubroId: string]: RepuestoVinculado[] } = { ...(m.existente?.repuestos || {}) };
    const porRubro = new Map<string, RepuestoVinculado[]>();
    m.opciones.forEach(o => (porRubro.get(o.rubroId) || porRubro.set(o.rubroId, []).get(o.rubroId)!).push(o.opcion));
    porRubro.forEach((lista, rid) => repuestos[rid] = lista.slice(0, 20));
    return {
      ...(m.existente?.id ? { id: m.existente.id } : {}),
      nombre: m.nombre,
      activo: m.existente ? m.existente.activo !== false : true,
      repuestos,
      orden: Number(m.existente?.orden) || 0
    };
  });
}
