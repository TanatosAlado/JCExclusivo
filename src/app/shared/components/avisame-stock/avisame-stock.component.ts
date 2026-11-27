import { Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { GeneralService } from '../../services/general.service';
import { AvisosStockService } from '../../services/avisos-stock.service';
import { armarAvisoStock } from '../../utils/avisos-stock';
import { LoginComponent } from 'src/app/modules/auth/views/login/login.component';

export interface DatosAvisameStock {
  productoId: string;
  varianteId?: string | null;
  idsStock: string[];
  producto: string;
  variante?: string | null;
  esMayorista?: boolean;
}

/**
 * 🔔 "Avisame cuando esté disponible": el cliente deja su WhatsApp para un producto sin stock.
 * A los invitados se los invita a registrarse (puntos, Mi cuenta, compra más rápida).
 */
@Component({
  selector: 'app-avisame-stock',
  templateUrl: './avisame-stock.component.html',
  styleUrls: ['./avisame-stock.component.css']
})
export class AvisameStockComponent {

  nombre = '';
  whatsapp = '';
  error: string | null = null;
  enviando = false;
  listo = false;
  cliente: any = null;

  constructor(
    @Inject(MAT_DIALOG_DATA) public datos: DatosAvisameStock,
    private dialogRef: MatDialogRef<AvisameStockComponent>,
    private dialog: MatDialog,
    private general: GeneralService,
    private avisos: AvisosStockService
  ) {
    this.cargarCliente(this.general.getClienteActual());
  }

  get registrado(): boolean {
    return !!this.cliente && this.cliente.id && this.cliente.id !== 'invitado';
  }

  private cargarCliente(c: any) {
    this.cliente = c && c.id && c.id !== 'invitado' ? c : null;
    if (this.cliente) {
      this.nombre = [this.cliente.nombre, this.cliente.apellido].filter(Boolean).join(' ').trim() || this.nombre;
      this.whatsapp = this.whatsapp || String(this.cliente.telefono || '');
    }
  }

  /** Abre el ingreso / registro; si vuelve logueado, se completan sus datos */
  crearCuenta() {
    const ref = this.dialog.open(LoginComponent, {
      width: '400px',
      disableClose: true,
      backdropClass: 'custom-backdrop',
      panelClass: 'custom-dialog'
    });
    ref.afterClosed().subscribe((cliente: any) => {
      if (cliente) {
        this.general.setCliente(cliente);
        try { localStorage.setItem('cliente', JSON.stringify(cliente)); } catch { }
        this.cargarCliente(cliente);
      }
    });
  }

  async enviar() {
    if (this.enviando) return;
    this.error = null;
    const r = armarAvisoStock({
      productoId: this.datos.productoId,
      varianteId: this.datos.varianteId,
      idsStock: this.datos.idsStock,
      producto: this.datos.producto,
      variante: this.datos.variante,
      cliente: this.cliente,
      nombre: this.nombre,
      whatsapp: this.whatsapp,
      esMayorista: this.datos.esMayorista
    });
    if (!r.aviso) { this.error = r.error; return; }
    this.enviando = true;
    try {
      await this.avisos.anotar(r.aviso);
      this.listo = true;
    } catch (e) {
      console.error('No se pudo guardar el aviso de stock', e);
      this.error = 'No se pudo guardar. Probá de nuevo en un rato.';
    } finally {
      this.enviando = false;
    }
  }

  cerrar() {
    this.dialogRef.close(this.listo);
  }
}
