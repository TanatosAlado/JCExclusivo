import { Component, EventEmitter, Input, Output } from '@angular/core';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import { CotizadorReparacionesService, CotizadorReparacionesError } from '../../services/cotizador-reparaciones.service';
import { ModeloReparacion, PlantillaReparaciones, nombreProducto, precioOpcion, recargoDe, textoPesos } from 'src/app/shared/utils/cotizador-reparaciones';
import {
  AvisoImportacion, CeldaExcel, ModeloImportado, OpcionImportada, PlanImportacion, armarPlanImportacion, modelosParaGuardar
} from 'src/app/shared/utils/importar-reparaciones';

/**
 * 📥 Importar el Excel de precios de reparación al cotizador.
 * Lee el archivo en el navegador, arma lo que se va a cargar y lo muestra para revisar. Recién al confirmar guarda.
 */
@Component({
  selector: 'app-importar-reparaciones',
  templateUrl: './importar-reparaciones.component.html',
  styleUrls: ['./importar-reparaciones.component.css']
})
export class ImportarReparacionesComponent {
  @Input() plantilla: PlantillaReparaciones | null = null;
  @Input() modelos: ModeloReparacion[] = [];
  @Input() stock: any[] = [];
  @Input() dolar = 0;
  /** true = se guardó algo (hay que recargar) */
  @Output() terminar = new EventEmitter<boolean>();

  archivo = '';
  hoja: CeldaExcel[][] | null = null;
  plan: PlanImportacion | null = null;
  conCostoSinProducto = false;
  leyendo = false;
  guardando = false;
  error = '';
  abierto: { [clave: string]: boolean } = {};
  verFaltantes = false;
  verAvisos = true;

  readonly textoPesos = textoPesos;
  readonly nombreProducto = nombreProducto;

  private stockPorId: { [id: string]: any } = {};

  get recargo(): number {
    return recargoDe(this.plantilla);
  }

  async elegirArchivo(evento: Event) {
    const input = evento.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    this.error = '';
    this.plan = null;
    this.hoja = null;
    this.archivo = f.name;
    if (!/\.xlsx?$/i.test(f.name)) { this.error = 'Elegí un archivo de Excel (.xlsx).'; return; }
    this.leyendo = true;
    try {
      const datos = await f.arrayBuffer();
      const libro = XLSX.read(datos, { type: 'array', cellFormula: true });
      const ws = libro.Sheets[libro.SheetNames[0]];
      if (!ws || !ws['!ref']) throw new Error('La primera hoja está vacía.');
      const rango = XLSX.utils.decode_range(ws['!ref']);
      const hoja: CeldaExcel[][] = [];
      for (let r = 0; r <= rango.e.r; r++) {
        const fila: CeldaExcel[] = [];
        for (let c = 0; c <= rango.e.c; c++) {
          const celda: any = ws[XLSX.utils.encode_cell({ r, c })];
          fila.push(celda ? { v: celda.v, f: celda.f || null } : {});
        }
        hoja.push(fila);
      }
      this.hoja = hoja;
      this.armar();
    } catch (e: any) {
      console.error('No se pudo leer el Excel', e);
      this.error = 'No se pudo leer el archivo. ' + (e?.message || '');
    } finally {
      this.leyendo = false;
    }
  }

  /** Vuelve a armar el plan (ej. al cambiar "cargar los que no están en el stock") */
  armar() {
    if (!this.hoja || !this.plantilla) return;
    this.stockPorId = Object.fromEntries((this.stock || []).map(p => [p.id, p]));
    this.plan = armarPlanImportacion(this.hoja, this.plantilla, this.modelos, this.stock, this.recargo, this.conCostoSinProducto);
    if (this.plan.error) this.error = this.plan.error;
    this.abierto = {};
  }

  get nuevos(): number { return this.plan?.modelos.filter(m => !m.existente).length || 0; }
  get existentes(): number { return this.plan?.modelos.filter(m => !!m.existente).length || 0; }
  get totalOpciones(): number { return this.plan?.modelos.reduce((a, m) => a + m.opciones.length, 0) || 0; }

  get rubrosNuevosTexto(): string {
    return (this.plan?.rubrosNuevos || []).map(r => r.nombre).join(' · ');
  }

  avisosDe(tipo: AvisoImportacion['tipo']): AvisoImportacion[] {
    return this.plan?.avisos.filter(a => a.tipo === tipo) || [];
  }

  nombreRubro(id: string): string {
    return this.plan?.plantilla.rubros.find(r => r.id === id)?.nombre || id;
  }

  /** Precio final minorista de una opción, con el stock y el dólar de hoy */
  precio(o: OpcionImportada): number | null {
    const p = o.opcion.productoId ? this.stockPorId[o.opcion.productoId] : null;
    return precioOpcion(o.opcion, p, 'minorista', this.dolar, this.recargo)?.precio ?? null;
  }

  stockDe(o: OpcionImportada): number | null {
    const p = o.opcion.productoId ? this.stockPorId[o.opcion.productoId] : null;
    return p ? Math.max(0, Math.floor(Number(p.stockMayorista) || 0)) : null;
  }

  trackModelo(_: number, m: ModeloImportado) { return m.clave; }

  async importar() {
    const plan = this.plan;
    if (!plan || plan.error || !plan.modelos.length || this.guardando) return;
    const ok = await Swal.fire({
      title: '¿Importar al cotizador?',
      html: `Se cargan <strong>${this.totalOpciones} opción(es)</strong> en <strong>${plan.modelos.length} modelo(s)</strong>` +
        ` (${this.nuevos} nuevo(s), ${this.existentes} que ya estaban).` +
        (plan.rubrosNuevos.length ? `<br>Se agregan a la plantilla: ${plan.rubrosNuevos.map(r => r.nombre).join(', ')}.` : '') +
        (this.existentes ? '<br><small>En los modelos que ya estaban se reemplazan los rubros que trae el Excel; los demás quedan como estaban.</small>' : '') +
        '<br><small>"Cotizá tu reparación" en la web sigue como está (oculto).</small>',
      icon: 'question', showCancelButton: true, confirmButtonText: 'Importar', cancelButtonText: 'Cancelar'
    });
    if (!ok.isConfirmed) return;
    this.guardando = true;
    try {
      let plantilla = plan.plantilla;
      if (plan.rubrosNuevos.length || !this.plantilla) {
        plantilla = await this.cotizador.guardarPlantilla({ ...plan.plantilla, recargo: this.recargo });
      }
      await this.cotizador.guardarVarios(modelosParaGuardar(plan), plantilla,
        `Importó el Excel "${this.archivo}" al cotizador de reparaciones: ${this.totalOpciones} opción(es)`);
      Swal.fire({ title: 'Importado', text: `${plan.modelos.length} modelo(s) cargados.`, icon: 'success', timer: 1800, showConfirmButton: false });
      this.terminar.emit(true);
    } catch (e: any) {
      Swal.fire('No se pudo importar', e instanceof CotizadorReparacionesError ? e.message : (e?.message || ''), 'error');
    } finally {
      this.guardando = false;
    }
  }

  constructor(private cotizador: CotizadorReparacionesService) { }
}
