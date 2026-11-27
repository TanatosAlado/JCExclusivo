/**
 * 📱 "¿Qué iPhone tenés?": detecta para qué modelos de iPhone es cada producto, leyendo su nombre
 * (y el modelo de sus variantes). Funciones puras: se prueban sin Angular.
 *
 *  - Distingue 15 / 15 Plus / 15 Pro / 15 Pro Max (lo del 15 Pro Max no aparece para el 15).
 *  - Entiende listas: "iPhone 12 / 12 Pro", "iPhone 13 14 15", "11 Pro y Pro Max".
 *  - Entiende pegados: "iPhone 11Pro Max", "13promax", "15PRO".
 *  - Solo cuenta modelos que vienen después de la palabra "iPhone" (o en el modelo de una variante).
 */
import { normalizarTexto } from './busqueda';

const SUFIJOS_SIMPLES = ['pro', 'plus', 'max', 'mini', 'air', 'e'];
const CONECTORES = new Set(['y', 'o', 'and']);
const OTRAS_MARCAS = /\b(samsung|galaxy|motorola|moto|xiaomi|redmi|poco|huawei|honor|nokia|lg|tcl|alcatel|oppo|realme|zte|infinix|tecno|ipad|airpods|macbook|watch)\b/;

/** ¿Es la base de un modelo? ("13", "x", "xr", "xs", "se", "16e") */
function esBase(t: string): boolean {
  if (/^\d{1,2}$/.test(t)) {
    const n = Number(t);
    return n >= 4 && n <= 30;
  }
  return t === 'x' || t === 'xr' || t === 'xs' || t === 'se' || /^\d{1,2}e$/.test(t);
}

/** Lee un sufijo desde la posición i: devuelve [sufijo, tokens consumidos] */
function leerSufijo(tokens: string[], i: number): [string, number] {
  const t = tokens[i];
  if (t === 'promax') return ['pro max', 1];
  if (t === 'pro' && tokens[i + 1] === 'max') return ['pro max', 2];
  if (SUFIJOS_SIMPLES.includes(t)) return [t, 1];
  return ['', 0];
}

/** Claves de los modelos que menciona un texto ("13 pro max", "xr", "se", "16e"...) */
export function modelosEnTexto(texto: any, asumirIphone = false): string[] {
  const tokens = normalizarTexto(texto).split(' ').filter(Boolean);
  const encontrados = new Set<string>();
  let i = 0;
  let primera = asumirIphone;   // el modelo de una variante puede no decir "iPhone" ("13 Pro")
  while (i < tokens.length) {
    const arranca = tokens[i] === 'iphone' || tokens[i] === 'iphones';
    const desdeAca = arranca || primera;
    primera = false;
    if (!desdeAca) { i++; continue; }
    if (arranca) i++;
    const inicio = i;
    let ultimaBase = '';
    // Lista de modelos después de "iPhone"
    while (i < tokens.length) {
      const t = tokens[i];
      if (CONECTORES.has(t)) { i++; continue; }
      if (esBase(t)) {
        let base = t;
        i++;
        // "SE 2020", "SE 2", "SE 3ra": la generación es parte del SE
        if (base === 'se' && i < tokens.length && /^(\d{1,4})$/.test(tokens[i]) && !esBaseNueva(tokens, i)) i++;
        const [suf, n] = leerSufijo(tokens, i);
        if (base === 'xs' && suf === 'max') { encontrados.add('xs max'); i += n; ultimaBase = 'xs'; continue; }
        if (/^\d{1,2}$/.test(base) && suf === 'e') { base = base + 'e'; i += n; encontrados.add(base); ultimaBase = base; continue; }
        encontrados.add(suf ? `${base} ${suf}` : base);
        i += n;
        ultimaBase = base;
        continue;
      }
      // "11 Pro y Pro Max": sufijo suelto → con la última base
      const [suf, n] = leerSufijo(tokens, i);
      if (suf && ultimaBase && /^\d{1,2}$/.test(ultimaBase)) {
        encontrados.add(`${ultimaBase} ${suf}`);
        i += n;
        continue;
      }
      break;
    }
    if (i === inicio && !arranca) i++;   // no había modelo: seguir con la palabra siguiente
  }
  return [...encontrados];
}

/** Después de "SE", ¿el número es otro modelo ("se 11") o la generación ("se 2020", "se 2")? */
function esBaseNueva(tokens: string[], i: number): boolean {
  const n = Number(tokens[i]);
  return n >= 6 && n <= 30 && String(n).length <= 2;
}

/** "13 pro max" → "iPhone 13 Pro Max" */
export function nombreModelo(clave: string): string {
  const partes = String(clave || '').split(' ').map(p =>
    p === 'xr' || p === 'xs' || p === 'se' || p === 'x' ? p.toUpperCase()
      : /^\d+e$/.test(p) ? p
      : p.charAt(0).toUpperCase() + p.slice(1));
  return 'iPhone ' + partes.join(' ');
}

/** Para ordenar: más nuevo primero, y dentro de cada número: Pro Max, Pro, Air, Plus, base, mini, e */
export function ordenModelo(clave: string): number {
  const [base, ...resto] = String(clave || '').split(' ');
  const suf = resto.join(' ');
  const numBase = base === 'x' ? 10 : base === 'xr' ? 10.1 : base === 'xs' ? 10.2 : base === 'se' ? 8.5
    : /^\d+e$/.test(base) ? Number(base.slice(0, -1)) - 0.05 : Number(base) || 0;
  const pesoSuf: { [k: string]: number } = { 'pro max': 0.06, 'max': 0.06, 'pro': 0.05, 'air': 0.04, 'plus': 0.03, '': 0.02, 'mini': 0.01 };
  return numBase + (pesoSuf[suf] ?? 0.02);
}

export function ordenarModelos(claves: string[]): string[] {
  return [...new Set(claves)].sort((a, b) => ordenModelo(b) - ordenModelo(a));
}

/**
 * Modelos de un producto de la grilla: nombre + modelo + variantes (y el modelo si es un equipo).
 * El modelo de una variante se lee aunque no diga "iPhone" ("13 Pro").
 */
export function modelosDeProducto(p: any): string[] {
  const out = new Set<string>();
  const sumar = (lista: string[]) => lista.forEach(m => out.add(m));
  sumar(modelosEnTexto(p?.descripcion));
  sumar(modelosEnTexto(p?.subdescripcion));
  if (p?.modelo) sumar(modelosEnTexto(p.modelo, true));
  for (const v of (p?.variantes || [])) {
    if (v?.modelo) sumar(modelosEnTexto(v.modelo, true));
  }
  if (p?.esEquipo && p?.equipo?.modelo) sumar(modelosEnTexto(p.equipo.modelo, true));
  return [...out];
}

/**
 * Producto "universal": no nombra ningún modelo de iPhone ni de otra marca (cables, cargadores, auriculares...).
 * Los equipos nunca son universales.
 */
export function esUniversal(p: any, modelos: string[]): boolean {
  if (p?.esEquipo || modelos.length) return false;
  const texto = normalizarTexto([p?.descripcion, p?.subdescripcion, p?.modelo, p?.marca].filter(Boolean).join(' '));
  return !OTRAS_MARCAS.test(texto);
}
