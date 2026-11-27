import { Component, OnDestroy, ViewChild } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { AltaProductoComponent } from '../alta-producto/alta-producto.component';
import { ProductosService } from 'src/app/modules/shop/services/productos.service';
import { Producto } from 'src/app/modules/shop/models/producto.model';
import { MatTableDataSource } from '@angular/material/table';
import { MatPaginator } from '@angular/material/paginator';
import { EdicionProductoComponent } from '../edicion-producto/edicion-producto.component';
import { ConfirmDialogComponent } from 'src/app/shared/components/confirm-dialog/confirm-dialog.component';
import { DetalleProductoComponent } from '../detalle-producto/detalle-producto.component';
import { ToastService } from 'src/app/shared/services/toast.service';
import * as XLSX from 'xlsx';

import { InfoEmpresaService } from 'src/app/shared/services/info-empresa.service';
import { IngresoStockComponent } from '../ingreso-stock/ingreso-stock.component';
import { firstValueFrom } from 'rxjs';
import { normalizarStock } from 'src/app/modules/admin/services/articulos-orden.service';
import { AvanceFotos, OptimizarFotosService, avanceInicial, textoBytes } from 'src/app/modules/admin/services/optimizar-fotos.service';
import Swal from 'sweetalert2';
import { Subscription } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { Reparacion, planReparacion } from 'src/app/shared/utils/reparar-productos';
import { nombreColor } from 'src/app/shared/utils/colores';
import { EstadoStock, canalBajo, estadoStock, faltanParaMinimo, textoEstado, tieneStockBajo } from 'src/app/shared/utils/stock-bajo';
import { Firestore, doc, writeBatch } from '@angular/fire/firestore';
import { AuditoriaService } from 'src/app/shared/services/auditoria.service';
import {
  CampoCatalogo, GrupoRepetido, NOMBRE_CAMPO, ajustarAExistente, buscarTodosLosRepetidos, cambiosParaUnificar, nombresElegidos, nombresUnicos
} from 'src/app/shared/utils/nombres-catalogo';


@Component({
  selector: 'app-lista-productos',
  templateUrl: './lista-productos.component.html',
  styleUrls: ['./lista-productos.component.css']
})
export class ListaProductosComponent implements OnDestroy {

  rubrosUnicos: string[] = [];
  subrubrosUnicos: string[] = [];
  marcasUnicas: string[] = [];
  displayedColumns: string[] = ['descripcion', 'rubro', 'tipo', 'stock', 'stockMayorista', 'precioMinorista', 'precioMayorista', 'acciones'];

  productos: Producto[] = [];
  datasourceProductos: MatTableDataSource<Producto>
  paginator!: MatPaginator;
  public productoAEliminar: string = '';

  filtroActual: string = '';
  filtroRubro: string = '';
  filtroSubrubro: string = '';
  filtroMarca: string = '';

  constructor(public dialog: MatDialog, private productosService: ProductosService, private toastService: ToastService, private infoEmpresaService: InfoEmpresaService,
    private optimizarFotos: OptimizarFotosService, private firestore: Firestore, private auditoria: AuditoriaService,
    private route: ActivatedRoute) {

    // 🔔 Desde el aviso de stock bajo se llega con ?stockBajo=1
    this.route.queryParams.subscribe(params => {
      if (params['stockBajo'] && !this.soloStockBajo) {
        this.soloStockBajo = true;
        this.aplicarFiltros();
      }
    });
  }

  /** 🩹 Variantes dañadas (sin descripción, rubro ni familia) que se pueden reparar */
  daniados: Reparacion[] = [];
  reparando = false;

  get reparablesCantidad(): number {
    return this.daniados.filter(d => d.cambios).length;
  }

  /** 📉 Ver solo los productos con stock bajo (en el mínimo o por debajo) */
  soloStockBajo = false;
  /** Cuántos productos tienen stock bajo (número del botón) */
  cantidadStockBajo = 0;

  /** Estado del stock de cada fila (para pintar la columna Stock) */
  estadoDe(p: any): EstadoStock {
    return estadoStock(p);
  }

  textoEstadoStock(p: any): string {
    return textoEstado(p);
  }

