import { Component, OnInit } from '@angular/core';
import Swal from 'sweetalert2';
import { SaldosFavorService } from 'src/app/modules/despacho/services/saldos-favor.service';
import {
  SaldoFavor, TipoSaldoFavor, EstadoSaldoFavor, etiquetaSaldo, nombreEstadoSaldo, nombreTipoSaldo, usosVigentes
} from 'src/app/modules/despacho/services/saldos-favor';
import { BuscadorClientesService } from 'src/app/shared/services/buscador-clientes.service';

/**
 * 💚 Gestiones → Señas y notas de crédito (consulta).
 * Se cobran, se usan y se cancelan desde Despacho; acá se ven todas con su historia.
 */
@Component({
  selector: 'app-saldos-favor',
  templateUrl: './saldos-favor.component.html',
  styleUrls: ['./saldos-favor.component.css']
})
export class SaldosFavorComponent implements OnInit {

  lista: SaldoFavor[] = [];
  cargando = false;
  error = '';
  filtro = '';
  filtroTipo: TipoSaldoFavor | 'todos' = 'todos';
  filtroEstado: EstadoSaldoFavor | 'todos' = 'vigente';
  abierta: string | null = null;

  readonly etiquetaSaldo = etiquetaSaldo;
  readonly nombreEstadoSaldo = nombreEstadoSaldo;
  readonly nombreTipoSaldo = nombreTipoSaldo;
  readonly usosVigentes = usosVigentes;

  constructor(private saldos: SaldosFavorService) { }

  ngOnInit(): void {
    this.cargar();
  }

  async cargar() {
    this.cargando = true;
    this.error = '';
    try {
      this.lista = await this.saldos.listar();
    } catch (e: any) {
      console.error('Error cargando señas / notas de crédito:', e);
      this.error = 'No se pudieron cargar. ' + (e?.message || '');
    } finally {
      this.cargando = false;
    }
  }

  get visibles(): SaldoFavor[] {
    const palabras = BuscadorClientesService.normalizar(this.filtro).split(' ').filter(Boolean);
    return this.lista
      .filter(s => this.filtroTipo === 'todos' || s.tipo === this.filtroTipo)
      .filter(s => this.filtroEstado === 'todos' || s.estado === this.filtroEstado)
      .filter(s => {
        if (!palabras.length) return true;
        const texto = BuscadorClientesService.normalizar(`${s.numero} ${String(s.numero).padStart(6, '0')} ${s.cliente?.nombre} ${s.cliente?.dni ?? ''} ${s.detalle}`);
        return palabras.every(p => texto.includes(p));
      });
  }

  /** Total a favor de los clientes (saldo de las vigentes) */
  get totalVigente(): number {
    return Math.round(this.lista.filter(s => s.estado === 'vigente').reduce((a, s) => a + (Number(s.saldo) || 0), 0) * 100) / 100;
  }

  cantidad(tipo: TipoSaldoFavor): number {
    return this.lista.filter(s => s.estado === 'vigente' && s.tipo === tipo).length;
  }

  ticket(n: any): string {
    return n ? String(n).padStart(8, '0') : 'S/N';
  }

  alternar(s: SaldoFavor) {
    this.abierta = this.abierta === s.id ? null : s.id;
  }

  ayuda() {
    Swal.fire({
      title: 'Señas y notas de crédito',
      html: `<div style="text-align:left;font-size:14px">
        <p><strong>Seña:</strong> el cliente paga por adelantado un equipo. Entra a la caja el día que se cobra.
        Si el equipo está en stock (nuevo o usado), una unidad queda <strong>reservada</strong> (no se ve en la tienda ni se puede vender) hasta que se use o se cancele. Si es a pedido, se anota qué equipo es.</p>
        <p><strong>Nota de crédito:</strong> diferencia de un plan canje que le quedó a favor a un cliente minorista. No es plata de la caja.</p>
        <p>Las dos se usan en Despacho, al cobrarle al cliente, y se pueden usar en partes. No vencen.
        La seña se cancela desde Despacho → Señas (se le devuelve la plata o queda para el negocio).</p></div>`,
      icon: 'info'
    });
  }
}
