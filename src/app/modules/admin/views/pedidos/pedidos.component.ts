import { ChangeDetectorRef, Component, ViewChild } from '@angular/core';
import { doc, Firestore, updateDoc } from '@angular/fire/firestore';
import { MatDialog } from '@angular/material/dialog';
import { MatPaginator } from '@angular/material/paginator';
import { MatTableDataSource } from '@angular/material/table';
import { Pedido } from 'src/app/modules/shop/models/pedido.model';
import { ConfirmDialogComponent } from 'src/app/shared/components/confirm-dialog/confirm-dialog.component';
import { PedidosService } from 'src/app/shared/services/pedidos.service';
import { ToastService } from 'src/app/shared/services/toast.service';
import { MatTabChangeEvent } from '@angular/material/tabs';
import { InfoEmpresaService } from 'src/app/shared/services/info-empresa.service';
import { AuditoriaService } from 'src/app/shared/services/auditoria.service';
import { Cotizacion, precioItemEnPesos, totalConCarrito, totalPedidoEnPesos, totalQuedoEnDolares } from 'src/app/shared/utils/total-pedido';
import { PagoPedidoError, PagoPedidosService } from 'src/app/shared/services/pago-pedidos.service';
import { ComprobantePago, TEXTO_ESTADO_MP, TEXTO_ESTADO_PAGO, textoMedioMP, textoTamano, vencimientoPagoMP } from 'src/app/shared/utils/pago-web';
import Swal from 'sweetalert2';
import { imprimirEnPagina } from 'src/app/shared/utils/imprimir';
import { htmlImpresionPedido } from 'src/app/shared/utils/impresion-pedido';
import {
  ESTADOS_PREPARACION, EstadoPreparacion, alternarRenglon, avisoNoListo, cambiarEstadoPreparacion, claveRenglon,
  preparacionDe, progresoPreparacion, textoPreparacion
} from 'src/app/shared/utils/preparacion-pedido';

@Component({
  selector: 'app-pedidos',
  templateUrl: './pedidos.component.html',
  styleUrls: ['./pedidos.component.css']
})
export class PedidosComponent {
showTablaPedido: boolean = true;
  activeTab: number = 1;
  datasourcePedidosPendientes: MatTableDataSource<Pedido>
  datasourcePedidosFinalizados: MatTableDataSource<Pedido>
  datasourcePedidosEliminados: MatTableDataSource<Pedido>
  pedidoEncontrado: any = null;
  pedidosPendientes: Pedido[] = []
  pedidosFinalizados: Pedido[] = []
  pedidosEliminados: Pedido[] = []
  showCarroPedido: boolean = false
  showFormPedido: Boolean = false
  showDeleteCarro: boolean = true
  columnsProductos: string[] = ['imagen', 'marca', 'nombre', 'rubro', 'subRubro', 'precio', 'acciones']
  columnsClientes: string[] = ['apellido', 'dni', 'mail', 'celular', 'direccion', 'acciones']
  columnsPedidosPendietes: string[] = ['numero', 'hora', 'usuario', 'celular', 'direccion', 'entrega', 'pago', 'total', 'acciones']
  columnsPedidosFinalizados: string[] = ['numero', 'hora', 'usuario', 'celular', 'direccion', 'entrega', 'pago', 'total', 'acciones']
  columnsPedidosEliminados: string[] = ['numero', 'hora', 'usuario', 'celular', 'direccion', 'entrega', 'pago', 'total', 'acciones']
  mostrarModalImpresion: boolean = false;
  paginator!: MatPaginator;
  showFormAgregarProducto: boolean = false
  showTablaVerProducto: boolean = false
  showFormAgregarCliente: boolean = false
  showTablaVerCliente: boolean = false
  dolar: number = 0;           // 0 hasta que carga la cotización (antes 1: pasaba los USD "a pesos" sin convertir)
  // 💳 Pagos por transferencia
  soloPorVerificar = false;
  resolviendoPago = false;
  readonly textoEstadoPago = TEXTO_ESTADO_PAGO;
  readonly textoEstadoMP = TEXTO_ESTADO_MP;
  readonly textoMedioMP = textoMedioMP;
  readonly vencimientoMP = vencimientoPagoMP;
  readonly textoTamano = textoTamano;
  corrigiendo = false;

