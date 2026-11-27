import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AdminLayoutComponent } from './components/admin-layout/admin-layout/admin-layout.component';
import { EncabezadoComponent } from './views/encabezado/encabezado/encabezado.component';
import { GestionesComponent } from './views/gestiones/gestiones/gestiones.component';
import { ClientesComponent } from './views/clientes/clientes/clientes.component';
import { SharedModule } from 'src/app/shared/shared.module';
import { ProductosComponent } from './views/productos/productos.component';
import { AltaProductoComponent } from './views/productos/components/alta-producto/alta-producto.component';
import { ListaProductosComponent } from './views/productos/components/lista-productos/lista-productos.component';
import { EdicionProductoComponent } from './views/productos/components/edicion-producto/edicion-producto.component';
import { DetalleProductoComponent } from './views/productos/components/detalle-producto/detalle-producto.component';
import { ClientesEditarComponent } from './views/clientes/components/clientes-editar/clientes-editar.component';
import { ClientesDetallesComponent } from './views/clientes/components/clientes-detalles/clientes-detalles.component';
import { PedidosComponent } from './views/pedidos/pedidos.component';
import { AvisosStockComponent } from './views/avisos-stock/avisos-stock.component';
import { EmpresaComponent } from './views/empresa/empresa.component';
import { GiftsComponent } from './views/gifts/gifts.component';
import { TallerComponent } from './views/taller/taller.component';
import { ListaOrdenesComponent } from './views/taller/components/lista-ordenes/lista-ordenes.component';
import { AltaOrdenComponent } from './views/taller/components/alta-orden/alta-orden.component';
import { DetalleOrdenComponent } from './views/taller/components/detalle-orden/detalle-orden.component';
import { EdicionOrdenComponent } from './views/taller/components/edicion-orden/edicion-orden.component';
import { VerOrdenComponent } from './views/taller/components/ver-orden/ver-orden.component';
import { BannerComponent } from './views/banner/banner.component';
import { MatSelectModule } from '@angular/material/select';
import { ComprobanteOrdenComponent } from './views/taller/components/comprobante-orden/comprobante-orden.component';
import { ConsultaOrdenComponent } from '../../shared/components/consulta-orden/consulta-orden.component';
import { CajaComponent } from './views/caja/caja.component';
import { SucursalesComponent } from './views/sucursales/sucursales.component';
import { ListaSucursalesComponent } from './views/sucursales/components/lista-sucursales/lista-sucursales.component';
import { AltaSucursalComponent } from './views/sucursales/components/alta-sucursal/alta-sucursal.component';
import { DetalleSucursalComponent } from './views/sucursales/components/detalle-sucursal/detalle-sucursal.component';
import { IngresoStockComponent } from './views/productos/components/ingreso-stock/ingreso-stock.component';
import { MarquesinaComponent } from './views/marquesina/marquesina.component';
import { AltaMarquesinaComponent } from './views/marquesina/components/alta-marquesina/alta-marquesina.component';
import { EditarMarquesinaComponent } from './views/marquesina/components/editar-marquesina/editar-marquesina.component';
import { VerMarquesinaComponent } from './views/marquesina/components/ver-marquesina/ver-marquesina.component';
import { MatRadioModule } from '@angular/material/radio';
import { AuditoriaComponent } from './views/auditoria/auditoria.component';
import { TicketsComponent } from './views/tickets/tickets.component';
import { TableroComponent } from './views/tablero/tablero.component';
import { ArticulosOrdenComponent } from './views/taller/components/articulos-orden/articulos-orden.component';
import { CajerosComponent } from './views/cajeros/cajeros.component';
import { CuentasCorrientesComponent } from './views/cuentas-corrientes/cuentas-corrientes.component';
import { SaldosFavorComponent } from './views/saldos-favor/saldos-favor.component';
import { ImportarReparacionesComponent } from './views/importar-reparaciones/importar-reparaciones.component';
import { FondoTiendaComponent } from './views/fondo-tienda/fondo-tienda.component';
import { CreditosComponent } from './views/creditos/creditos.component';
import { EquiposComponent } from './views/equipos/equipos.component';
import { TasadorComponent } from './views/tasador/tasador.component';
import { CotizadorReparacionesComponent } from './views/cotizador-reparaciones/cotizador-reparaciones.component';
import { EditorFotosComponent } from './components/editor-fotos/editor-fotos.component';
import { AnalyticsTiendaComponent } from './views/analytics-tienda/analytics-tienda.component';
import { SolicitudesMayoristasComponent } from './views/solicitudes-mayoristas/solicitudes-mayoristas.component';
import { CuentaTallerComponent } from './views/cuenta-taller/cuenta-taller.component';
import { TrabajoTerminadoComponent } from './views/taller/components/trabajo-terminado/trabajo-terminado.component';
import { PermisosUsuariosComponent } from './views/permisos-usuarios/permisos-usuarios.component';



@NgModule({
  declarations: [
    ImportarReparacionesComponent,
    AdminLayoutComponent,
    EncabezadoComponent,
    GestionesComponent,
    ClientesComponent,
    ProductosComponent,
    AltaProductoComponent,
    ListaProductosComponent,
    EdicionProductoComponent,
    EditorFotosComponent,
    AnalyticsTiendaComponent,
    SolicitudesMayoristasComponent,
    CuentaTallerComponent,
    TrabajoTerminadoComponent,
    DetalleProductoComponent,
    ClientesEditarComponent,
    ClientesDetallesComponent,
    PedidosComponent,
    EmpresaComponent,
    GiftsComponent,
    TallerComponent,
    ListaOrdenesComponent,
    AltaOrdenComponent,
    DetalleOrdenComponent,
    EdicionOrdenComponent,
    VerOrdenComponent,
    BannerComponent,
    ComprobanteOrdenComponent,
    ConsultaOrdenComponent,
    CajaComponent,
    SucursalesComponent,
    ListaSucursalesComponent,
    AltaSucursalComponent,
    DetalleSucursalComponent,
    IngresoStockComponent,
    MarquesinaComponent,
    AltaMarquesinaComponent,
    EditarMarquesinaComponent,
    VerMarquesinaComponent,
    AuditoriaComponent,
    TicketsComponent,
    TableroComponent,
    ArticulosOrdenComponent,
    CajerosComponent,
    CuentasCorrientesComponent,
    SaldosFavorComponent,
    FondoTiendaComponent,
    CreditosComponent,
    EquiposComponent,
    TasadorComponent,
    CotizadorReparacionesComponent,
    PermisosUsuariosComponent,
    AvisosStockComponent,
  ],
  exports: [
    TicketsComponent, // se usa también dentro de Despacho
  ],
  imports: [
    CommonModule,
    SharedModule,
    MatSelectModule,
    MatRadioModule,
  ]
})
export class AdminModule { }
