import { Component, HostListener, OnDestroy } from '@angular/core';
import { Producto } from '../../models/producto.model';
import { ProductosService } from '../../services/productos.service';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { ActivatedRoute } from '@angular/router';
import { EquiposService, RUBRO_EQUIPOS } from 'src/app/modules/admin/services/equipos.service';
import { InfoEmpresaService } from 'src/app/shared/services/info-empresa.service';
import { precioEquipoEnPesos, cotizacionEquipos } from 'src/app/shared/utils/equipos-tienda';
import { AnalyticsService } from 'src/app/shared/services/analytics.service';
import { Subscription } from 'rxjs';
import { ReinicioFiltrosService } from 'src/app/shared/services/reinicio-filtros.service';
import { DetalleModalService } from '../../services/detalle-modal.service';
import { ToastService } from 'src/app/shared/services/toast.service';
import { esUniversal, modelosDeProducto, nombreModelo, ordenarModelos } from 'src/app/shared/utils/modelos-iphone';

@Component({
  selector: 'app-grilla-item',
  templateUrl: './grilla-item.component.html',
  styleUrls: ['./grilla-item.component.css']
})
export class GrillaItemComponent implements OnDestroy {

  Math = Math;
  window = window;

  

  productosOriginal: Producto[] = [];
  productosFiltrados: Producto[] = [];

  filtroNombre: string = '';
  filtroRubro: string = '';
  soloDestacados: boolean = false;
  filtroSubrubro: string = '';
  subrubros: string[] = [];
  rubros: string[] = [];
  precioMin: number | null = null;
  precioMax: number | null = null;
  filtroMarca: string = '';
  marcas: string[] = [];

  paginaActual: number = 1;
  itemsPorPagina: number = 10;

  readonly MAX_BOTONES = 5;

  productosPaginados: Producto[] = [];
  public esMayorista: boolean = false;

  scrollActual: number = 0;

  /** 📱 En el celular los filtros arrancan cerrados (se abren con el botón "Filtros") */
  mostrarFiltros = false;

  /** Cuántos filtros hay aplicados (sin contar el buscador) */
  get filtrosActivos(): number {
    return [this.filtroRubro, this.filtroSubrubro, this.filtroMarca, this.soloDestacados].filter(Boolean).length;
  }

  /** Rubro elegido desde la lista (al cambiar de rubro se limpia el subrubro) */
  elegirRubro(rubro: string) {
    if (this.filtroRubro !== rubro) this.filtroSubrubro = '';
    this.filtroRubro = rubro;
    this.filtrarProductos();
  }

  limpiarFiltros() {
    this.filtroRubro = '';
    this.filtroSubrubro = '';
    this.filtroMarca = '';
    this.precioMin = null;
    this.precioMax = null;
    this.soloDestacados = false;
    this.filtrarProductos();
  }
  //public productos: Producto[] = [];

  // =====================================================
  // 📱 "¿Qué iPhone tenés?" (solo minoristas; no se guarda: sirve para buscarle a otro)
  // =====================================================
  modeloIphone = '';
  incluirUniversales = false;
  /** Modelos que aparecen en el catálogo, con cuántos productos tiene cada uno (más nuevos primero) */
  modelosDisponibles: { clave: string; nombre: string; cantidad: number }[] = [];
  private modelosPorProducto = new Map<any, string[]>();

  get nombreModeloIphone(): string {
    return this.modeloIphone ? nombreModelo(this.modeloIphone) : '';
  }

  elegirModeloIphone() {
    this.filtrarProductos();
  }

  quitarModeloIphone() {
    this.modeloIphone = '';
    this.incluirUniversales = false;
    this.filtrarProductos();
  }

  private calcularModelos() {
    this.modelosPorProducto.clear();
    const cuenta = new Map<string, number>();
    for (const p of this.productosOriginal) {
      const ms = modelosDeProducto(p);
      this.modelosPorProducto.set(p, ms);
      if (!p.ventaMinorista) continue;
      ms.forEach(m => cuenta.set(m, (cuenta.get(m) || 0) + 1));
    }
    this.modelosDisponibles = ordenarModelos([...cuenta.keys()])
      .map(clave => ({ clave, nombre: nombreModelo(clave), cantidad: cuenta.get(clave) || 0 }));
    if (this.modeloIphone && !cuenta.has(this.modeloIphone)) this.modeloIphone = '';
  }

  private coincideModelo(p: Producto): boolean {
    if (this.esMayorista || !this.modeloIphone) return true;
    const ms = this.modelosPorProducto.get(p) || [];
    return ms.includes(this.modeloIphone) || (this.incluirUniversales && esUniversal(p, ms));
  }

  /** 📱 Equipos disponibles (se muestran como un rubro más: "Equipos") */
  private equiposTienda: any[] = [];
  private productosSolo: Producto[] = [];
  dolar = 0;

