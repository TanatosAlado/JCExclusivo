import { Injectable } from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ComponentType } from '@angular/cdk/portal';
import { DetalleProductoComponent } from '../views/detalle-producto/detalle-producto.component';
import { DetalleEquipoComponent } from '../views/detalle-equipo/detalle-equipo.component';

/**
 * 🪟 Detalle de producto en un modal (desde la tienda).
 *  - La lista queda abajo tal cual (filtros, página y scroll): al cerrar seguís donde estabas.
 *  - "Atrás" (celular o navegador) cierra el modal en vez de irse de la página:
 *    al abrir se agrega una entrada al historial con la MISMA URL; al tocar atrás se saca esa entrada
 *    y MatDialog cierra solo (closeOnNavigation). Si se cierra con la ✕, Esc o tocando afuera,
 *    se saca a mano esa entrada para que el historial quede como estaba.
 *  - La página /producto/:id sigue existiendo para los links compartidos.
 *  - Los equipos usan el mismo modal (DetalleEquipoComponent); su link compartido es /productos?equipo=<id>.
 */
@Injectable({ providedIn: 'root' })
export class DetalleModalService {

  private abierto: MatDialogRef<any> | null = null;

  constructor(private dialog: MatDialog) { }

  abrir(idProducto: string) {
    if (!idProducto) return;
    this.abrirModal(DetalleProductoComponent, { id: idProducto }, 'detalle-producto-dialog');
  }

  /** 📱 Detalle de un equipo (fotos, datos, carrito y compartir) */
  abrirEquipo(equipo: any, esMayorista = false) {
    if (!equipo?.id) return;
    this.abrirModal(DetalleEquipoComponent, { equipo, esMayorista }, 'detalle-producto-dialog');
  }

  private abrirModal<T>(componente: ComponentType<T>, data: any, panelClass: string) {
    if (this.abierto) this.abierto.close();

    const marca = 'detalle-' + Date.now();
    try {
      history.pushState({ ...(history.state || {}), modalProducto: marca }, '');
    } catch { /* sin historial: igual se abre */ }

    const ref = this.dialog.open(componente, {
      data,
      width: '980px',
      maxWidth: '96vw',
      maxHeight: '94vh',
      panelClass,
      autoFocus: false,
      restoreFocus: false,
      closeOnNavigation: true
    });
    this.abierto = ref;

    ref.afterClosed().subscribe(() => {
      if (this.abierto === ref) this.abierto = null;
      // Si se cerró sin "atrás", la entrada que agregamos sigue arriba: la sacamos
      if (history.state?.modalProducto === marca) {
        history.back();
      }
    });
  }
}
