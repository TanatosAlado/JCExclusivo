import { Component, OnInit } from '@angular/core';
import Swal from 'sweetalert2';
import { AvisosStockService } from 'src/app/shared/services/avisos-stock.service';
import {
  AvisoStock, GrupoAvisos, agruparAvisos, linkWhatsapp, mostrarWhatsapp, stockParaAviso, textoAvisoDisponible
} from 'src/app/shared/utils/avisos-stock';

interface GrupoVista extends GrupoAvisos {
  stock: number;          // stock actual que ve ese tipo de cliente
  avisadosAhora: Set<string>;
}

/**
 * 🔔 Avisos de stock (permiso Pedidos).
 *  - Productos sin stock que pidieron los clientes, con cuántos interesados hay.
 *  - Cuando vuelve el stock: botón de WhatsApp por cliente (mensaje armado) y "marcar como avisado".
 */
@Component({
  selector: 'app-avisos-stock',
  templateUrl: './avisos-stock.component.html',
  styleUrls: ['./avisos-stock.component.css']
})
export class AvisosStockComponent implements OnInit {

  cargando = true;
  error: string | null = null;
  grupos: GrupoVista[] = [];
  filtro: 'todos' | 'con-stock' | 'sin-stock' = 'todos';
  readonly mostrarWhatsapp = mostrarWhatsapp;
  private cache: { filtro: string; base: GrupoVista[]; lista: GrupoVista[] } = { filtro: '', base: [], lista: [] };

  constructor(private avisos: AvisosStockService) { }

  ngOnInit(): void {
    this.cargar();
  }

  async cargar() {
    this.cargando = true;
    this.error = null;
    try {
      const pendientes = await this.avisos.listar('pendiente');
      const grupos = agruparAvisos(pendientes);
      const docs = await this.avisos.productos(grupos.flatMap(g => g.idsStock));
      this.grupos = grupos.map(g => ({
        ...g,
        stock: g.idsStock.reduce((a, id) => a + stockParaAviso(docs.get(id), g.esMayorista), 0),
        avisadosAhora: new Set<string>()
      })).sort((a, b) => (b.stock > 0 ? 1 : 0) - (a.stock > 0 ? 1 : 0) || b.avisos.length - a.avisos.length);
    } catch (e: any) {
      console.error('No se pudieron leer los avisos de stock', e);
      this.error = 'No se pudieron leer los avisos de stock. ' + (e?.message || '');
      this.grupos = [];
    } finally {
      this.cargando = false;
    }
  }

  get conStock(): number {
    return this.grupos.filter(g => g.stock > 0).length;
  }

  get totalInteresados(): number {
    return this.grupos.reduce((a, g) => a + g.avisos.length, 0);
  }

  get gruposFiltrados(): GrupoVista[] {
    if (this.cache.filtro !== this.filtro || this.cache.base !== this.grupos) {
      this.cache = {
        filtro: this.filtro,
        base: this.grupos,
        lista: this.filtro === 'con-stock' ? this.grupos.filter(g => g.stock > 0)
          : this.filtro === 'sin-stock' ? this.grupos.filter(g => g.stock <= 0) : this.grupos
      };
    }
    return this.cache.lista;
  }

  trackGrupo(_: number, g: GrupoVista) { return g.clave; }
  trackAviso(_: number, a: AvisoStock) { return a.id; }

  linkProducto(g: GrupoVista): string {
    return `${window.location.origin}/producto/${encodeURIComponent(g.varianteId || g.productoId)}`;
  }

  linkAviso(g: GrupoVista, a: AvisoStock): string {
    return linkWhatsapp(a.whatsapp, textoAvisoDisponible(a, this.linkProducto(g)));
  }

  /** Abrió el WhatsApp de ese cliente: queda marcado en pantalla para no repetir */
  abrioWhatsapp(g: GrupoVista, a: AvisoStock) {
    g.avisadosAhora.add(a.id as string);
  }

  async marcarAvisados(g: GrupoVista, soloUno: AvisoStock | null = null) {
    const lista = soloUno ? [soloUno] : g.avisos;
    const r = await Swal.fire({
      title: soloUno ? '¿Marcar como avisado?' : `¿Marcar los ${lista.length} como avisados?`,
      html: `<b>${this.esc(g.producto)}${g.variante ? ' (' + this.esc(g.variante) + ')' : ''}</b><br>
             <small>Salen de la lista de pendientes.</small>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sí, marcar',
      cancelButtonText: 'Volver'
    });
    if (!r.isConfirmed) return;
    await this.guardar(lista, 'avisado');
  }

  async descartar(g: GrupoVista, a: AvisoStock) {
    const r = await Swal.fire({
      title: '¿Descartar este pedido de aviso?',
      text: `${a.nombre} · ${mostrarWhatsapp(a.whatsapp)}`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Descartar',
      cancelButtonText: 'Volver'
    });
    if (!r.isConfirmed) return;
    await this.guardar([a], 'cancelado');
  }

  private async guardar(lista: AvisoStock[], estado: 'avisado' | 'cancelado') {
    try {
      await this.avisos.marcar(lista, estado);
      await this.cargar();
    } catch (e: any) {
      console.error(e);
      Swal.fire('Error', 'No se pudo guardar. ' + (e?.message || ''), 'error');
    }
  }

  private esc(s: any): string {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  }
}