  constructor(
    private analytics: AnalyticsService,
    private productosService: ProductosService,
    private authService: AuthService,
    private route: ActivatedRoute,
    private equiposService: EquiposService,
    private infoEmpresaService: InfoEmpresaService,
    private reinicioFiltros: ReinicioFiltrosService,
    private detalleModal: DetalleModalService,
    private toastService: ToastService
  ) { }

  /** 📱 Link compartido de un equipo (/productos?equipo=<id>): se abre su detalle cuando estén cargados */
  private equipoPendiente: string | null = null;
  private equiposCargados = false;

  private abrirEquipoPendiente() {
    if (!this.equipoPendiente || !this.equiposCargados) return;
    const id = this.equipoPendiente;
    this.equipoPendiente = null;
    const equipo = this.equiposTienda.find(e => e.id === id);
    if (equipo) {
      this.detalleModal.abrirEquipo(equipo, this.esMayorista);
    } else {
      this.toastService.toastMessage('Ese equipo ya no está disponible. Mirá los otros equipos que tenemos.', 'orange', 4000);
    }
  }

  private subs: Subscription[] = [];
  /** La primera lectura de la URL (al entrar) no borra los filtros que se restauran al volver de un producto */
  private primeraLecturaUrl = true;

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  /** Todo el catálogo, sin filtros ni búsqueda (link "Productos" o URL sin rubro) */
  private verTodo() {
    this.filtroNombre = '';
    this.filtroRubro = '';
    this.filtroSubrubro = '';
    this.filtroMarca = '';
    this.precioMin = null;
    this.precioMax = null;
    this.soloDestacados = false;
    this.paginaActual = 1;
    this.filtrarProductos();
    window.scrollTo(0, 0);
  }

  /** Equipo convertido al formato de la grilla (para filtros y búsqueda) */
  private equipoComoProducto(e: any): any {
    return {
      id: e.id,
      esEquipo: true,
      equipo: e,
      descripcion: [e.modelo, e.capacidad, e.color, e.condicion === 'nuevo' ? 'nuevo' : 'usado', e.grado ? 'grado ' + e.grado : '']
        .filter(Boolean).join(' '),
      rubro: RUBRO_EQUIPOS,
      subrubro: '',
      marca: '',
      ventaMinorista: true,
      ventaMayorista: true,
      destacado: false,
      imagen: e.imagen || ''
    };
  }

  /** Productos + equipos (los equipos van al final; con el filtro de rubro "Equipos" se ven solos) */
  private unirCatalogo() {
    this.productosOriginal = [...this.productosSolo, ...this.equiposTienda.map(e => this.equipoComoProducto(e))];
    this.rubros = [...new Set(this.productosOriginal.map(p => p.rubro))];
    this.marcas = [...new Set(this.productosSolo.map(p => p.marca))];
    this.calcularModelos();
  }

  private async cargarEquipos() {
    try {
      this.equiposTienda = await this.equiposService.listarDisponibles();
    } catch (e) {
      console.error('No se pudieron cargar los equipos', e);
      this.equiposTienda = [];
    }
    this.equiposCargados = true;
    this.unirCatalogo();
    this.filtrarProductos(false);
    this.abrirEquipoPendiente();
  }

  ngOnInit(): void {

    this.infoEmpresaService.obtenerInfoGeneral().subscribe(info => {
      this.dolar = cotizacionEquipos(info);   // dólar JC (para filtrar equipos por precio)
    });
    this.cargarEquipos();

    // Rubro que viene en la URL (ej. desde las categorías del inicio: /productos?rubro=Equipos).
    // Si después van a /productos sin rubro (link "Productos" de arriba), se ve todo de nuevo.
    this.subs.push(this.route.queryParams.subscribe(params => {
      const rubro = params['rubro'] || '';
      const primera = this.primeraLecturaUrl;
      this.primeraLecturaUrl = false;
      // Link compartido de un equipo: atrás se ven los equipos y arriba su detalle
      if (params['equipo']) {
        this.equipoPendiente = String(params['equipo']);
        if (!rubro) {
          this.filtroSubrubro = '';
          this.filtroRubro = RUBRO_EQUIPOS;
          this.filtrarProductos();
        }
        this.abrirEquipoPendiente();
        if (!rubro) return;
      }
      if (rubro) {
        if (this.filtroRubro !== rubro) this.filtroSubrubro = '';
        this.filtroRubro = rubro;
        this.filtrarProductos();
      } else if (!primera) {
        this.verTodo();
      }
    }));

    // "Productos" estando ya en /productos (misma URL: Angular no navega)
    this.subs.push(this.reinicioFiltros.reiniciar$.subscribe(() => this.verTodo()));

    const estado = history.state.filtrosRestaurar;

    this.authService.getUsuarioActual().subscribe(cliente => {

      this.esMayorista = cliente?.esMayorista ?? false;

      this.productosService.obtenerProductosAgrupados().subscribe(productos => {

        this.productosSolo = productos;
        this.unirCatalogo();

        // 🔥 restaurar filtros
        if (estado) {

          this.filtroNombre = estado.filtroNombre;
          this.filtroRubro = estado.filtroRubro;
          this.filtroSubrubro = estado.filtroSubrubro;
          this.filtroMarca = estado.filtroMarca;
          this.precioMin = estado.precioMin;
          this.precioMax = estado.precioMax;
          this.soloDestacados = estado.soloDestacados;
          this.paginaActual = estado.paginaActual;
        }

        this.filtrarProductos(false);

        // 🔥 restaurar scroll
        setTimeout(() => {

          if (estado?.scrollY) {
            window.scrollTo(0, estado.scrollY);
          }

        }, 100);

      });

    });

  }
  

