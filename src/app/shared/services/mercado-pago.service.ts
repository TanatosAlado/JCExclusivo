import { Injectable } from '@angular/core';
import { getApp } from 'firebase/app';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { EstadoPagoMP } from '../utils/pago-web';

export class MercadoPagoError extends Error { }

/**
 * 💳 Mercado Pago (Checkout Pro). Todo lo delicado se hace en el servidor (functions/mercadopago.js):
 *  - crearPago: arma el pago del pedido y devuelve el link de Mercado Pago (o null si ya está pagado).
 *  - sincronizar: al volver de Mercado Pago, consulta el pago y lo guarda en el pedido.
 */
@Injectable({ providedIn: 'root' })
export class MercadoPagoService {

  // Se arman al usarlas (cuando Firebase ya está inicializado)
  private get fnCrear() {
    return httpsCallable<{ pedidoId: string }, { estado: EstadoPagoMP | null; link: string | null }>(
      getFunctions(getApp(), 'us-central1'), 'mpCrearPago', { timeout: 60000 });
  }
  private get fnSincronizar() {
    return httpsCallable<{ pedidoId: string }, { estado: EstadoPagoMP | null }>(
      getFunctions(getApp(), 'us-central1'), 'mpSincronizarPago', { timeout: 30000 });
  }

  async crearPago(pedidoId: string): Promise<{ estado: EstadoPagoMP | null; link: string | null }> {
    try {
      return (await this.fnCrear({ pedidoId })).data;
    } catch (e: any) {
      throw new MercadoPagoError(this.mensaje(e, 'No pudimos abrir Mercado Pago. Probá de nuevo en unos minutos.'));
    }
  }

  async sincronizar(pedidoId: string): Promise<EstadoPagoMP | null> {
    try {
      return (await this.fnSincronizar({ pedidoId })).data?.estado ?? null;
    } catch (e: any) {
      throw new MercadoPagoError(this.mensaje(e, 'No pudimos consultar el pago. Probá de nuevo en un rato.'));
    }
  }

  /** Lleva al cliente a pagar */
  irAPagar(link: string): void {
    window.location.href = link;
  }

  private mensaje(e: any, porDefecto: string): string {
    const codigo = String(e?.code || '');
    // Mensajes pensados para el cliente (los arma la función)
    if (/failed-precondition|not-found|invalid-argument|unavailable/.test(codigo) && e?.message) return e.message;
    return porDefecto;
  }
}
