import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

/**
 * 🔄 Avisa a la grilla de productos que vuelva a mostrar todo (sin filtros).
 * Se usa cuando tocan "Productos" en el navbar estando ya en /productos:
 * como la URL es la misma, Angular no navega y la grilla no se entera sola.
 */
@Injectable({ providedIn: 'root' })
export class ReinicioFiltrosService {
  private sujeto = new Subject<void>();
  readonly reiniciar$ = this.sujeto.asObservable();

  reiniciar(): void { this.sujeto.next(); }
}