  filtrarProductos(resetPagina: boolean = true) {

    // Analytics: qué buscan (se registra cuando dejan de escribir)
    this.analytics.buscar(this.filtroNombre);

    if (this.filtroRubro) {
      this.subrubros = [
        ...new Set(
          this.productosOriginal
            .filter(p => p.rubro === this.filtroRubro)
            .map(p => p.subrubro)
        )
      ];
    } else {
      this.subrubros = [];
      this.filtroSubrubro = '';
    }

    this.productosFiltrados = this.productosOriginal.filter(p => {

      const tipoVentaOk = this.esMayorista ? p.ventaMayorista : p.ventaMinorista;

      const rubroOk = this.filtroRubro ? p.rubro === this.filtroRubro : true;
      const subrubroOk = this.filtroSubrubro ? p.subrubro === this.filtroSubrubro : true;
      const destacadoOk = this.soloDestacados ? p.destacado === true : true;
      const marcaOk = this.filtroMarca ? p.marca === this.filtroMarca : true;
      const nombreOk = this.filtroNombre
      ? this.coincideBusqueda(p.descripcion, this.filtroNombre)
      : true;

      return tipoVentaOk && rubroOk && subrubroOk && destacadoOk && marcaOk && nombreOk
        && this.coincideModelo(p);
    });

    if (resetPagina) {
      this.paginaActual = 1;
    }
   // this.paginaActual = 1; // resetea a la primera página al aplicar filtros
    this.actualizarPaginados();
  }

  actualizarPaginados() {
    const inicio = (this.paginaActual - 1) * this.itemsPorPagina;
    const fin = inicio + this.itemsPorPagina;
    this.productosPaginados = this.productosFiltrados.slice(inicio, fin);
  }

  cambiarPagina(pagina: number) {

    if (pagina < 1 || pagina > this.totalPaginas) {
      return;
    }

    this.paginaActual = pagina;
    this.actualizarPaginados();

    window.scroll({
      top: 0,
      behavior: 'smooth'
    });

  }

  get totalPaginas(): number {
    return Math.ceil(this.productosFiltrados.length / this.itemsPorPagina);
  }


  /** En el celular el paginador muestra menos números (para que entre en un renglón) */
  esMovil = typeof window !== 'undefined' && window.innerWidth < 576;

  @HostListener('window:resize')
  alCambiarTamano() {
    this.esMovil = window.innerWidth < 576;
  }

  get paginas(): (number | string)[] {

    const total = this.totalPaginas;
    // Páginas a cada lado de la actual: 2 en compu, 1 en el celular
    const vecinas = this.esMovil ? 1 : 2;

    if (total <= vecinas * 2 + 3) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }

    const paginas: (number | string)[] = [];

    paginas.push(1);

    let inicio = Math.max(2, this.paginaActual - vecinas);
    let fin = Math.min(total - 1, this.paginaActual + vecinas);

    if (this.paginaActual <= vecinas + 2) {
      fin = vecinas * 2 + 1;
    }

    if (this.paginaActual >= total - (vecinas + 1)) {
      inicio = total - vecinas * 2;
    }

    // Si los "..." taparían una sola página, se muestra el número directamente
    if (inicio === 3) inicio = 2;
    if (fin === total - 2) fin = total - 1;

    if (inicio > 2) {
      paginas.push('...');
    }

    for (let i = inicio; i <= fin; i++) {
      paginas.push(i);
    }

    if (fin < total - 1) {
      paginas.push('...');
    }

    paginas.push(total);

    return paginas;
  }

  private normalizarTexto(texto: string): string {
    return texto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // elimina tildes
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ');
  }  

  private coincideBusqueda(descripcion: string | undefined, busqueda: string): boolean {
    if (!descripcion) {
      return false;
    }

    const texto = this.normalizarTexto(descripcion);
    const palabras = this.normalizarTexto(busqueda).split(' ');

    return palabras.every(palabra => texto.includes(palabra));
  }

}
