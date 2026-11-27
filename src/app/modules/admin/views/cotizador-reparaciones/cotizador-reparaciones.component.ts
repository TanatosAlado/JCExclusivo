import { Component, OnInit } from '@angular/core';
import Swal from 'sweetalert2';
import { take } from 'rxjs/operators';
import {
  CotizadorReparacionesService, CotizadorReparacionesError, CotizacionReparacionGuardada
} from '../../services/cotizador-reparaciones.service';
import {
  CotizacionReparacion, ModeloReparacion, PlantillaReparaciones, RepuestoVinculado, TipoPrecioReparacion,
  MAX_REPUESTOS_POR_RUBRO, MAX_RUBROS_REPARACION, RECARGO_INICIAL, claveOpcion, idReparacion, modeloReparacionVacio, nombreProducto,
  precioOpcion, productosDelModelo, recargoDe, repuestosDe, stockRepuesto, textoPesos, textoReparaciones, validarModeloReparacion, validarPlantilla
} from 'src/app/shared/utils/cotizador-reparaciones';
import { normalizarTexto as normalizar } from 'src/app/shared/utils/busqueda';
import { InfoEmpresaService } from 'src/app/shared/services/info-empresa.service';

/**
 * 🔧 Gestiones → Cotizador de reparaciones.
 *  - Plantilla: rubros (Pantalla, Batería…), iguales para todos los modelos.
 *  - Modelos: por rubro, las opciones: repuestos de nuestro stock (precio y stock salen del producto) con su mano de obra,
 *    o servicios sin producto (solo mano de obra, o costo en USD a mano).
 *  - Precio minorista = (precio mayorista del repuesto × dólar de Empresa + mano de obra) × (1 + recargo %).
 *  - Carga rápida: la misma mano de obra a varios modelos. Importar: desde el Excel de precios.
 */
@Component({
  selector: 'app-cotizador-reparaciones',
  templateUrl: './cotizador-reparaciones.component.html',
  styleUrls: ['./cotizador-reparaciones.component.css']
})
export class CotizadorReparacionesComponent implements OnInit {

  plantilla: PlantillaReparaciones | null = null;
  modelos: ModeloReparacion[] = [];
  cargando = false;
  error = '';
  filtro = '';

  // Plantilla
  editandoPlantilla: PlantillaReparaciones | null = null;
  errorPlantilla = '';
  guardandoPlantilla = false;

  // Modelo
  editando: ModeloReparacion | null = null;
  repuestos: { [rubroId: string]: RepuestoVinculado[] } = {};
  buscarRepuesto: { [rubroId: string]: string } = {};
  errorEdicion = '';

  // Stock (para vincular y para ver precios / stock en las tarjetas)
  stock: any[] = [];
  stockPorId: { [id: string]: any } = {};
  cargandoStock = false;
  tipoPrecio: TipoPrecioReparacion = 'minorista';      // con qué lista se prueba / se muestran precios
  guardando = false;

  // Probar
  probando = false;
  dolar = 0;

  // Web
  publico = false;
  cambiandoPublico = false;

  // Historial
  historial: CotizacionReparacionGuardada[] = [];
  mostrarHistorial = false;
  cargandoHistorial = false;

  importando = false;

  // ⚡ Carga rápida de mano de obra (varios modelos a la vez)
  cargaRapida: { rubroId: string; filtro: string; manoObra: number | null; modelos: { [id: string]: boolean } } | null = null;
  aplicandoCargaRapida = false;

  // 📥 Importar desde el Excel
  importandoExcel = false;

  /** "Probar" como lo ve el cliente en la web (sin desglose, sin stock, sin descuento) */
  comoCliente = false;

  readonly textoPesos = textoPesos;
  readonly textoReparaciones = textoReparaciones;
  readonly nombreProducto = nombreProducto;
  readonly stockRepuesto = stockRepuesto;
  readonly maxRubros = MAX_RUBROS_REPARACION;
  readonly maxRepuestos = MAX_REPUESTOS_POR_RUBRO;
  readonly recargoInicial = RECARGO_INICIAL;