  @ViewChild('paginatorPendientes') paginatorPendientes!: MatPaginator;
  @ViewChild('paginatorFinalizados') paginatorFinalizados!: MatPaginator;
  @ViewChild('paginatorEliminados') paginatorEliminados!: MatPaginator;



  constructor(private pedidosService: PedidosService, private toastService: ToastService, private cdRef: ChangeDetectorRef, private dialog: MatDialog, private firestore: Firestore, private infoEmpresaService: InfoEmpresaService, private auditoria: AuditoriaService, private pagoPedidos: PagoPedidosService) {

    this.datasourcePedidosPendientes = new MatTableDataSource(this.pedidosPendientes);
    this.datasourcePedidosFinalizados = new MatTableDataSource(this.pedidosFinalizados);
    this.datasourcePedidosEliminados = new MatTableDataSource(this.pedidosEliminados);
    }


  
  ngOnInit() {
    this.getPedidos()
    this.infoEmpresaService.obtenerInfoGeneral().subscribe(info => {
      if (info?.dolar) {
        this.dolar = info.dolar;
      }
      const jc = Number((info as any)?.dolarJC);
      this.dolarJC = jc > 0 ? jc : (Number(info?.dolar) || 0);
    });
  }

  /** Dólar JC (equipos) */
  dolarJC = 0;


  @ViewChild(MatPaginator) set matPaginator(mp: MatPaginator) {
    if (mp) {
      this.paginator = mp;
      this.paginator._intl.itemsPerPageLabel = 'Pedidos por Página';
      this.paginator._intl.firstPageLabel = 'Primera Página';
      this.paginator._intl.previousPageLabel = 'Página Anterior';
      this.paginator._intl.nextPageLabel = 'Siguiente Página';
      this.paginator._intl.lastPageLabel = 'Última Página';
    }
    this.setDataSourceAttributes();
  }

  ngAfterViewInit() {
    this.setDataSourceAttributes()
  }


  setDataSourceAttributes() {
    if (this.datasourcePedidosPendientes && this.activeTab===1) {
      this.datasourcePedidosPendientes.paginator = this.paginator;
    }

    if (this.datasourcePedidosFinalizados&& this.activeTab===2) {
      this.datasourcePedidosFinalizados.paginator = this.paginator;
    }
     if (this.datasourcePedidosEliminados&& this.activeTab===3) {
      this.datasourcePedidosEliminados.paginator = this.paginator;
    }
  }



  applyFilter(event: Event, datasource: MatTableDataSource<any>) {
    const filterValue = (event.target as HTMLInputElement).value;
    datasource.filter = filterValue.trim().toLowerCase();
  }

  //FUNCION PARA MOSTRAR LA TABLA CON EL PEDIDO DEL CLIENTE
  showCarritoPedidoPendiente(id: any) {
    this.pedidoEncontrado = this.pedidosPendientes.find(p => p.id === id);
    console.log('Pedido encontrado:', this.pedidoEncontrado);
    this.showTablaPedido = false
    this.showCarroPedido = true
    this.showFormPedido = true
    this.showDeleteCarro = true
    this.activeTab = 1
  }

  //FUNCION PARA MOSTRAR LA TABLA CON EL PEDIDO DEL CLIENTE
  showCarritoPedidoFinalizado(id: any) {
    this.pedidoEncontrado = this.pedidosFinalizados.find(p => p.id === id);
    this.showTablaPedido = false
    this.showCarroPedido = true
    this.showFormPedido = true
    this.showDeleteCarro = false
    this.activeTab = 2
  }

  setPaginator(tab:number){
   this.activeTab = tab;
  this.setDataSourceAttributes();

  }

  //FUNCION PARA MOSTRAR LA TABLA CON EL PEDIDO DEL CLIENTE
  showCarritoPedidoEliminado(id: any) {
    this.pedidoEncontrado = this.pedidosEliminados.find(p => p.id === id);

    this.showTablaPedido = false
    this.showCarroPedido = true
    this.showFormPedido = true
    this.showDeleteCarro = false
    this.activeTab = 3
  }

