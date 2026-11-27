import { Component } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { MatDialogRef } from '@angular/material/dialog';
import { Marquesina } from 'src/app/modules/admin/models/marquesina.model';
import { MarquesinaService } from 'src/app/modules/admin/services/marquesina.service';
import { ToastService } from 'src/app/shared/services/toast.service';

@Component({
  selector: 'app-alta-marquesina',
  templateUrl: './alta-marquesina.component.html',
  styleUrls: ['./alta-marquesina.component.css']
})
export class AltaMarquesinaComponent {

  formAltaMarquesina: FormGroup;
  guardando = false;

  constructor(private marquesinaService: MarquesinaService, private fb: FormBuilder, private dialogRef: MatDialogRef<AltaMarquesinaComponent>,
    private toastService: ToastService) {
    {
      this.formAltaMarquesina = this.fb.group({
        mensaje: ['', Validators.required],
        tipoCliente: ['', Validators.required],
      });
    }
  }

  cancelar() {
    this.dialogRef.close(false);
  }

  /** Guarda, avisa y cierra (antes quedaba abierto y se podía guardar dos veces) */
  async guardar() {
    if (this.formAltaMarquesina.invalid || this.guardando) return;
    this.guardando = true;
    this.dialogRef.disableClose = true;
    try {
      const data = this.formAltaMarquesina.value;
      const marquesina: Marquesina = {
        id: '',
        mensaje: String(data.mensaje || '').trim(),
        tipoCliente: data.tipoCliente
      };
      await this.marquesinaService.agregarMarquesina(marquesina);
      this.toastService.toastMessage('Mensaje agregado a la marquesina', 'green', 2000);
      this.dialogRef.close(true);
    } catch (error) {
      console.error('No se pudo agregar la marquesina', error);
      this.toastService.toastMessage('No se pudo guardar. Probá de nuevo.', 'red', 3000);
      this.guardando = false;
      this.dialogRef.disableClose = false;
    }
  }
}