  /** % de recargo del precio minorista */
  get recargo(): number {
    return recargoDe(this.plantilla);
  }

  constructor(private cotizador: CotizadorReparacionesService, private infoEmpresa: InfoEmpresaService) { }

  ngOnInit(): void {
    this.cargar();
    this.cotizador.publicoHabilitado().then(h => this.publico = h);
    this.infoEmpresa.obtenerInfoGeneral().pipe(take(1)).subscribe((info: any) => this.dolar = Number(info?.dolar) || 0);
  }

  async cargar() {
    this.cargando = true;
    this.error = '';
    try {
      const [plantilla, modelos] = await Promise.all([this.cotizador.plantilla(), this.cotizador.modelos()]);
      this.plantilla = plantilla;
      this.modelos = modelos;
      if (!this.stock.length) await this.cargarStock();
    } catch (e: any) {
      console.error('Error cargando el cotizador de reparaciones', e);
      this.error = 'No se pudo cargar el cotizador. ' + (e?.message || '');
    } finally {
      this.cargando = false;
    }
  }

  get visibles(): ModeloReparacion[] {
    const t = this.filtro.trim().toLowerCase();
    return t ? this.modelos.filter(m => m.nombre.toLowerCase().includes(t)) : this.modelos;
  }

  /** Lee todo el stock (precios y stock actualizados) */
  async cargarStock() {
    this.cargandoStock = true;
    try {
      this.stock = await this.cotizador.todosLosProductos();
      this.stockPorId = Object.fromEntries(this.stock.map(p => [p.id, p]));
    } finally {
      this.cargandoStock = false;
    }
  }

  /** Activos con al menos un repuesto vinculado */
  get activos(): ModeloReparacion[] {
    return this.modelos.filter(m => m.activo !== false && productosDelModelo(m).length > 0);
  }

  /** Resumen de la tarjeta: cuántos repuestos y cuántos con stock */
  resumen(m: ModeloReparacion): string {
    const ids = productosDelModelo(m);
    if (!ids.length) return 'Sin repuestos vinculados';
    const conStock = ids.filter(id => stockRepuesto(this.stockPorId[id]) > 0).length;
    return `${ids.length} repuesto${ids.length === 1 ? '' : 's'} · ${conStock} con stock`;
  }

  /** Rubros del modelo con sus repuestos (para la tarjeta) */
  rubrosDe(m: ModeloReparacion): { nombre: string; repuestos: { texto: string; precio: number; stock: number; existe: boolean; servicio: boolean; sinMano: boolean }[] }[] {
    return (this.plantilla?.rubros || [])
      .map(r => ({
        nombre: r.nombre,
        repuestos: repuestosDe(m, r.id).map(v => {
          const p = v.productoId ? this.stockPorId[v.productoId] : null;
          const servicio = !v.productoId;
          return {
            texto: v.etiqueta || (servicio ? 'Servicio' : nombreProducto(p)),
            precio: precioOpcion(v, p, 'minorista', this.dolar, this.recargo)?.precio || 0,
            stock: servicio ? 1 : stockRepuesto(p),
            existe: servicio || !!p,
            servicio,
            sinMano: !(Number(v.manoObra) > 0)
          };
        })
      }))
      .filter(r => r.repuestos.length > 0);
  }

  /** Opciones de un modelo con producto pero sin mano de obra cargada */
  sinManoObra(m: ModeloReparacion): number {
    return Object.values(m.repuestos || {}).reduce((a, l: any) => a + (Array.isArray(l) ? l.filter((v: any) => !(Number(v?.manoObra) > 0)).length : 0), 0);
  }

  // =====================================================
  // PLANTILLA
  // =====================================================

