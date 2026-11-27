import { Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { LoginComponent } from 'src/app/modules/auth/views/login/login.component';
import { Cliente } from 'src/app/modules/auth/models/cliente.model';
import { GeneralService } from 'src/app/shared/services/general.service';
import { ToastService } from 'src/app/shared/services/toast.service';
import { AnalyticsService } from 'src/app/shared/services/analytics.service';
import { itemAnalytics } from 'src/app/shared/utils/analytics-tienda';
import { PREFIJO_UID_EQUIPO } from 'src/app/shared/utils/equipos-tienda';

/**
 * 🛒 Agregar un EQUIPO al carrito (lo usan la tarjeta y el detalle del equipo: la misma lógica en los dos).
 *  - Sin sesión: pide iniciar sesión o seguir como invitado, y después lo agrega.
 *  - Un equipo es una unidad única: si ya está en el carrito no se agrega otra vez.
 */
@Injectable({ providedIn: 'root' })
export class CarritoEquipoService {

  constructor(
    private generalService: GeneralService,
    private toastService: ToastService,
    private analytics: AnalyticsService,
    private dialog: MatDialog
  ) { }

  enCarrito(equipo: any): boolean {
    if (!equipo?.id) return false;
    const cliente = this.generalService.getClienteActual();
    const uid = PREFIJO_UID_EQUIPO + equipo.id;
    const carrito = cliente?.id === 'invitado'
      ? (() => { try { return JSON.parse(localStorage.getItem('carritoInvitado') || '[]'); } catch { return []; } })()
      : (cliente?.carrito || []);
    return carrito.some((i: any) => i.uidCarrito === uid);
  }

  /** Devuelve true si quedó en el carrito */
  async agregar(equipo: any, precioPesos: number): Promise<boolean> {
    if (!equipo || this.enCarrito(equipo)) return false;
    const cliente = this.generalService.getClienteActual();

    if (!cliente) {
      const ref = this.dialog.open(LoginComponent, {
        width: '400px',
        disableClose: true,
        backdropClass: 'custom-backdrop',
        panelClass: 'custom-dialog'
      });
      const logueado: Cliente | undefined = await firstValueFrom(ref.afterClosed());
      if (!logueado) {
        this.toastService.toastMessage('Debes iniciar sesión o continuar como invitado para agregar productos al carrito.', 'orange', 3000);
        return false;
      }
      this.generalService.setCliente(logueado);
      try { localStorage.setItem('cliente', JSON.stringify(logueado)); } catch { }
    }

    try {
      await this.generalService.cargarEquipoCarrito(equipo);
      this.toastService.toastMessage('Equipo agregado al carrito', 'green', 2000);
      this.analytics.agregarAlCarrito(itemAnalytics(equipo, precioPesos, 1));
      return true;
    } catch (err: any) {
      if (err?.tipo === 'YA_EN_CARRITO') {
        this.toastService.toastMessage('Este equipo ya está en tu carrito.', 'orange', 2500);
        return true;
      }
      console.error('Error al agregar equipo:', err);
      this.toastService.toastMessage('No se pudo agregar el equipo al carrito. Intentá nuevamente.', 'red', 3000);
      return false;
    }
  }
}