  /** Para pintar las columnas Stock (minorista) y Stock Mayorista */
  claseCanal(e: EstadoStock, canal: 'minorista' | 'mayorista'): string {
    if (!canalBajo(e, canal)) return '';
    return e[canal].total <= 0 ? 'stock-agotado' : 'stock-bajo';
  }

  alternarStockBajo(): void {
    this.soloStockBajo = !this.soloStockBajo;
    this.aplicarFiltros();
  }

  /** Una sola suscripción a los productos (es en tiempo real: al editar, la tabla se actualiza sola) */
  private productosSub: Subscription | null = null;

  /** Nombres tal cual están guardados (para que al editar no se cree "MÓDULOS" si ya existe "MODULOS") */
  private nombresGuardados: Record<CampoCatalogo, string[]> = { rubro: [], subrubro: [], marca: [] };

  /** Rubros / subrubros / marcas escritos de más de una forma (MÓDULOS y MODULOS) */
  repetidos: GrupoRepetido[] = [];
  unificando = false;
  readonly nombreCampo = NOMBRE_CAMPO;

  ngOnDestroy(): void {
    this.productosSub?.unsubscribe();
  }

  /**
   * 🩹 Repara las variantes dañadas: les vuelve a poner la descripción, rubro, subrubro, marca, familia,
   * moneda y precios de una hermana sana. El código, el color, las fotos y el stock quedan como están.
   */
  async repararDaniados(): Promise<void> {
    const reparables = this.daniados.filter(d => d.cambios);
    if (this.reparando || !reparables.length) return;
    const esc = (t: string) => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
    const ok = await Swal.fire({
      title: 'Reparar variantes',
      html: `<div style="text-align:left;font-size:14px">Se les vuelven a poner los datos de su familia
        (descripción, rubro, marca, precios…). El código, el color, las fotos y el stock no se tocan.<ul style="margin-top:8px">` +
        reparables.map(d => `<li><code>${esc(d.codigo)}</code> → ${esc(d.descripcion)}</li>`).join('') + '</ul></div>',
      icon: 'question', showCancelButton: true, confirmButtonText: 'Reparar', cancelButtonText: 'Cancelar'
    });
    if (!ok.isConfirmed) return;
    this.reparando = true;
    try {
      const lote = writeBatch(this.firestore);
      reparables.forEach(d => lote.update(doc(this.firestore, 'productos', d.id), d.cambios!));
      await lote.commit();
      this.auditoria.registrar({
        accion: 'modificar', entidad: 'productos', entidadId: reparables.map(d => d.id).join(','),
        descripcion: `Reparó ${reparables.length} variante(s) dañada(s): ` + reparables.map(d => `${d.codigo} → ${d.descripcion}`).join(' · '),
        extra: { reparadas: reparables }
      });
      Swal.fire({ icon: 'success', title: 'Listo', text: `Se repararon ${reparables.length} variante(s).`, timer: 2000, showConfirmButton: false });
    } catch (e: any) {
      console.error('No se pudieron reparar', e);
      Swal.fire('Error', 'No se pudieron reparar. ' + (e?.message || ''), 'error');
    } finally {
      this.reparando = false;
    }
  }

  /** "MÓDULOS / MODULOS" */
  textoVariantes(g: GrupoRepetido): string {
    return g.variantes.map(v => v.nombre).join(' / ');
  }