  abrirPlantilla() {
    if (this.editandoPlantilla) { this.editandoPlantilla = null; return; }
    this.editando = null;
    this.probando = false;
    this.editandoPlantilla = JSON.parse(JSON.stringify(this.plantilla || { rubros: [] }));
    if (this.editandoPlantilla && (this.editandoPlantilla.recargo === undefined || this.editandoPlantilla.recargo === null)) {
      this.editandoPlantilla.recargo = RECARGO_INICIAL;
    }
    this.errorPlantilla = '';
  }

  agregarRubro() {
    const p = this.editandoPlantilla;
    if (!p || p.rubros.length >= MAX_RUBROS_REPARACION) return;
    p.rubros.push({ id: idReparacion(), nombre: '' });
  }

  quitarRubro(i: number) {
    this.editandoPlantilla?.rubros.splice(i, 1);
  }

  moverRubro(i: number, d: -1 | 1) {
    const l = this.editandoPlantilla?.rubros;
    if (!l) return;
    const j = i + d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
  }

  trackId(_: number, x: { id: string }) {
    return x.id;
  }

  async guardarPlantilla() {
    if (!this.editandoPlantilla || this.guardandoPlantilla) return;
    const v = validarPlantilla(this.editandoPlantilla);
    if (!v.plantilla) { this.errorPlantilla = v.error || 'Revisá la plantilla.'; return; }
    // ¿Se borra un rubro que tiene repuestos vinculados?
    const ids = new Set(v.plantilla.rubros.map(r => r.id));
    const afectados = this.modelos.filter(m => Object.entries(m.repuestos || {}).some(([rid, l]) => !ids.has(rid) && Array.isArray(l) && l.length > 0));
    if (afectados.length) {
      const r = await Swal.fire({
        title: '¿Guardar la plantilla?',
        html: `Sacaste rubros que tienen repuestos vinculados en <strong>${afectados.length} modelo(s)</strong>. Esos repuestos dejan de ofrecerse.`,
        icon: 'warning', showCancelButton: true, confirmButtonText: 'Guardar', cancelButtonText: 'Revisar'
      });
      if (!r.isConfirmed) return;
    }
    this.guardandoPlantilla = true;
    this.errorPlantilla = '';
    try {
      this.plantilla = await this.cotizador.guardarPlantilla(this.editandoPlantilla);
      this.editandoPlantilla = null;
      Swal.fire({ title: 'Plantilla guardada', icon: 'success', timer: 1400, showConfirmButton: false });
    } catch (e: any) {
      this.errorPlantilla = e instanceof CotizadorReparacionesError ? e.message : 'No se pudo guardar. ' + (e?.message || '');
    } finally {
      this.guardandoPlantilla = false;
    }
  }

  // =====================================================
  // MODELOS
  // =====================================================

  private prepararRepuestos(m: ModeloReparacion) {
    const r: { [rubroId: string]: RepuestoVinculado[] } = {};
    for (const rubro of this.plantilla?.rubros || []) r[rubro.id] = repuestosDe(m, rubro.id).map((x, i) => ({ ...x, id: claveOpcion(x, i) }));
    this.repuestos = r;
    this.buscarRepuesto = {};
  }

  /** Productos del stock que coinciden con lo buscado en el rubro (los ya vinculados no) */
  resultadosBusqueda(rubroId: string): any[] {
    const t = normalizar(this.buscarRepuesto[rubroId] || '');
    if (t.length < 2) return [];
    const palabras = t.split(' ').filter(Boolean);
    const ya = new Set((this.repuestos[rubroId] || []).map(x => x.productoId));
    return this.stock
      .filter(p => !ya.has(p.id))
      .filter(p => {
        const texto = normalizar([p.nombre, p.descripcion, p.modelo, p.color, p.codigoBarras].filter(Boolean).join(' '));
        return palabras.every(w => texto.includes(w));
      })
      .slice(0, 12);
  }

