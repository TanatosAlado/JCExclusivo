import { Component, Inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Marquesina } from 'src/app/modules/admin/models/marquesina.model';
import { ToastService } from 'src/app/shared/services/toast.service';
import { MarquesinaService } from 'src/app/modules/admin/services/marquesina.service';

@Component({
  selector: 'app-editar-marquesina',
  templateUrl: './editar-marquesina.component.html',
  styleUrls: ['./editar-marquesina.component.css']
})
export class EditarMarquesinaComponent {

  formMarquesina: FormGroup;
  guardando = false;

  constructor(
    private fb: FormBuilder,
    private dialogRef: MatDialogRef<EditarMarquesinaComponent>, @Inject(MAT_DIALOG_DATA) public marq: Marquesina, private toastService: ToastService,
    private marquesinaService: MarquesinaService) {
    this.formMarquesina = this.fb.group({
      mensaje: [marq.mensaje, Validators.required],
      tipoCliente: [marq.tipoCliente, Validators.required],
    })
  }

 async onSubmit() {
    if (this.formMarquesina.invalid || this.guardando) return;
    const data = this.formMarquesina.value;
    const actualizado: Marquesina = {
      ...this.marq,
      mensaje: String(data.mensaje || '').trim(),
      tipoCliente: data.tipoCliente,
    };
    // Guarda acá (con aviso si falla) y recién después se cierra: la lista se recarga al cerrar
    this.guardando = true;
    this.dialogRef.disableClose = true;
    try {
      await this.marquesinaService.actualizarMarquesina(actualizado);
      this.toastService.toastMessage('Marquesina actualizada con éxito', 'green', 2000);
      this.dialogRef.close(true);
    } catch (e) {
      console.error('No se pudo actualizar la marquesina', e);
      this.toastService.toastMessage('No se pudo guardar. Probá de nuevo.', 'red', 3000);
      this.guardando = false;
      this.dialogRef.disableClose = false;
    }

  }
}