  /**
   * 🏷️ Unifica los nombres escritos de más de una forma: los productos pasan a tener el nombre sin acentos
   * (ej. todo lo que dice "MÓDULOS" pasa a "MODULOS"). Así en las listas y en la tienda queda uno solo.
   */
  async unificarRepetidos(): Promise<void> {
    if (this.unificando || !this.repetidos.length) return;
    const grupos = [...this.repetidos];
    const cambios = cambiosParaUnificar(this.productos, grupos);
    if (!cambios.length) return;

    const esc = (t: string) => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
    const filas = grupos.map(g => {
      const otros = g.variantes.filter(v => v.nombre !== g.elegido)
        .map(v => `<s>${esc(v.nombre)}</s> <small>(${v.cantidad})</small>`).join(', ');
      return `<tr><td style="padding:4px 8px;color:#666">${NOMBRE_CAMPO[g.campo]}</td>
        <td style="padding:4px 8px">${otros}</td>
        <td style="padding:4px 8px">→ <strong>${esc(g.elegido)}</strong></td></tr>`;
    }).join('');
    const ok = await Swal.fire({
      title: 'Unificar nombres',
      html: `<div style="text-align:left;font-size:14px">
          Se van a corregir <strong>${cambios.length}</strong> producto(s) para que cada nombre quede escrito de una sola forma
          (se deja el que no tiene acentos):
          <div style="max-height:260px;overflow:auto;margin-top:10px"><table style="width:100%;border-collapse:collapse">${filas}</table></div>
        </div>`,
      icon: 'question', showCancelButton: true, confirmButtonText: 'Unificar', cancelButtonText: 'Cancelar', width: 640
    });
    if (!ok.isConfirmed) return;

    this.unificando = true;
    try {
      // De a 400 por lote (Firestore permite hasta 500 escrituras por lote)
      for (let i = 0; i < cambios.length; i += 400) {
        const lote = writeBatch(this.firestore);
        cambios.slice(i, i + 400).forEach(c => lote.update(doc(this.firestore, 'productos', c.id), c.cambios));
        await lote.commit();
      }
      this.auditoria.registrar({
        accion: 'modificar',
        entidad: 'productos',
        descripcion: `Unificó nombres repetidos en ${cambios.length} producto(s): ` +
          grupos.map(g => `${NOMBRE_CAMPO[g.campo]} ${this.textoVariantes(g)} → ${g.elegido}`).join(' · '),
        extra: { grupos: grupos.map(g => ({ campo: g.campo, elegido: g.elegido, variantes: g.variantes })), productos: cambios.length }
      });
      // Si había un filtro elegido con el nombre viejo, sigue andando (se compara sin acentos)
      Swal.fire({ icon: 'success', title: 'Listo', text: `Se unificaron los nombres en ${cambios.length} producto(s).`, timer: 2200, showConfirmButton: false });
    } catch (e: any) {
      console.error('No se pudieron unificar los nombres', e);
      Swal.fire('Error', 'No se pudieron unificar todos los nombres. ' + (e?.message || '') + ' Lo que ya se corrigió quedó guardado: podés volver a tocar "Unificar".', 'error');
    } finally {
      this.unificando = false;
    }
  }

  ngOnInit(): void {
    this.obtenerProductos();
  }

  // =====================================================
  // 🖼️ OPTIMIZAR FOTOS (convierte las fotos viejas al formato liviano, una sola vez)
  // =====================================================

  optimizandoFotos = false;

