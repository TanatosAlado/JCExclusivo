import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

/**
 * 🌙 Modo oscuro de la tienda.
 * Cada cliente lo elige con el botón del navbar y queda guardado en su navegador.
 * Solo se aplica en la tienda: en Gestiones y Despacho se ve siempre claro.
 */
const CLAVE = 'temaTienda';

@Injectable({ providedIn: 'root' })
export class TemaService {
  private oscuroSubject = new BehaviorSubject<boolean>(TemaService.leer());
  readonly oscuro$ = this.oscuroSubject.asObservable();
  private enTienda = true;

  constructor() { this.aplicar(); }

  get oscuro(): boolean { return this.oscuroSubject.value; }

  alternar(): void {
    const nuevo = !this.oscuro;
    try { localStorage.setItem(CLAVE, nuevo ? 'oscuro' : 'claro'); } catch { }
    this.oscuroSubject.next(nuevo);
    this.aplicar();
  }

  /** Lo llama AppComponent al cambiar de ruta (false en Gestiones / Despacho) */
  setEnTienda(enTienda: boolean): void {
    this.enTienda = enTienda;
    this.aplicar();
  }

  private aplicar(): void {
    try {
      document.documentElement.classList.toggle('tema-oscuro', this.oscuro && this.enTienda);
    } catch { }
  }

  private static leer(): boolean {
    try { return localStorage.getItem(CLAVE) === 'oscuro'; } catch { return false; }
  }
}