  vincular(rubroId: string, p: any) {
    const l = this.repuestos[rubroId] || (this.repuestos[rubroId] = []);
    if (l.length >= MAX_REPUESTOS_POR_RUBRO || l.some(x => x.productoId === p.id)) return;
    l.push({ id: l.some(x => x.id === p.id) ? idReparacion('o') : p.id, productoId: p.id, etiqueta: '', manoObra: null });
    this.buscarRepuesto[rubroId] = '';
    this.errorEdicion = '';
  }

  /** Servicio sin producto del stock (ej. "Problema en placa": solo mano de obra; "Sistema": costo en USD a mano) */
  agregarServicio(rubroId: string, nombre = '') {
    const l = this.repuestos[rubroId] || (this.repuestos[rubroId] = []);
    if (l.length >= MAX_REPUESTOS_POR_RUBRO) return;
    l.push({ id: idReparacion('o'), productoId: null, etiqueta: nombre, manoObra: null, costoUsd: null });
    this.errorEdicion = '';
  }

  /** Copia una opción (ej. de "OLED con mensaje" sale "OLED sin mensaje": mismo módulo, otra mano de obra) */
  duplicarOpcion(rubroId: string, i: number) {
    const l = this.repuestos[rubroId];
    if (!l || l.length >= MAX_REPUESTOS_POR_RUBRO) return;
    const o = l[i];
    l.splice(i + 1, 0, { ...o, id: idReparacion('o'), etiqueta: (o.etiqueta ? o.etiqueta + ' ' : '') + '(copia)' });
  }

  /** Precio final minorista / mayorista de una opción mientras se edita */
  precioOpcionEdicion(v: RepuestoVinculado, tipo: TipoPrecioReparacion): number | null {
    const p = v.productoId ? this.stockPorId[v.productoId] : null;
    return precioOpcion(v, p, tipo, this.dolar, this.recargo)?.precio ?? null;
  }

  /** "repuesto $ X + mano de obra $ Y + recargo $ Z" mientras se edita */
  desgloseEdicion(v: RepuestoVinculado): string {
    const p = v.productoId ? this.stockPorId[v.productoId] : null;
    const c = precioOpcion(v, p, 'minorista', this.dolar, this.recargo);
    if (!c) return '';
    return [c.costo ? `repuesto ${textoPesos(c.costo)}` : '', c.manoObra ? `mano de obra ${textoPesos(c.manoObra)}` : '',
      c.recargo ? `recargo ${textoPesos(c.recargo)}` : ''].filter(Boolean).join(' + ');
  }

  trackOpcion(i: number, v: RepuestoVinculado) {
    return v.id || v.productoId || i;
  }

  desvincular(rubroId: string, i: number) {
    this.repuestos[rubroId]?.splice(i, 1);
  }

  moverRepuesto(rubroId: string, i: number, d: -1 | 1) {
    const l = this.repuestos[rubroId];
    if (!l) return;
    const j = i + d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
  }

  /** Precio de lista del producto en $ (para el buscador) */
  precioDe(productoId: string | null | undefined, tipo: TipoPrecioReparacion): number {
    const p = productoId ? this.stockPorId[productoId] : null;
    const base = Number(tipo === 'mayorista' ? p?.precioMayorista : p?.precioMinorista) || 0;
    if (!(base > 0)) return 0;
    return p?.moneda === 'USD' ? (this.dolar > 0 ? Math.round(base * this.dolar) : 0) : base;
  }

  nuevo() {
    this.cargarStock().catch(e => console.warn('No se pudo actualizar el stock', e));   // precios y stock de ahora
    this.probando = false;
    this.editandoPlantilla = null;
    this.editando = modeloReparacionVacio();
    this.prepararRepuestos(this.editando);
    this.errorEdicion = '';
    window.scrollTo({ top: 0 });
  }