  async optimizarFotosViejas() {
    if (this.optimizandoFotos) return;
    const ok = await Swal.fire({
      title: 'Optimizar fotos',
      html: 'Se convierten las fotos de productos y equipos a un formato liviano (y se arma la miniatura de cada una) ' +
        'para que la tienda cargue mucho más rápido.<br><br>Las fotos originales <strong>no se borran</strong>. ' +
        'Puede tardar varios minutos: dejá esta pestaña abierta. Si se corta, se puede volver a correr y sigue con las que faltan.',
      icon: 'info', showCancelButton: true, confirmButtonText: 'Optimizar', cancelButtonText: 'Ahora no'
    });
    if (!ok.isConfirmed) return;

    this.optimizandoFotos = true;
    let cortar = false;
    const texto = (a: AvanceFotos) =>
      `<div style="text-align:left;font-size:15px;line-height:1.7">
        Revisando: <strong>${a.coleccion === 'Equipos' ? 'equipos' : 'productos'}</strong><br>
        Documentos revisados: <strong>${a.documentos}</strong><br>
        Fotos convertidas: <strong>${a.convertidas}</strong>${a.yaListas ? ` · ya estaban listas: ${a.yaListas}` : ''}<br>
        ${a.convertidas ? `Peso: ${textoBytes(a.bytesAntes)} → <strong>${textoBytes(a.bytesDespues)}</strong><br>` : ''}
        ${a.errores.length ? `<span style="color:#b02a37">No se pudieron convertir: ${a.errores.length}</span>` : ''}
      </div>`;
    Swal.fire({
      title: 'Optimizando fotos…', html: texto(avanceInicial()),
      allowOutsideClick: false, showConfirmButton: false, showCancelButton: true, cancelButtonText: 'Cortar'
    }).then(r => { if (r.dismiss === Swal.DismissReason.cancel) cortar = true; });

    try {
      const fin = await this.optimizarFotos.optimizarTodo(a => {
        const html = Swal.getHtmlContainer();
        if (html && !a.terminado && !a.cancelado) html.innerHTML = texto(a);
      }, () => cortar);
      const ahorro = fin.bytesAntes > 0 ? Math.round((1 - fin.bytesDespues / fin.bytesAntes) * 100) : 0;
      const errores = fin.errores.length
        ? `<br><br><span style="color:#b02a37">${fin.errores.length} foto(s) no se pudieron convertir (siguen como estaban):</span>
           <div style="max-height:140px;overflow:auto;text-align:left;font-size:12px">${fin.errores.slice(0, 20)
             .map(e => `• ${e.coleccion} ${e.id}: ${e.motivo}`).join('<br>')}</div>` : '';
      await Swal.fire({
        title: fin.cancelado ? 'Optimización cortada' : '¡Listo!',
        html: `Fotos convertidas: <strong>${fin.convertidas}</strong>` +
          (fin.convertidas ? `<br>Peso: ${textoBytes(fin.bytesAntes)} → <strong>${textoBytes(fin.bytesDespues)}</strong> (${ahorro}% menos)` : '') +
          (fin.yaListas ? `<br>Ya estaban optimizadas: ${fin.yaListas}` : '') +
          (fin.externas ? `<br>De otros sitios (no se tocan): ${fin.externas}` : '') +
          (fin.cancelado ? '<br><br>Cuando quieras, volvé a correrlo: sigue con las que faltan.' : '') + errores,
        icon: fin.cancelado ? 'info' : (fin.errores.length ? 'warning' : 'success')
      });
      this.obtenerProductos();
    } catch (e: any) {
      console.error('Error optimizando fotos', e);
      Swal.fire('No se pudo terminar', (e?.message || 'Probá de nuevo.') + ' Lo que ya se convirtió quedó guardado: si lo volvés a correr, sigue con las que faltan.', 'error');
    } finally {
      this.optimizandoFotos = false;
    }
  }

  ngAfterViewInit() {
    this.setDataSourceAttributes()
  }

  @ViewChild(MatPaginator) set matPaginator(mp: MatPaginator) {
    if (mp) {
      this.paginator = mp;
      this.paginator._intl.itemsPerPageLabel = 'Productos por Página';
      this.paginator._intl.firstPageLabel = 'Primera Página';
      this.paginator._intl.previousPageLabel = 'Página Anterior';
      this.paginator._intl.nextPageLabel = 'Siguiente Página';
      this.paginator._intl.lastPageLabel = 'Última Página';
    }
    this.setDataSourceAttributes();
  }

  setDataSourceAttributes() {
    if (this.datasourceProductos) {
      this.datasourceProductos.paginator = this.paginator;
    }
  }
  
  getTipoProducto(p: Producto): string {
  switch (p.tipoVariantes) {
    case 'none':
      return 'Sin variantes';
    case 'color':
      return 'Color';
    case 'modelo+color':
      return 'Color + Modelo';
    default:
      return 'Sin datos';
  }
}

getDescripcionVariantes(p: any): string {
  switch (p.tipoVariantes) {

    case 'none':
      return '-';

    case 'color':
      return p.color ? p.color : '-';

    case 'modelo+color':
      const modelo = p.modelo ? p.modelo : '';
      const color = p.color ? p.color : '';
      return `${modelo} / ${color}`.trim();

    default:
      return '-';
  }
}



  //FUNCION PARA FILTRAR POR CUALQUIER PALABRA QUE SE ESCRIBA EN EL FILTRO
  applyFilter(
    event: Event,
    datasource: MatTableDataSource<any>
  ): void {

    this.filtroActual =
      (event.target as HTMLInputElement).value
        .trim()
        .toLowerCase();

    this.aplicarFiltros();
  }

