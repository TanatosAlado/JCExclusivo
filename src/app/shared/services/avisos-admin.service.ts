import { Injectable, NgZone } from '@angular/core';
import { Firestore, collection, doc, onSnapshot, query, where } from '@angular/fire/firestore';
import { BehaviorSubject, Subject } from 'rxjs';
import { AvisoAdmin, TipoAvisoAdmin, avisoDeMayorista, avisoDePedido, avisoDePedidoStock, avisoStockVolvio, avisosNuevos, ordenarAvisos } from '../utils/avisos-admin';
import { AvisoStock, agruparAvisos, stockParaAviso } from '../utils/avisos-stock';

/**
 * 🔔 Escucha en vivo (con la página abierta) lo que necesita atención de un administrador:
 *  pedidos web pendientes, solicitudes mayoristas pendientes y avisos de stock
 *  (pedido de aviso: solo flotante; volvió el stock: queda pendiente hasta que se avisa).
 *  - avisos$: lo pendiente ahora (baja solo cuando se procesa).
 *  - nuevo$: cada cosa que entra mientras la página está abierta (para el aviso flotante).
 */
@Injectable({ providedIn: 'root' })
export class AvisosAdminService {

  readonly avisos$ = new BehaviorSubject<AvisoAdmin[]>([]);
  readonly nuevo$ = new Subject<AvisoAdmin>();

  private porTipo: { [t in TipoAvisoAdmin]?: AvisoAdmin[] } = {};
  private conocidos: { [t in TipoAvisoAdmin]?: Set<string> } = {};
  private cancelar: (() => void)[] = [];
  private clave = '';

  constructor(private firestore: Firestore, private zone: NgZone) { }

  /** Empieza a escuchar según los permisos (si ya escuchaba lo mismo, no hace nada) */
  iniciar(permisos: { pedidos: boolean; mayoristas: boolean }) {
    const clave = `${permisos.pedidos}|${permisos.mayoristas}`;
    if (clave === this.clave) return;
    this.detener();
    this.clave = clave;
    if (permisos.pedidos) {
      this.escuchar('pedido', collection(this.firestore, 'Pedidos Pendientes'), (id, d) => avisoDePedido(id, d));
      this.escucharAvisosStock();
    }
    if (permisos.mayoristas) {
      this.escuchar('mayorista', query(collection(this.firestore, 'Clientes'), where('solicitudMayorista.estado', '==', 'pendiente')),
        (id, d) => avisoDeMayorista(id, d));
    }
  }

  detener() {
    this.cancelar.forEach(c => { try { c(); } catch { } });
    this.cancelar = [];
    this.stockSubs.forEach(c => { try { c(); } catch { } });
    this.stockSubs.clear();
    this.stockDocs.clear();
    this.avisosStock = [];
    this.porTipo = {};
    this.conocidos = {};
    this.clave = '';
    this.avisos$.next([]);
  }

  private escuchar(tipo: TipoAvisoAdmin, ref: any, armar: (id: string, d: any) => AvisoAdmin) {
    const cancelar = onSnapshot(ref, (snap: any) => {
      this.zone.run(() => {
        const lista: AvisoAdmin[] = snap.docs.map((d: any) => armar(d.id, d.data()));
        for (const a of ordenarAvisos(avisosNuevos(this.conocidos[tipo] || null, lista)).reverse()) this.nuevo$.next(a);
        this.conocidos[tipo] = new Set(lista.map(a => a.id));
        this.porTipo[tipo] = lista;
        this.publicar();
      });
    }, (err: any) => console.warn('No se pudieron escuchar los avisos de ' + tipo, err));
    this.cancelar.push(cancelar);
  }

  /** Lo que queda en la campanita (los pedidos de aviso de stock solo salen como flotante) */
  private publicar() {
    this.avisos$.next(ordenarAvisos([...(this.porTipo.pedido || []), ...(this.porTipo.mayorista || []), ...(this.porTipo.stockok || [])]));
  }

  // =====================================================
  // 🔔 AVISOS DE STOCK
  // =====================================================

  private avisosStock: AvisoStock[] = [];
  private stockSubs = new Map<string, () => void>();
  private stockDocs = new Map<string, any>();
  private static readonly MAX_PRODUCTOS_ESCUCHADOS = 60;

  private escucharAvisosStock() {
    const ref = query(collection(this.firestore, 'AvisosStock'), where('estado', '==', 'pendiente'));
    const cancelar = onSnapshot(ref, (snap: any) => {
      this.zone.run(() => {
        this.avisosStock = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }) as AvisoStock);
        // Flotante por cada pedido de aviso nuevo (no queda en la lista)
        const lista = this.avisosStock.map(a => avisoDePedidoStock(a.id as string, a));
        for (const a of ordenarAvisos(avisosNuevos(this.conocidos.stock || null, lista)).reverse()) this.nuevo$.next(a);
        this.conocidos.stock = new Set(lista.map(a => a.id));
        this.sincronizarProductos();
      });
    }, (err: any) => console.warn('No se pudieron escuchar los avisos de stock', err));
    this.cancelar.push(cancelar);
  }

  /** Escucha el stock de los productos que tienen interesados (para avisar cuando vuelve) */
  private sincronizarProductos() {
    const ids = new Set<string>();
    for (const g of agruparAvisos(this.avisosStock)) {
      for (const id of g.idsStock) {
        if (ids.size >= AvisosAdminService.MAX_PRODUCTOS_ESCUCHADOS) break;
        ids.add(id);
      }
    }
    for (const id of ids) {
      if (this.stockSubs.has(id)) continue;
      const c = onSnapshot(doc(this.firestore, 'productos', id), (s: any) => {
        this.zone.run(() => {
          this.stockDocs.set(id, s.exists() ? s.data() : null);
          this.recalcularStockOk();
        });
      }, () => { /* sin permiso o borrado: se ignora */ });
      this.stockSubs.set(id, c);
    }
    for (const [id, c] of [...this.stockSubs]) {
      if (ids.has(id)) continue;
      try { c(); } catch { }
      this.stockSubs.delete(id);
      this.stockDocs.delete(id);
    }
    this.recalcularStockOk();
  }

  private recalcularStockOk() {
    const lista = agruparAvisos(this.avisosStock)
      .filter(g => g.idsStock.some(id => stockParaAviso(this.stockDocs.get(id), g.esMayorista) > 0))
      .map(g => avisoStockVolvio(g));
    // Hasta que no se leyó el stock de todos, no se avisa nada flotante (al abrir la página no salta todo junto)
    const todosLeidos = [...this.stockSubs.keys()].every(id => this.stockDocs.has(id));
    if (!todosLeidos) {
      this.porTipo.stockok = lista;
      this.publicar();
      return;
    }
    for (const a of ordenarAvisos(avisosNuevos(this.conocidos.stockok || null, lista)).reverse()) this.nuevo$.next(a);
    this.conocidos.stockok = new Set(lista.map(a => a.id));
    this.porTipo.stockok = lista;
    this.publicar();
  }
}
