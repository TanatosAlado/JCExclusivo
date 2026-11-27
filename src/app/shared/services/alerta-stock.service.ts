import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subscription } from 'rxjs';
import { PermisosService } from 'src/app/core/permisos.service';
import { ProductosService } from 'src/app/modules/shop/services/productos.service';
import { AlertaStock, FotoStock, detectarAlertas, fotoStock, tieneStockBajo } from '../utils/stock-bajo';

/** Aviso en pantalla (con su momento, para que se cierre solo) */
export interface AlertaStockVisible extends AlertaStock {
  clave: number;
}

/** Cuánto queda el aviso en pantalla si nadie lo cierra */
const DURACION_MS = 15000;
/** Avisos a la vista a la vez (los demás se resumen) */
const MAX_VISIBLES = 4;

/**
 * 🔔 Avisos de stock bajo (en vivo, NO se guardan).
 *
 * Mientras alguien con permiso de "Productos" está en Gestiones o en Despacho, se escuchan los productos
 * y, cuando el stock minorista o el mayorista de uno queda en el mínimo (por una venta, por usarlo en el taller,
 * por un ajuste…), aparece
 * un aviso abajo a la derecha. El control real se hace en Gestiones → Productos → "Stock bajo".
 * También da la cantidad de productos con stock bajo (número en la tarjeta de Productos).
 */
@Injectable({ providedIn: 'root' })
export class AlertaStockService implements OnDestroy {
  private alertasSubject = new BehaviorSubject<AlertaStockVisible[]>([]);
  readonly alertas$ = this.alertasSubject.asObservable();

  private cantidadSubject = new BehaviorSubject<number | null>(null);
  /** Productos con stock bajo ahora (null = todavía no se sabe) */
  readonly cantidadBajo$ = this.cantidadSubject.asObservable();

  /** Avisos que no entran en pantalla */
  private ocultasSubject = new BehaviorSubject<number>(0);
  readonly ocultas$ = this.ocultasSubject.asObservable();

  private sub: Subscription | null = null;
  private foto: FotoStock | null = null;
  private enGestion = false;
  private intento = 0;
  private clave = 0;
  private timers = new Map<number, any>();

  constructor(
    private productosService: ProductosService,
    private permisos: PermisosService,
    private zone: NgZone
  ) { }

  /** AppComponent avisa en cada cambio de página si está en Gestiones / Despacho */
  async setEnGestion(enGestion: boolean): Promise<void> {
    if (enGestion === this.enGestion) return;
    this.enGestion = enGestion;
    if (!enGestion) {
      this.detener();
      return;
    }
    const intento = ++this.intento;
    const puede = await this.permisos.tienePermiso('productos').catch(() => false);
    // Mientras se verificaba el permiso puede haber salido de Gestiones
    if (!puede || intento !== this.intento || !this.enGestion || this.sub) return;

    this.sub = this.productosService.obtenerProductos().subscribe({
      next: productos => this.alLeer(productos),
      error: err => console.warn('Avisos de stock: no se pudieron leer los productos', err)
    });
  }

  private alLeer(productos: any[]): void {
    this.cantidadSubject.next((productos || []).filter(tieneStockBajo).length);
    if (!this.foto) {
      this.foto = fotoStock(productos);   // primera lectura: es la base, no avisa
      return;
    }
    const { alertas, foto } = detectarAlertas(this.foto, productos);
    this.foto = foto;
    alertas.forEach(a => this.mostrar(a));
  }

  private mostrar(a: AlertaStock): void {
    const clave = ++this.clave;
    // Si ya había un aviso del mismo producto y canal, se reemplaza por el nuevo
    const anteriores = this.alertasSubject.value.filter(x => {
      if (x.id !== a.id || x.canal !== a.canal) return true;
      this.limpiarTimer(x.clave);
      return false;
    });
    const lista = [{ ...a, clave }, ...anteriores];
    // Los que no entran se cuentan como "y N más"
    lista.slice(MAX_VISIBLES).forEach(x => this.limpiarTimer(x.clave));
    this.ocultasSubject.next(this.ocultasSubject.value + Math.max(0, lista.length - MAX_VISIBLES));
    this.alertasSubject.next(lista.slice(0, MAX_VISIBLES));
    this.zone.runOutsideAngular(() => {
      this.timers.set(clave, setTimeout(() => this.zone.run(() => this.cerrar(clave)), DURACION_MS));
    });
  }

  cerrar(clave: number): void {
    this.limpiarTimer(clave);
    const lista = this.alertasSubject.value.filter(x => x.clave !== clave);
    this.alertasSubject.next(lista);
    if (!lista.length) this.ocultasSubject.next(0);
  }

  cerrarTodas(): void {
    this.timers.forEach(t => clearTimeout(t));
    this.timers.clear();
    this.alertasSubject.next([]);
    this.ocultasSubject.next(0);
  }

  private limpiarTimer(clave: number): void {
    const t = this.timers.get(clave);
    if (t) clearTimeout(t);
    this.timers.delete(clave);
  }

  private detener(): void {
    this.intento++;
    this.sub?.unsubscribe();
    this.sub = null;
    this.foto = null;
    this.cerrarTodas();
  }

  ngOnDestroy(): void {
    this.detener();
  }
}