  editar(m: ModeloReparacion) {
    this.cargarStock().catch(e => console.warn('No se pudo actualizar el stock', e));   // precios y stock de ahora
    this.probando = false;
    this.editandoPlantilla = null;
    this.editando = { ...m, repuestos: { ...(m.repuestos || {}) } };
    this.prepararRepuestos(m);
    this.errorEdicion = '';
    window.scrollTo({ top: 0 });
  }

  duplicar(m: ModeloReparacion) {
    this.editar(m);
    this.editando!.id = undefined;
    this.editando!.nombre = m.nombre + ' (copia)';
    // Las opciones copiadas son nuevas
    Object.values(this.repuestos).forEach(l => l.forEach(v => { if (!v.productoId || v.id !== v.productoId) v.id = idReparacion('o'); }));
  }

  cancelarEdicion() {
    this.editando = null;
  }

  async guardar() {
    if (!this.editando || this.guardando || !this.plantilla) return;
    const m: ModeloReparacion = { ...this.editando, repuestos: this.repuestos };
    const v = validarModeloReparacion(m, this.plantilla);
    if (!v.modelo) { this.errorEdicion = v.error || 'Revisá los datos.'; return; }
    this.guardando = true;
    this.errorEdicion = '';
    try {
      await this.cotizador.guardar(m, this.plantilla);
      this.editando = null;
      await this.cargar();
      Swal.fire({ title: 'Modelo guardado', icon: 'success', timer: 1400, showConfirmButton: false });
    } catch (e: any) {
      this.errorEdicion = e instanceof CotizadorReparacionesError ? e.message : 'No se pudo guardar. ' + (e?.message || '');
    } finally {
      this.guardando = false;
    }
  }

  async eliminar(m: ModeloReparacion) {
    const r = await Swal.fire({
      title: `¿Eliminar "${m.nombre}"?`,
      text: 'Se borra el modelo con sus repuestos vinculados (los productos del stock no se tocan). Si solo querés que no aparezca, desactivalo.',
      icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar', confirmButtonColor: '#d33'
    });
    if (!r.isConfirmed) return;
    try {
      await this.cotizador.eliminar(m);
      if (this.editando?.id === m.id) this.editando = null;
      await this.cargar();
    } catch (e: any) {
      Swal.fire('No se pudo eliminar', e?.message || '', 'error');
    }
  }

  async alternarActivo(m: ModeloReparacion) {
    if (!this.plantilla) return;
    try {
      await this.cotizador.guardar({ ...m, activo: m.activo === false }, this.plantilla);
      await this.cargar();
    } catch (e: any) {
      Swal.fire('No se pudo cambiar', e instanceof CotizadorReparacionesError ? e.message : (e?.message || ''), 'warning');
    }
  }

  async importar() {
    if (this.importando) return;
    const r = await Swal.fire({
      title: '¿Traer los modelos del tasador?',
      text: 'Se agregan los nombres que todavía no están, sin repuestos e inactivos. Después les vinculás los repuestos.',
      icon: 'question', showCancelButton: true, confirmButtonText: 'Traer', cancelButtonText: 'Cancelar'
    });
    if (!r.isConfirmed) return;
    this.importando = true;
    try {
      const n = await this.cotizador.importarDelTasador();
      await this.cargar();
      Swal.fire(n ? `Se agregaron ${n} modelo(s)` : 'No había modelos nuevos', n ? 'Quedaron inactivos: vinculales los repuestos y activalos.' : '', 'success');
    } catch (e: any) {
      Swal.fire('No se pudo importar', e?.message || '', 'error');
    } finally {
      this.importando = false;
    }
  }

  // =====================================================
  // ⚡ CARGA RÁPIDA DE MANO DE OBRA
  // =====================================================

  abrirCargaRapida() {
    if (this.cargaRapida) { this.cargaRapida = null; return; }
    this.editando = null;
    this.editandoPlantilla = null;
    this.probando = false;
    this.cargaRapida = { rubroId: this.plantilla?.rubros[0]?.id || '', filtro: '', manoObra: null, modelos: {} };
  }