  obtenerProductos(): void {

    // Ya está suscripto (tiempo real): los cambios llegan solos, sin perder los filtros
    if (this.productosSub) {
      return;
    }

    this.productosSub = this.productosService.obtenerProductos().subscribe(
      (productos: Producto[]) => {

        // 🔥 Primero normalizamos cada producto
        const productosNormalizados = productos.map(
          p => this.normalizarStock(p)
        );

        // 🔥 Después calculamos stockTotal y armamos los demás datos
        this.productos = productosNormalizados.map(p => ({
          ...p,
          stockTotal: this.getStockTotal(p),
          stockGlobal: p.stockGlobal ?? 0
        }));

        // 🔤 Ordenar alfabéticamente por descripción
        this.productos.sort((a, b) =>
          (a.descripcion || '').localeCompare(
            b.descripcion || '',
            'es',
            { sensitivity: 'base' }
          )
        );

        // 🏷️ Listas sin repetidos: "MÓDULOS" y "MODULOS" aparecen una sola vez
        this.rubrosUnicos = nombresUnicos(this.productos, 'rubro');
        this.subrubrosUnicos = nombresUnicos(this.productos, 'subrubro');
        this.marcasUnicas = nombresUnicos(this.productos, 'marca');
        this.nombresGuardados = {
          rubro: nombresElegidos(this.productos, 'rubro'),
          subrubro: nombresElegidos(this.productos, 'subrubro'),
          marca: nombresElegidos(this.productos, 'marca')
        };
        this.repetidos = buscarTodosLosRepetidos(this.productos);
        this.cantidadStockBajo = this.productos.filter(tieneStockBajo).length;
        this.daniados = planReparacion(this.productos);

        if (this.datasourceProductos) {
          // 🔄 Solo cambian los datos: la búsqueda, el rubro / subrubro / marca y la página quedan como estaban
          this.datasourceProductos.data = this.productos;
          return;
        }

        // 🧱 La primera vez se arma la tabla
        this.datasourceProductos =
          new MatTableDataSource(this.productos);
        this.configurarFiltro();
        if (this.hayFiltrosActivos()) {
          this.datasourceProductos.filter = Date.now().toString();
        }

        // 📄 Paginador
        this.datasourceProductos.paginator =
          this.paginator;

      }
    );
  }

normalizarStock(producto: any) {

  if (producto.stockSucursales && !Array.isArray(producto.stockSucursales)) {
    producto.stockSucursales = Object.keys(producto.stockSucursales).map(key => ({
      sucursalId: key,
      cantidad: producto.stockSucursales[key] || 0
    }));
  }

  return producto;
}

  abrirModalAltaProducto(): void {
    const dialogRef = this.dialog.open(AltaProductoComponent, {
      width: '90vw',
      maxWidth: '750px',
      height: 'auto',
      maxHeight: '90vh',
      panelClass: 'custom-dialog-container',
      data: {
        rubros: this.rubrosUnicos,
        subrubros: this.subrubrosUnicos,
        marcas: this.marcasUnicas
      }
    });

    dialogRef.afterClosed().subscribe(resultado => {
      if (resultado) {
        //console.log('Producto creado:', resultado);
      }
    });
  }

  editarProducto(producto: Producto): void {
    const dialogRef = this.dialog.open(EdicionProductoComponent, {
      width: '96vw',
      maxWidth: '1100px',
      maxHeight: '92vh',
      autoFocus: false,
      data: producto,  // Enviar los datos del producto a editar
    });

    dialogRef.afterClosed().subscribe((resultado) => {
      if (resultado) {
        // Si escribieron un rubro / subrubro / marca que ya existe de otra forma ("Módulos"), queda el que ya está
        for (const campo of ['rubro', 'subrubro', 'marca'] as CampoCatalogo[]) {
          if (typeof resultado[campo] === 'string') {
            resultado[campo] = ajustarAExistente(resultado[campo], this.nombresGuardados[campo]);
          }
        }
        // La tabla se actualiza sola (tiempo real) y mantiene la búsqueda y los filtros
        this.productosService.actualizarProducto(resultado)
          .then(r => {
            // Variantes que no se pudieron guardar (el resto sí): se avisa cuáles
            if (r?.omitidas?.length) {
              const lista = r.omitidas.map(o => `<li><strong>${o.detalle}</strong>: ${o.motivo}</li>`).join('');
              Swal.fire({
                icon: 'warning',
                title: 'Se guardó, pero no todo',
                html: `El producto y las demás variantes se guardaron. Quedaron afuera:<ul style="text-align:left;margin-top:8px">${lista}</ul>` +
                  `Volvé a abrir el producto para ver la lista actualizada.`
              });
            }
          })
          .catch(error => {
            console.error('No se pudo guardar el producto', error);
            Swal.fire('Error', 'No se pudo guardar el producto. ' + (error?.message || ''), 'error');
          });
      }
    });
  }