  //FUNCION PARA ELIMINAR UN PEDIDO ESPECIFICO
  deletePedido(id: string, tabla: string) {
    this.pedidosService.deletePedidoById(id, tabla)
  }

  openConfirmDialog(id: string, tabla: string) {
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      width: '400px',
      data: {
        message: this.pagadoConMP(id)
          ? '¿Está seguro que desea eliminar este pedido? Está PAGADO con Mercado Pago: si lo cancelás, devolvé el pago desde tu cuenta de Mercado Pago.'
          : `¿Está seguro que desea eliminar este pedido?`,
        confirmAction: () => this.moverDocumento(id, tabla, 'Pedidos Eliminados') // Acción a ejecutar si se confirma
      }
    });
  }

  openConfirmDialogDel(id: string, tabla: string) {
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      width: '400px',
      data: {
        message: `¿Está seguro que desea eliminar este pedido?`,
        confirmAction: () => this.deletePedido(id, 'Pedidos Eliminados') // Acción a ejecutar si se confirma
      }
    });
  }

  getPedidos() {
    this.pedidosService.getPedidosPorTipo('Pedidos Pendientes').subscribe(data => {
      this.pedidosPendientes = data.sort((a, b) => b.nroPedido - a.nroPedido);
      this.datasourcePedidosPendientes = new MatTableDataSource(this.pendientesVisibles);
      this.datasourcePedidosPendientes.paginator = this.paginatorPendientes;
      // El pedido abierto se actualiza (ej. llegó un comprobante o se confirmó el pago)
      if (this.pedidoEncontrado && this.activeTab === 1) {
        const actual = this.pedidosPendientes.find(p => p.id === this.pedidoEncontrado.id);
        if (actual) this.pedidoEncontrado = {
          ...this.pedidoEncontrado,
          pagoTransferencia: (actual as any).pagoTransferencia,
          pagoMercadoPago: (actual as any).pagoMercadoPago,   // 💳 se confirma solo (aviso de Mercado Pago)
          preparacion: (actual as any).preparacion     // si otro usuario está tildando, se ve al momento
        };
      }
      this.cdRef.detectChanges();
    });

    this.pedidosService.getPedidosPorTipo('Pedidos Finalizados').subscribe(data => {
      this.pedidosFinalizados = data.sort((a, b) => b.nroPedido - a.nroPedido);
      this.datasourcePedidosFinalizados = new MatTableDataSource(this.pedidosFinalizados);
      this.datasourcePedidosFinalizados.paginator = this.paginatorFinalizados;
      this.cdRef.detectChanges();
    });

    this.pedidosService.getPedidosPorTipo('Pedidos Eliminados').subscribe(data => {
      this.pedidosEliminados = data.sort((a, b) => b.nroPedido - a.nroPedido);
      this.datasourcePedidosEliminados = new MatTableDataSource(this.pedidosEliminados);
      this.datasourcePedidosEliminados.paginator = this.paginatorEliminados;
      this.cdRef.detectChanges();
    });
  }


  showBodyProductos() {
    this.showFormAgregarProducto = false
    this.showTablaVerProducto = true
    this.showFormAgregarCliente = false
    this.showTablaVerCliente = false
  }

  activarEdicion(carro: any) {
    carro.editandoCantidad = true;
  }

  //FUNCION PARA DESHABILITAR EL INPUT PARA CAMBIAR CANTIDAD DE PRODUCTOS
  // Solo guarda si realmente se estaba editando esa cantidad (antes guardaba al volver de cualquier pedido)
  desactivarEdicion(carro: any) {
    if (!carro.editandoCantidad) return;
    carro.editandoCantidad = false;
    this.actualizarTotal();
    this.updatePedidoCarrito()

  }

  /** Cotización para pasar a pesos lo que está en dólares */
  get cotizacion(): Cotizacion {
    return { dolar: this.dolar, dolarJC: this.dolarJC };
  }

  /** Total del pedido en pesos (si quedó guardado en dólares, recalculado) */
  totalPedido(p: any): number {
    return totalPedidoEnPesos(p, this.cotizacion);
  }

  totalEnDolares(p: any): boolean {
    return totalQuedoEnDolares(p, this.cotizacion);
  }

  /** Pedidos que quedaron con el total en dólares (en las tres listas) */
  get pedidosACorregir(): { coleccion: string; pedido: any }[] {
    return [
      ...this.pedidosPendientes.map(p => ({ coleccion: 'Pedidos Pendientes', pedido: p })),
      ...this.pedidosFinalizados.map(p => ({ coleccion: 'Pedidos Finalizados', pedido: p })),
      ...this.pedidosEliminados.map(p => ({ coleccion: 'Pedidos Eliminados', pedido: p }))
    ].filter(x => this.totalEnDolares(x.pedido));
  }

  get numerosACorregir(): string {
    const nros = this.pedidosACorregir.map(x => x.pedido.nroPedido).filter(n => n !== undefined && n !== null);
    return nros.slice(0, 10).join(', ') + (nros.length > 10 ? '…' : '');
  }

  /** Guarda en pesos el total de los pedidos que quedaron en dólares (así el dashboard también da bien) */
  async corregirTotales(soloEste: any = null) {
    const lista = soloEste
      ? this.pedidosACorregir.filter(x => x.pedido.id === soloEste.id)
      : this.pedidosACorregir;
    if (!lista.length || this.corrigiendo) return;
    this.corrigiendo = true;
    let corregidos = 0;
    try {
      for (const x of lista) {
        if (await this.pedidosService.corregirTotal(x.coleccion, x.pedido.id, this.cotizacion)) corregidos++;
      }
      this.toastService.toastMessage(`Total corregido en ${corregidos} pedido(s)`, 'green', 3000);
    } catch (err: any) {
      console.error('No se pudieron corregir los totales:', err);
      this.toastService.toastMessage('No se pudieron corregir los totales. ' + (err?.message || ''), 'red', 5000);
    } finally {
      this.corrigiendo = false;
    }
  }

  actualizarTotal() {
    if (!this.pedidoEncontrado || !this.pedidoEncontrado.carrito) return;
    // En pesos (los USD con su cotización), manteniendo el descuento del pedido
    this.pedidoEncontrado.total = totalConCarrito(this.pedidoEncontrado, this.pedidoEncontrado.carrito, this.cotizacion);
  }

  //FUNCION PARA ACTUALIZAR EL PEDIDO DEL CARRO EN ADMIN
  updatePedidoCarrito() {
    // Actualizar en Firestore
    this.pedidosService.updateCarroEnPedido(this.pedidoEncontrado.id, this.pedidoEncontrado.carrito, this.cotizacion)
      .then(() => {
      })
      .catch(err => {
        console.error('No se pudo actualizar el pedido:', err);
        this.toastService.toastMessage(err?.message || 'No se pudo actualizar el pedido.', 'red', 4000);
      });
  }

  // FUNCION PARA MOSTRAR LA TABLA DEL CUERPO PRODUCTO Y OCULTAR LAS DEMAS
  showBodyPedidos() {
    if (this.pedidoEncontrado?.carrito?.length) {
      this.pedidoEncontrado.carrito.forEach((carro: any) => {
        this.desactivarEdicion(carro);   // guarda solo si había una cantidad en edición
      });
    }
    this.showFormAgregarProducto = false
    this.showTablaVerProducto = true
    this.showTablaPedido = true
    this.showFormPedido = false
    // this.activeTab=2
  }

  //FUNCION PARA ELIMINAR EL PEDIDO DE UN CARRITO
  eliminarProductoCarro(carro: any) {
    const idPedido = this.pedidoEncontrado.id;
    const idProducto = carro.id;

    this.pedidosService.deleteProductoDelCarrito(idPedido, idProducto, this.cotizacion)
      .then(() => {
        this.toastService.toastMessage('Producto eliminado con éxito', 'green', 2000);
        this.pedidoEncontrado.carrito = this.pedidoEncontrado.carrito.filter((p: { id: any; }) => p.id !== idProducto);
        if (this.pedidoEncontrado.carrito.length === 0) {
          this.showCarroPedido = false;
          this.toastService.toastMessage('Producto eliminado con éxito', 'green', 2000);
        } else {
          this.actualizarTotal();
        }
      })
      .catch((error) => {
        console.error('Error al eliminar producto:', error);
        this.toastService.toastMessage(error?.message || 'No se pudo eliminar el producto.', 'red', 3000);
      });
  }

  moverDocumento(id: string, origen: string, destino: string) {
    this.pedidosService.moverDocumento(id, origen, destino)
      .then(() => {
        if ((origen == 'Pedidos Pendientes') && (destino == 'Pedidos Finalizados')) {
          this.toastService.toastMessage('Pedido finalizado con éxito', 'green', 2000);
        } else if ((origen == 'Pedidos Pendientes') && (destino == 'Pedidos Eliminados')) {
          this.toastService.toastMessage('Pedido eliminado con éxito', 'green', 2000);
        } else if ((origen == 'Pedidos Finalizados') && (destino == 'Pedidos Pendientes')) {
          this.toastService.toastMessage('Pedido regresado a pendientes con éxito', 'green', 2000);
        } else if ((origen == 'Pedidos Finalizados') && (destino == 'Pedidos Eliminados')) {
          this.toastService.toastMessage('Pedido eliminado con éxito', 'green', 2000);
        } else if ((origen == 'Pedidos Eliminados') && (destino == 'Pedidos Pendientes')) {
          this.toastService.toastMessage('Pedido regresado a pendientes con éxito', 'green', 2000);
        }
        //this.getPedidos();
      })
      .catch(err => {
        // Ej: se quiere restaurar un pedido con un equipo que ya se vendió
        console.error('No se pudo mover el pedido:', err);
        this.toastService.toastMessage(err?.message || 'No se pudo mover el pedido.', 'red', 5000);
      });
  }


  onTabChange(event: MatTabChangeEvent) {
    this.cdRef.detectChanges();

    if (event.index === 0) {
      this.datasourcePedidosPendientes.paginator = this.paginatorPendientes;
    } else if (event.index === 1) {
      this.datasourcePedidosFinalizados.paginator = this.paginatorFinalizados;
    }
  }

  abrirModalImpresion() {
    this.mostrarModalImpresion = true;
  }

  cerrarModalImpresion() {
    this.mostrarModalImpresion = false;
  }

  /** Imprime la hoja del pedido en formato ticket (80 mm, negro puro) y lo pasa a "En preparación" */
  imprimir() {
    const pedido = this.pedidoEncontrado;
    if (!pedido) return;
    imprimirEnPagina(htmlImpresionPedido(pedido)).catch(err => {
      console.error('No se pudo imprimir el pedido', err);
      this.toastService.toastMessage('No se pudo imprimir el pedido. Probá de nuevo.', 'red', 4000);
    });
    this.cerrarModalImpresion();

    if (!pedido.id) return;
    const pedidoId = pedido.id;
    updateDoc(doc(this.firestore, 'Pedidos Pendientes', pedidoId), { estado: 'En preparación' })
      .then(() => {
        this.auditoria.registrar({
          accion: 'modificar',
          entidad: 'Pedidos Pendientes',
          entidadId: pedidoId,
          descripcion: `Imprimió el pedido #${pedido?.nroPedido ?? '?'} (pasa a "En preparación")`,
          antes: { estado: pedido?.estado ?? null },
          despues: { estado: 'En preparación' }
        });
      })
      .catch(error => console.error('No se pudo marcar el pedido como impreso', error));
  }

  // =====================================================
  // 💳 PAGOS POR TRANSFERENCIA
  // =====================================================

  get pendientesVisibles(): Pedido[] {
    return this.soloPorVerificar
      ? this.pedidosPendientes.filter((p: any) => p.pagoTransferencia?.estado === 'por-verificar')
      : this.pedidosPendientes;
  }

  get cantidadPorVerificar(): number {
    return this.pedidosPendientes.filter((p: any) => p.pagoTransferencia?.estado === 'por-verificar').length;
  }

  alternarPorVerificar() {
    this.soloPorVerificar = !this.soloPorVerificar;
    this.datasourcePedidosPendientes = new MatTableDataSource(this.pendientesVisibles);
    this.datasourcePedidosPendientes.paginator = this.paginatorPendientes;
    this.cdRef.detectChanges();
  }

  async verComprobante(c: ComprobantePago) {
    const ventana = window.open('', '_blank');   // se abre ya (si no, el navegador la bloquea)
    try {
      const url = await this.pagoPedidos.urlComprobante(c);
      if (ventana) ventana.location.href = url; else window.open(url, '_blank');
    } catch (e: any) {
      ventana?.close();
      console.error('No se pudo abrir el comprobante', e);
      this.toastService.toastMessage('No se pudo abrir el comprobante. ' + (e?.message || ''), 'red', 4000);
    }
  }

  async confirmarPago(pedido: any) {
    if (this.resolviendoPago) return;
    const r = await Swal.fire({
      title: `¿Confirmar el pago del pedido #${pedido.nroPedido}?`,
      html: `Transferencia por <strong>${new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(pedido.pagoTransferencia?.monto || pedido.total || 0)}</strong>.<br><small>El cliente lo ve como "Pago confirmado".</small>`,
      icon: 'question', showCancelButton: true, confirmButtonText: 'Sí, recibí el pago', cancelButtonText: 'Cancelar'
    });
    if (!r.isConfirmed) return;
    await this.resolverPago(() => this.pagoPedidos.confirmar(pedido), 'Pago confirmado');
  }

  async rechazarPago(pedido: any) {
    if (this.resolviendoPago) return;
    const r = await Swal.fire({
      title: `Rechazar el pago del pedido #${pedido.nroPedido}`,
      input: 'text',
      inputLabel: 'Motivo (lo ve el cliente)',
      inputPlaceholder: 'Ej: no nos llegó la transferencia / el monto no coincide',
      inputValidator: v => !String(v || '').trim() ? 'Escribí el motivo' : null,
      showCancelButton: true, confirmButtonText: 'Rechazar', cancelButtonText: 'Cancelar', confirmButtonColor: '#d33'
    });
    if (!r.isConfirmed) return;
    await this.resolverPago(() => this.pagoPedidos.rechazar(pedido, String(r.value || '')), 'Pago rechazado');
  }

  private async resolverPago(accion: () => Promise<void>, ok: string) {
    this.resolviendoPago = true;
    try {
      await accion();
      this.toastService.toastMessage(ok, 'green', 2500);
    } catch (e: any) {
      console.error(e);
      this.toastService.toastMessage(e instanceof PagoPedidoError ? e.message : 'No se pudo guardar. ' + (e?.message || ''), 'red', 4000);
    } finally {
      this.resolviendoPago = false;
    }
  }

  // =====================================================
  // 🧾 VER PEDIDO: encabezado y totales
  // =====================================================

  get textoEstadoPedido(): string {
    if (this.activeTab === 2) return 'Finalizado';
    if (this.activeTab === 3) return 'Eliminado';
    return textoPreparacion(preparacionDe(this.pedidoEncontrado).estado);
  }

  get claseEstadoPedido(): string {
    if (this.activeTab === 2) return 'finalizado';
    if (this.activeTab === 3) return 'eliminado';
    const e = preparacionDe(this.pedidoEncontrado).estado;
    return e === 'listo' ? 'listo' : e === 'preparacion' ? 'preparacion' : 'pendiente';
  }

  // =====================================================
  // 📦 PREPARACIÓN (pedidos pendientes)
  // =====================================================

  readonly estadosPreparacion = ESTADOS_PREPARACION;
  guardandoPreparacion = false;

  preparacion(p: any) {
    return preparacionDe(p);
  }

  progreso(p: any) {
    return progresoPreparacion(p);
  }

  textoPrep(p: any): string {
    return textoPreparacion(preparacionDe(p).estado);
  }

  estaTildado(item: any): boolean {
    return preparacionDe(this.pedidoEncontrado).tildados.includes(claveRenglon(item));
  }

  /** Tilda / destilda un artículo ya buscado (se guarda al momento) */
  async alternarArticulo(item: any) {
    if (!this.pedidoEncontrado?.id || this.activeTab !== 1 || this.guardandoPreparacion) return;
    const anterior = this.pedidoEncontrado.preparacion;
    const { preparacion, quedoListo } = alternarRenglon(this.pedidoEncontrado, claveRenglon(item));
    this.pedidoEncontrado = { ...this.pedidoEncontrado, preparacion };   // se ve al instante
    await this.guardarPrep(preparacion, anterior);
    if (quedoListo) this.toastService.toastMessage('✅ Todos los artículos preparados: el pedido quedó "Listo para facturar"', 'green', 3000);
  }

  async cambiarEstadoPrep(estado: EstadoPreparacion) {
    if (!this.pedidoEncontrado?.id || this.activeTab !== 1 || this.guardandoPreparacion) return;
    if (preparacionDe(this.pedidoEncontrado).estado === estado) return;
    const anterior = this.pedidoEncontrado.preparacion;
    const preparacion = cambiarEstadoPreparacion(this.pedidoEncontrado, estado);
    this.pedidoEncontrado = { ...this.pedidoEncontrado, preparacion };
    await this.guardarPrep(preparacion, anterior);
  }

  private async guardarPrep(preparacion: any, anterior: any) {
    this.guardandoPreparacion = true;
    try {
      await this.pedidosService.guardarPreparacion(this.pedidoEncontrado.id, preparacion);
    } catch (e) {
      console.error('No se pudo guardar la preparación', e);
      this.pedidoEncontrado = { ...this.pedidoEncontrado, preparacion: anterior };
      this.toastService.toastMessage('No se pudo guardar. Probá de nuevo.', 'red', 3000);
    } finally {
      this.guardandoPreparacion = false;
    }
  }

  /** Finalizar desde la lista: si no está "Listo para facturar", avisa (no bloquea) */
  /** ¿El pedido pendiente está pagado con Mercado Pago? */
  private pagadoConMP(id: string): boolean {
    const p: any = this.pedidosPendientes.find(x => x.id === id);
    return p?.pagoMercadoPago?.estado === 'aprobado';
  }

  async finalizarPedido(pedido: any) {
    const mp = pedido?.pagoMercadoPago;
    const avisoMP = mp && mp.estado !== 'aprobado'
      ? `El pago con Mercado Pago no está aprobado (${this.textoEstadoMP[mp.estado as keyof typeof TEXTO_ESTADO_MP] || mp.estado}).`
      : (mp?.revisar ? `Mercado Pago: ${mp.revisar}` : null);
    const avisoPrep = avisoNoListo(pedido);
    const aviso = [avisoMP, avisoPrep].filter(Boolean).join(' ');
    if (aviso) {
      const r = await Swal.fire({
        title: '¿Finalizar igual?',
        text: aviso,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Sí, finalizar',
        cancelButtonText: 'Volver'
      });
      if (!r.isConfirmed) return;
    }
    this.moverDocumento(pedido.id, 'Pedidos Pendientes', 'Pedidos Finalizados');
  }

  unidadesPedido(p: any): number {
    return (p?.carrito || []).reduce((a: number, i: any) => a + (Number(i?.cantidad) || 0), 0);
  }

  /** Suma de los renglones (precio unitario × cantidad, en pesos), antes de descuentos */
  subtotalPedido(p: any): number {
    return Math.round((p?.carrito || []).reduce((a: number, i: any) => a + this.getPrecioProducto(i) * (Number(i?.cantidad) || 0), 0) * 100) / 100;
  }

  /** Descuentos del pedido (cupón, puntos, transferencia): la diferencia entre los renglones y el total */
  descuentoVisible(p: any): number {
    const d = Math.round((this.subtotalPedido(p) - this.totalPedido(p)) * 100) / 100;
    return d > 0.009 ? d : 0;
  }

  textoDescuentos(p: any): string {
    const partes: string[] = [];
    if (p?.cupon?.codigo) partes.push('cupón ' + p.cupon.codigo);
    if (Number(p?.puntosUsados) > 0) partes.push(p.puntosUsados + ' puntos');
    if (Number(p?.pagoTransferencia?.descuento) > 0) partes.push(`transferencia ${p.pagoTransferencia.porcentaje}%`);
    return partes.length ? '(' + partes.join(' · ') + ')' : '';
  }

  getPrecioProducto(producto: any): number {
    // Los USD con la cotización que se usó en el pedido (si quedó guardada); si no, la de hoy
    return precioItemEnPesos(producto, this.pedidoEncontrado, this.cotizacion);
  }


}
