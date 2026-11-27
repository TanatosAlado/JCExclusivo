import { Component, OnDestroy, OnInit } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { GeneralService } from '../../services/general.service';
import { CarritoService } from '../../services/carrito.service';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { LoginComponent } from 'src/app/modules/auth/views/login/login.component';
import { Cliente } from 'src/app/modules/auth/models/cliente.model';

/**
 * 🎁 Invitación a registrarse.
 * A un visitante sin sesión (o que entró como invitado), después de un rato navegando la tienda,
 * se le muestra una tarjetita con los beneficios de tener cuenta.
 *  - Una vez por visita, y si la cierra no vuelve a aparecer por unos días.
 *  - No interrumpe: no sale en el checkout, Gestiones, Despacho ni con un modal abierto (espera a que se cierre).
 */
@Component({
  selector: 'app-invitacion-registro',
  templateUrl: './invitacion-registro.component.html',
  styleUrls: ['./invitacion-registro.component.css']
})
export class InvitacionRegistroComponent implements OnInit, OnDestroy {

  /** Cuánto navega antes de ver la invitación */
  static readonly DEMORA_MS = 40000;
  /** Si la cierra, no se muestra de nuevo por estos días */
  static readonly REPOSO_DIAS = 7;
  private static readonly CLAVE_REPOSO = 'invitacionRegistroHasta';
  private static readonly CLAVE_SESION = 'invitacionRegistroVista';
  private static readonly RUTAS_SIN_INVITACION = ['/gestiones', '/despacho', '/checkout', '/pedido', '/consulta', '/mi-cuenta'];

  visible = false;
  private sinSesion = false;
  private timer: any = null;
  private reintento: any = null;
  private subs: Subscription[] = [];

  constructor(
    private general: GeneralService,
    private auth: AuthService,
    private carrito: CarritoService,
    private dialog: MatDialog,
    private router: Router
  ) { }

  ngOnInit(): void {
    this.subs.push(this.general.getCliente().subscribe((c: any) => {
      this.sinSesion = !c || !c.id || c.id === 'invitado';
      if (!this.sinSesion) { this.visible = false; this.cancelar(); return; }
      this.programar();
    }));
    // Si navega a una pantalla donde no corresponde, se oculta (y se reintenta después)
    this.subs.push(this.router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(() => {
      if (this.visible && !this.rutaPermitida()) this.visible = false;
    }));
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    this.cancelar();
  }

  private cancelar() {
    clearTimeout(this.timer);
    clearTimeout(this.reintento);
    this.timer = this.reintento = null;
  }

  private programar() {
    if (this.timer || this.yaVista() || this.enReposo()) return;
    this.timer = setTimeout(() => this.intentarMostrar(), InvitacionRegistroComponent.DEMORA_MS);
  }

  /** Muestra si se puede; si hay un modal abierto o está en una pantalla de compra, reintenta en un rato */
  private intentarMostrar() {
    if (!this.sinSesion || this.yaVista() || this.enReposo()) return;
    if (this.dialog.openDialogs.length || !this.rutaPermitida()) {
      this.reintento = setTimeout(() => this.intentarMostrar(), 15000);
      return;
    }
    this.visible = true;
    this.guardar(InvitacionRegistroComponent.CLAVE_SESION, '1', sessionStorage);
  }

  private rutaPermitida(): boolean {
    const ruta = (this.router.url || '').split('?')[0];
    return !InvitacionRegistroComponent.RUTAS_SIN_INVITACION.some(r => ruta.startsWith(r));
  }

  private yaVista(): boolean {
    return this.leer(InvitacionRegistroComponent.CLAVE_SESION, sessionStorage) === '1';
  }

  private enReposo(): boolean {
    const hasta = Number(this.leer(InvitacionRegistroComponent.CLAVE_REPOSO, localStorage)) || 0;
    return hasta > Date.now();
  }

  // ---------- Acciones ----------

  crearCuenta() {
    this.visible = false;
    this.auth.openRegistroModal().subscribe();
  }

  ingresar() {
    this.visible = false;
    const ref = this.dialog.open(LoginComponent, {
      width: '400px',
      disableClose: true,
      backdropClass: 'custom-backdrop',
      panelClass: 'custom-dialog'
    });
    ref.afterClosed().subscribe((cliente: Cliente) => {
      if (!cliente) return;
      this.general.setCliente(cliente);
      this.guardar('cliente', JSON.stringify(cliente), localStorage);
      try { this.carrito.actualizarCantidadProductos(cliente); } catch { }
    });
  }

  /** "Ahora no": no se vuelve a mostrar por unos días */
  cerrar() {
    this.visible = false;
    const hasta = Date.now() + InvitacionRegistroComponent.REPOSO_DIAS * 24 * 60 * 60 * 1000;
    this.guardar(InvitacionRegistroComponent.CLAVE_REPOSO, String(hasta), localStorage);
  }

  // ---------- Almacenamiento del navegador (puede no estar disponible) ----------

  private leer(clave: string, donde: Storage): string | null {
    try { return donde.getItem(clave); } catch { return null; }
  }

  private guardar(clave: string, valor: string, donde: Storage) {
    try { donde.setItem(clave, valor); } catch { }
  }
}