  verProducto(producto: any): void {
    this.dialog.open(DetalleProductoComponent, {
      width: '500px',
      data: producto
    });
  }

  eliminarProducto(id: string): void {
    this.productosService.eliminarProducto(id).then(() => {
      this.toastService.toastMessage('Producto eliminado con éxito', 'green', 2000);
    })
  }

  openConfirmDialog(producto: any): void {
    this.productoAEliminar = producto.id;
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      width: '400px',
      data: {
        message: `¿Está seguro que desea eliminar este producto: ${producto.nombre}?`,
        confirmAction: () => this.eliminarProducto(producto.id) // Acción a ejecutar si se confirma
      }
    });
  }



  // Inicio Carga Excel

  onFileChange(event: any) {
    const target: DataTransfer = <DataTransfer>(event.target);
    if (target.files.length !== 1) {
      console.error('Debe cargar un único archivo Excel');
      return;
    }

    const reader: FileReader = new FileReader();
    reader.onload = (e: any) => {
      const bstr: string = e.target.result;
      const wb: XLSX.WorkBook = XLSX.read(bstr, { type: 'binary' });

      // tomo la primera hoja
      const wsname: string = wb.SheetNames[0];
      const ws: XLSX.WorkSheet = wb.Sheets[wsname];

      // convierto a JSON
      const data: any[] = XLSX.utils.sheet_to_json(ws, { header: 1 });

      // la primera fila son los headers → usamos sheet_to_json sin header:1
      const productosExcel: any[] = XLSX.utils.sheet_to_json(ws);

      // mapear cada fila a Producto
      productosExcel.forEach((v: any) => {
        const producto = new Producto(
          v.id,
          v.codigoBarras,
          v.descripcion,
          v.subdescripcion,
          v.precioCosto,
          v.ventaMinorista,
          v.precioMinorista,
          v.ventaMayorista,
          v.precioMayorista,
          v.imagen,
          v.rubro,
          v.subrubro,
          v.marca,
          v.destacado,
          v.oferta,
          v.precioOferta,
          v.precioSinImpuestos,
          v.stockMinimo,
          v.stockSucursales || [],
          v.stockMayorista || 0,
          v.color ?? undefined,          // 🆕 color opcional
          v.variantes ?? undefined       // 🆕 variantes opcionales
        );

        // lógica de checks (igual que formulario)
        if (!producto.ventaMinorista) producto.precioMinorista = 0;
        if (!producto.ventaMayorista) producto.precioMayorista = 0;
        if (!producto.oferta) producto.precioOferta = 0;

        // Guardamos en Firebase
        this.productosService.agregarProducto(producto)
          .then((docRef) => {
            producto.id = docRef.id;
            return this.productosService.actualizarProducto(producto);
          })
          .then(() => console.log('Producto importado:', producto));
      });
    };
    reader.readAsBinaryString(target.files[0]);
  }

  // Fin Carga Excel


  getStockTotal(element: any): number {
    // Array o mapa (estructura vieja)
    return normalizarStock(element?.stockSucursales).reduce((total, s) => total + (s.cantidad || 0), 0);
  }

  abrirIngresoStock(): void {
    this.dialog.open(IngresoStockComponent,{
      width:'900px',
      maxWidth:'95vw'
    });
  }


  private normalizarTexto(texto: string): string {
    return (texto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ');
  }

  private coincideBusqueda(
    texto: any,
    busqueda: string
  ): boolean {

    if (texto === null || texto === undefined || !busqueda) {
      return false;
    }

    const normalizar = (valor: string): string => {

      return valor
        .toString()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
    };

    const textoNormalizado = normalizar(texto);

    const palabras = normalizar(busqueda)
      .split(/\s+/)
      .filter(Boolean);

    // Todas las palabras buscadas deben aparecer
    // dentro del texto, pero no importa el orden.
    return palabras.every(palabra =>
      textoNormalizado.includes(palabra)
    );
  }

  exportarExcelCompleto(): void {

    const productos = this.productos;

    if (!productos || productos.length === 0) {
      this.toastService.toastMessage(
        'No hay productos para exportar',
        'orange',
        2000
      );
      return;
    }

    const datosExcel = productos.map(producto =>
      this.prepararProductoParaExcel(producto)
    );

    this.descargarExcel(datosExcel, 'Listado_Completo_Productos');
  }  

  exportarExcelFiltrado(): void {

  if (!this.hayFiltrosActivos()) {

    this.toastService.toastMessage(
      'No hay una búsqueda o filtro activo',
      'orange',
      2000
    );

    return;
  }

    const productosFiltrados = this.datasourceProductos.filteredData;

    if (!productosFiltrados || productosFiltrados.length === 0) {
      this.toastService.toastMessage(
        'La búsqueda no tiene resultados para exportar',
        'orange',
        2000
      );
      return;
    }

    const datosExcel = productosFiltrados.map(producto =>
      this.prepararProductoParaExcel(producto)
    );

    const nombreFiltro = this.generarNombreFiltroExcel();

    this.descargarExcel(
      datosExcel,
      `Productos_Filtrados_${nombreFiltro}`
    );

  }


  private prepararProductoParaExcel(producto: Producto): any {

    return {
      'Código de barras': producto.codigoBarras ?? '',
      'Descripción': producto.descripcion ?? '',
      'Rubro': producto.rubro ?? '',
      'Subrubro': producto.subrubro ?? '',
      'Marca': producto.marca ?? '',

      'URL de imagen': producto.imagen ?? '',

      'Tipo de variante': this.getTipoProducto(producto),

      'Stock sucursales': this.getStockTotal(producto),

      'Stock mayorista': producto.stockMayorista ?? 0,

      'Stock global':
        this.getStockTotal(producto) +
        (producto.stockMayorista ?? 0),

      // 📉 Para armar el pedido de reposición
      'Stock mínimo': Number(producto.stockMinimo) || 0,
      'Faltan minorista': faltanParaMinimo(producto, 'minorista'),
      'Faltan mayorista': faltanParaMinimo(producto, 'mayorista'),
      'Estado stock': this.textoEstadoStock(producto),

      'Precio minorista': producto.precioMinorista ?? 0,
      'Precio mayorista': producto.precioMayorista ?? 0,

      'Venta minorista': producto.ventaMinorista ? 'Sí' : 'No',
      'Venta mayorista': producto.ventaMayorista ? 'Sí' : 'No',

      'Destacado': producto.destacado ? 'Sí' : 'No',
      'Oferta': producto.oferta ? 'Sí' : 'No',

      'Precio oferta': producto.precioOferta ?? 0,

      'Moneda': producto.moneda ?? 'ARS'
    };
  }

  private descargarExcel(
    datos: any[],
    nombreArchivo: string
  ): void {

    const worksheet: XLSX.WorkSheet =
      XLSX.utils.json_to_sheet(datos);

    // =====================================================
    // 🔗 Convertir URL de imagen en "Ver imagen"
    // =====================================================

    const indiceColumnaImagen =
      Object.keys(datos[0]).indexOf('URL de imagen');

    if (indiceColumnaImagen !== -1) {

      const columnaImagen =
        XLSX.utils.encode_col(indiceColumnaImagen);

      for (let i = 0; i < datos.length; i++) {

        const fila = i + 2;

        const referenciaCelda =
          `${columnaImagen}${fila}`;

        const celda =
          worksheet[referenciaCelda];

        if (celda?.v) {

          const url = celda.v;

          // Texto visible
          celda.v = 'Ver imagen';

          // Tipo texto
          celda.t = 's';

          // Hipervínculo
          celda.l = {
            Target: url,
            Tooltip: 'Abrir imagen'
          };
        }
      }
    }

    const workbook: XLSX.WorkBook =
      XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(
      workbook,
      worksheet,
      'Productos'
    );

    XLSX.writeFile(
      workbook,
      `${nombreArchivo}.xlsx`
    );
  }


  /** Buscador + rubro + subrubro + marca (todos juntos) */
  private configurarFiltro(): void {

    this.datasourceProductos.filterPredicate =
      (producto: Producto, filtro: string): boolean => {

        // ==============================
        // 🔎 BUSCADOR
        // ==============================

        const textoProducto = [

          producto.descripcion,
          (producto as any).nombre,
          producto.codigoBarras,
          nombreColor((producto as any).color),
          producto.rubro,
          producto.subrubro,
          producto.marca,

          (producto as any).modelo,
          (producto as any).color

        ]
        .filter(valor =>
          valor !== null &&
          valor !== undefined &&
          valor !== ''
        )
        .join(' ');


        const coincideTexto =
          !this.filtroActual ||
          this.coincideBusqueda(
            textoProducto,
            this.filtroActual
          );


        // ==============================
        // 🏷️ RUBRO
        // ==============================

        const coincideRubro =
          !this.filtroRubro ||
          this.normalizarTexto(producto.rubro) ===
          this.normalizarTexto(this.filtroRubro);


        // ==============================
        // 📂 SUBRUBRO
        // ==============================

        const coincideSubrubro =
          !this.filtroSubrubro ||
          this.normalizarTexto(producto.subrubro) ===
          this.normalizarTexto(this.filtroSubrubro);


        // ==============================
        // 🏷️ MARCA
        // ==============================

        const coincideMarca =
          !this.filtroMarca ||
          this.normalizarTexto(producto.marca) ===
          this.normalizarTexto(this.filtroMarca);


        // ==============================
        // ✅ RESULTADO FINAL
        // ==============================

        // ==============================
        // 📉 STOCK BAJO
        // ==============================

        const coincideStock =
          !this.soloStockBajo ||
          tieneStockBajo(producto);

        return (
          coincideTexto &&
          coincideRubro &&
          coincideSubrubro &&
          coincideMarca &&
          coincideStock
        );
      };


  }

  aplicarFiltros(): void {

    if (!this.datasourceProductos) {
      return;
    }

    this.configurarFiltro();

    // 🔄 Ejecutamos nuevamente el filtro
    this.datasourceProductos.filter =
      Date.now().toString();


    // 📄 Volver a la primera página
    if (this.paginator) {
      this.paginator.firstPage();
    }
  }

  limpiarFiltros(): void {

    this.filtroActual = '';
    this.filtroRubro = '';
    this.filtroSubrubro = '';
    this.filtroMarca = '';
    this.soloStockBajo = false;

    if (this.datasourceProductos) {
      this.datasourceProductos.filter = '';
    }

    if (this.paginator) {
      this.paginator.firstPage();
    }
  }


  hayFiltrosActivos(): boolean {

    return !!(
      this.filtroActual ||
      this.filtroRubro ||
      this.filtroSubrubro ||
      this.filtroMarca ||
      this.soloStockBajo
    );

  }

  private generarNombreFiltroExcel(): string {

    const filtros: string[] = [];

    if (this.filtroActual) {
      filtros.push(`Busqueda-${this.filtroActual}`);
    }

    if (this.filtroRubro) {
      filtros.push(`Rubro-${this.filtroRubro}`);
    }

    if (this.filtroSubrubro) {
      filtros.push(`Subrubro-${this.filtroSubrubro}`);
    }

    if (this.filtroMarca) {
      filtros.push(`Marca-${this.filtroMarca}`);
    }

    if (this.soloStockBajo) {
      filtros.push('StockBajo');
    }

    return filtros
      .join('_')
      .replace(/[\\/:*?"<>|]/g, '-');
  }

}
