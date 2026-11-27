import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { take } from 'rxjs/operators';
import { InfoEmpresaService } from '../../services/info-empresa.service';
import { PagoPedidoError, PagoPedidosService } from '../../services/pago-pedidos.service';
import { InfoEmpresa } from '../../models/infoEmpresa.model';
import {
  DatosTransferencia, PagoMercadoPago, PagoTransferencia, TEXTO_ESTADO_MP, TEXTO_ESTADO_PAGO, datosTransferencia, errorComprobante,
  puedePagarMP, puedeSubirComprobante, textoMedioMP, textoTamano, vencimientoPagoMP
} from '../../utils/pago-web';
import { MercadoPagoError, MercadoPagoService } from '../../services/mercado-pago.service';

/**
 * 🔗 Link del pedido web (/pedido/:id): el cliente o el invitado ve su pedido, el estado del pago
 * y puede subir el comprobante de la transferencia.
 */
@Component({
  selector: 'app-pedido-pago',
  templateUrl: './pedido-pago.component.html',
  styleUrls: ['./pedido-pago.component.css']
})
export class PedidoPagoComponent implements OnInit, OnDestroy {

  cargando = true;
  error: string | null = null;
  pedido: any = null;
  coleccion = '';
  infoEmpresa: InfoEmpresa | null = null;
  archivo: File | null = null;
  errorArchivo: string | null = null;
  subiendo = false;
  subidoRecien = false;
  readonly textoEstado = TEXTO_ESTADO_PAGO;
  readonly textoTamano = textoTamano;

  // 💳 Mercado Pago
  readonly textoEstadoMP = TEXTO_ESTADO_MP;
  readonly textoMedioMP = textoMedioMP;
  abriendoMP = false;
  errorMP: string | null = null;
  /** Volvió de Mercado Pago y el pago todavía no se confirmó: se consulta unas veces */
  confirmandoMP = false;
  private intentosMP = 0;
  private timerMP: any = null;

  constructor(private route: ActivatedRoute, private pagos: PagoPedidosService, private infoEmpresaService: InfoEmpresaService,
    private mercadoPago: MercadoPagoService) { }

  async ngOnInit() {
    this.infoEmpresaService.obtenerInfoGeneral().pipe(take(1)).subscribe(i => this.infoEmpresa = i);
    await this.cargar();
    // Vuelve de Mercado Pago (?mp=1): se consulta el pago sin esperar el aviso
    if (this.route.snapshot.queryParamMap?.get('mp') && this.pagoMP && this.pagoMP.estado !== 'aprobado') {
      this.confirmandoMP = true;
      this.consultarMP();
    }
  }

  ngOnDestroy() {
    clearTimeout(this.timerMP);
  }

  private async consultarMP() {
    const id = this.pedido?.id;
    if (!id) { this.confirmandoMP = false; return; }
    try {
      await this.mercadoPago.sincronizar(id);
    } catch (e) {
      console.warn('No se pudo consultar el pago de Mercado Pago', e);
    }
    await this.cargar(false);
    this.intentosMP++;
    const estado = this.pagoMP?.estado;
    if (estado === 'aprobado' || estado === 'rechazado' || estado === 'pendiente' || this.intentosMP >= 6) {
      this.confirmandoMP = false;
      return;
    }
    this.timerMP = setTimeout(() => this.consultarMP(), 4000);
  }

  get pagoMP(): PagoMercadoPago | null {
    return this.pedido?.pagoMercadoPago || null;
  }

  get puedePagarMP(): boolean {
    return puedePagarMP(this.pagoMP, this.coleccion);
  }

  get venceMP(): Date | null {
    return vencimientoPagoMP(this.pagoMP);
  }

  get cancelado(): boolean {
    return this.coleccion === 'Pedidos Eliminados';
  }

  async pagarMP() {
    if (!this.pedido || this.abriendoMP) return;
    this.abriendoMP = true;
    this.errorMP = null;
    try {
      const r = await this.mercadoPago.crearPago(this.pedido.id);
      if (r.link) { this.mercadoPago.irAPagar(r.link); return; }
      await this.cargar(false);
    } catch (e: any) {
      // MercadoPagoService ya devuelve mensajes pensados para el cliente
      this.errorMP = (e instanceof MercadoPagoError || e?.message) ? e.message : 'No pudimos abrir Mercado Pago. Probá de nuevo.';
    }
    this.abriendoMP = false;
  }

  async cargar(mostrarCargando = true) {
    const id = this.route.snapshot.paramMap.get('id') || '';
    if (mostrarCargando) this.cargando = true;
    this.error = null;
    try {
      const r = id ? await this.pagos.pedido(id) : null;
      if (!r) { this.error = 'No encontramos ese pedido. Revisá el link.'; return; }
      this.pedido = r.pedido;
      this.coleccion = r.coleccion;
    } catch (e) {
      console.error('Error leyendo el pedido', e);
      this.error = 'No pudimos cargar el pedido. Probá de nuevo en un rato.';
    } finally {
      this.cargando = false;
    }
  }

  get pago(): PagoTransferencia | null {
    return this.pedido?.pagoTransferencia || null;
  }

  /** A dónde transferir: lo que quedó guardado en el pedido (si no, el alias minorista de hoy) */
  get destino(): DatosTransferencia {
    const p = this.pago;
    if (p?.alias || p?.cvu) return { alias: p.alias || null, cvu: p.cvu || null, titular: p.titular || null, dni: p.dni || null };
    return datosTransferencia(this.infoEmpresa, false);
  }

  get puedeSubir(): boolean {
    return puedeSubirComprobante(this.pago, this.coleccion);
  }

  get entregado(): boolean {
    return this.coleccion === 'Pedidos Finalizados';
  }

  elegir(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const a = input.files?.[0] || null;
    this.errorArchivo = a ? errorComprobante(a) : null;
    this.archivo = a && !this.errorArchivo ? a : null;
    if (this.errorArchivo) input.value = '';
  }

  async subir(input?: HTMLInputElement) {
    if (!this.archivo || this.subiendo || !this.pedido) return;
    this.subiendo = true;
    this.errorArchivo = null;
    try {
      await this.pagos.subirComprobante(this.pedido.id, this.archivo, this.pago);
      this.archivo = null;
      if (input) input.value = '';
      this.subidoRecien = true;
      await this.cargar();
    } catch (e: any) {
      console.error('No se pudo subir el comprobante', e);
      this.errorArchivo = e instanceof PagoPedidoError ? e.message : 'No pudimos subir el comprobante. Probá de nuevo.';
    } finally {
      this.subiendo = false;
    }
  }

  generarQR(aliasOCvu: string): string {
    return `https://api.qrserver.com/v1/create-qr-code/?data=${encodeURIComponent(aliasOCvu)}&size=180x180`;
  }

  copiar(texto: string | undefined) {
    if (texto) navigator.clipboard?.writeText(texto).catch(() => { });
  }
}