  /** Opciones del rubro en el modelo que coinciden con el filtro de etiqueta (vacío = todas) */
  opcionesCargaRapida(m: ModeloReparacion): RepuestoVinculado[] {
    const c = this.cargaRapida;
    if (!c) return [];
    const t = normalizar(c.filtro || '');
    const palabras = t.split(' ').filter(Boolean);
    return repuestosDe(m, c.rubroId).filter(v => {
      if (!palabras.length) return true;
      const texto = normalizar([v.etiqueta, v.productoId ? nombreProducto(this.stockPorId[v.productoId]) : ''].filter(Boolean).join(' '));
      return palabras.every(w => texto.includes(w));
    });
  }

  /** Modelos que tienen opciones para el rubro / filtro elegidos */
  get modelosCargaRapida(): ModeloReparacion[] {
    return this.cargaRapida ? this.modelos.filter(m => this.opcionesCargaRapida(m).length > 0) : [];
  }

  tildarTodosCargaRapida(valor: boolean) {
    if (!this.cargaRapida) return;
    const mapa: { [id: string]: boolean } = {};
    if (valor) this.modelosCargaRapida.forEach(m => { if (m.id) mapa[m.id] = true; });
    this.cargaRapida.modelos = mapa;
  }

  get cantidadCargaRapida(): { modelos: number; opciones: number } {
    const lista = this.modelosCargaRapida.filter(m => m.id && this.cargaRapida?.modelos[m.id]);
    return { modelos: lista.length, opciones: lista.reduce((a, m) => a + this.opcionesCargaRapida(m).length, 0) };
  }

  manoActual(m: ModeloReparacion): string {
    const valores = [...new Set(this.opcionesCargaRapida(m).map(v => Number(v.manoObra) || 0))];
    return valores.map(v => v ? textoPesos(v) : 'sin cargar').join(' / ');
  }

  async aplicarCargaRapida() {
    const c = this.cargaRapida;
    if (!c || !this.plantilla || this.aplicandoCargaRapida) return;
    const mano = Number(c.manoObra);
    if (c.manoObra === null || (c.manoObra as any) === '' || !isFinite(mano) || mano < 0) {
      Swal.fire('Falta la mano de obra', 'Ingresá el monto en $ (sin el recargo).', 'info');
      return;
    }
    const { modelos, opciones } = this.cantidadCargaRapida;
    if (!modelos) { Swal.fire('Elegí los modelos', 'Tildá a qué modelos se les aplica.', 'info'); return; }
    const rubro = this.plantilla.rubros.find(r => r.id === c.rubroId)?.nombre || '';
    const ok = await Swal.fire({
      title: '¿Aplicar la mano de obra?',
      html: `${rubro}${c.filtro ? ` · "${this.esc(c.filtro)}"` : ''}: <strong>${textoPesos(mano)}</strong> en ${opciones} opción(es) de ${modelos} modelo(s).`,
      icon: 'question', showCancelButton: true, confirmButtonText: 'Aplicar', cancelButtonText: 'Cancelar'
    });
    if (!ok.isConfirmed) return;
    this.aplicandoCargaRapida = true;
    try {
      const cambiados = this.modelosCargaRapida.filter(m => m.id && c.modelos[m.id]).map(m => {
        const elegidas = new Set(this.opcionesCargaRapida(m));   // los mismos objetos del modelo
        const repuestos: { [rid: string]: RepuestoVinculado[] } = { ...(m.repuestos || {}) };
        repuestos[c.rubroId] = repuestosDe(m, c.rubroId).map(v => elegidas.has(v) ? { ...v, manoObra: mano } : v);
        return { ...m, repuestos };
      });
      await this.cotizador.guardarVarios(cambiados, this.plantilla,
        `Cargó mano de obra ${textoPesos(mano)} en ${rubro}${c.filtro ? ` ("${c.filtro}")` : ''} del cotizador de reparaciones`);
      this.cargaRapida = null;
      await this.cargar();
      Swal.fire({ title: 'Mano de obra cargada', icon: 'success', timer: 1400, showConfirmButton: false });
    } catch (e: any) {
      Swal.fire('No se pudo aplicar', e instanceof CotizadorReparacionesError ? e.message : (e?.message || ''), 'error');
    } finally {
      this.aplicandoCargaRapida = false;
    }
  }

