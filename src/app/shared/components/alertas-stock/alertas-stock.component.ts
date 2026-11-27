import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { AlertaStockService, AlertaStockVisible } from '../../services/alerta-stock.service';
import { NOMBRE_CANAL } from '../../utils/stock-bajo';

/**
 * 🔔 Avisos de stock bajo, abajo a la derecha (solo en Gestiones / Despacho, para quien maneja Productos).
 * No usa los toasts ni los SweetAlert de siempre: así no tapa ni cierra lo que se está haciendo en la caja.
 */
@Component({
  selector: 'app-alertas-stock',
  templateUrl: './alertas-stock.component.html',
  styleUrls: ['./alertas-stock.component.css']
})
export class AlertasStockComponent {
  readonly nombreCanal = NOMBRE_CANAL;

  constructor(public alertas: AlertaStockService, private router: Router) { }

  porClave(_: number, a: AlertaStockVisible) { return a.clave; }

  /** Gestiones → Productos con el filtro "Stock bajo" puesto */
  verStockBajo(): void {
    this.alertas.cerrarTodas();
    this.router.navigate(['/gestiones/productos'], { queryParams: { stockBajo: 1 } });
  }
}