  /** Terminó la importación del Excel */
  async alImportarExcel(guardado: boolean) {
    this.importandoExcel = false;
    if (guardado) await this.cargar();
  }

  abrirImportarExcel() {
    this.editando = null;
    this.editandoPlantilla = null;
    this.probando = false;
    this.cargaRapida = null;
    this.importandoExcel = !this.importandoExcel;
  }

  private esc(t: any): string {
    return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  }

  // =====================================================
  // 🌐 WEB · PROBAR · HISTORIAL
  // =====================================================

  async alternarPublico() {
    if (this.cambiandoPublico) return;
    const habilitar = !this.publico;
    if (habilitar && !this.activos.length) {
      Swal.fire('Primero cargá modelos', 'Para mostrarlo a los clientes tiene que haber al menos un modelo activo con repuestos vinculados.', 'info');
      return;
    }
    const r = await Swal.fire({
      title: habilitar ? '¿Mostrar "Cotizá tu reparación" a los clientes?' : '¿Ocultar "Cotizá tu reparación"?',
      html: habilitar
        ? `Aparece en el menú de la tienda y cualquiera puede cotizar con los <strong>${this.activos.length} modelo(s) activo(s)</strong>.<br><small>Los minoristas ven el precio final (repuesto + mano de obra + ${this.recargo}%); los mayoristas, el del repuesto. Solo lo que tiene stock.</small>`
        : 'Los clientes dejan de verlo. Vos lo podés seguir viendo como vista previa.',
      icon: 'question', showCancelButton: true, confirmButtonText: habilitar ? 'Sí, mostrar' : 'Sí, ocultar', cancelButtonText: 'Cancelar'
    });
    if (!r.isConfirmed) return;
    this.cambiandoPublico = true;
    try {
      await this.cotizador.cambiarPublico(habilitar);
      this.publico = habilitar;
    } catch (e: any) {
      Swal.fire('No se pudo cambiar', e?.message || '', 'error');
    } finally {
      this.cambiandoPublico = false;
    }
  }

  probar() {
    this.editando = null;
    this.editandoPlantilla = null;
    this.cargaRapida = null;
    this.importandoExcel = false;
    this.probando = !this.probando;
  }

  async alProbar(r: CotizacionReparacion) {
    this.probando = false;
    await this.cotizador.registrar(r, 'gestiones');
    Swal.fire({
      title: textoPesos(r.total),
      html: `${this.esc(r.modelo)} · precio ${r.tipoPrecio}<br><small>${r.items.map(i => `${this.esc(i.rubro)} (${this.esc(i.etiqueta)}): ${textoPesos(i.precio)}`).join('<br>')}` +
        (r.descuento > 0 ? `<br>Descuento: −${textoPesos(r.descuento)}` : '') + '</small><br><small class="text-muted">' +
        (r.tipoPrecio === 'minorista' ? `Incluye repuesto, mano de obra y ${r.recargoPct ?? this.recargo}% de recargo.` : 'Falta sumar la mano de obra.') + '</small>',
      icon: 'info'
    });
    if (this.mostrarHistorial) this.verHistorial(true);
  }

  async verHistorial(forzar = false) {
    if (this.mostrarHistorial && !forzar) { this.mostrarHistorial = false; return; }
    this.mostrarHistorial = true;
    this.cargandoHistorial = true;
    try {
      this.historial = await this.cotizador.ultimas(50);
    } catch (e) {
      console.error('Error leyendo cotizaciones de reparación', e);
      this.historial = [];
    } finally {
      this.cargandoHistorial = false;
    }
  }
}
