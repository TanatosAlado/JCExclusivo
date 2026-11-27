import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavbarComponent } from './components/navbar/navbar.component';
import { FooterComponent } from './components/footer/footer.component';
import { DashboardComponent } from './components/dashboard/dashboard.component';
import { MatIconModule } from '@angular/material/icon';
import { MatDialogModule } from '@angular/material/dialog';
import { RouterModule } from '@angular/router';
import { MatGridListModule } from '@angular/material/grid-list';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button'; 
import { MatTableModule } from '@angular/material/table';
import { MatPaginatorModule } from '@angular/material/paginator';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatDividerModule } from '@angular/material/divider';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatBadgeModule } from '@angular/material/badge';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { CarritoComponent } from './components/carrito/carrito.component';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { ConfirmDialogComponent } from './components/confirm-dialog/confirm-dialog.component';
import { WhatsappComponent } from './components/whatsapp/whatsapp.component';
import { QRCodeModule } from 'angularx-qrcode';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { MAT_DATE_LOCALE } from '@angular/material/core';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { MatSelectModule } from '@angular/material/select';
import { MatListModule } from '@angular/material/list';
import { EstiloMarquesinaComponent } from './components/estilo-marquesina/estilo-marquesina.component';
import { CardCategoriasComponent } from './components/card-categorias/card-categorias.component';
import { TasarEquipoComponent } from './components/tasar-equipo/tasar-equipo.component';
import { CotizaUsadoComponent } from './components/cotiza-usado/cotiza-usado.component';
import { CotizarReparacionComponent } from './components/cotizar-reparacion/cotizar-reparacion.component';
import { AvisameStockComponent } from './components/avisame-stock/avisame-stock.component';
import { InvitacionRegistroComponent } from './components/invitacion-registro/invitacion-registro.component';
import { DeslizarDirective } from './directives/deslizar.directive';
import { MiniaturaDirective } from './directives/miniatura.directive';
import { CotizaReparacionComponent } from './components/cotiza-reparacion/cotiza-reparacion.component';
import { ServicioTecnicoComponent } from './components/servicio-tecnico/servicio-tecnico.component';
import { CampanaAvisosComponent } from './components/campana-avisos/campana-avisos.component';
import { PedidoPagoComponent } from './components/pedido-pago/pedido-pago.component';




import { AlertasStockComponent } from './components/alertas-stock/alertas-stock.component';
@NgModule({
  declarations: [
    AlertasStockComponent,
    NavbarComponent,
    FooterComponent,
    DashboardComponent,
    CarritoComponent,
    ConfirmDialogComponent,
    WhatsappComponent,
    EstiloMarquesinaComponent,
    CardCategoriasComponent,
    TasarEquipoComponent,
    CotizaUsadoComponent,
    AvisameStockComponent,
    InvitacionRegistroComponent,
    DeslizarDirective, MiniaturaDirective,
    CotizarReparacionComponent,
    CotizaReparacionComponent,
    ServicioTecnicoComponent,
    CampanaAvisosComponent,
    PedidoPagoComponent
  ],
  imports: [
    CommonModule,
    MatIconModule,
    MatDialogModule,
    RouterModule,
    MatGridListModule,
    MatCardModule,
    MatButtonModule,
    MatTableModule,
    MatPaginatorModule,
    ReactiveFormsModule,
    FormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatCheckboxModule,
    MatSlideToggleModule,
    MatDividerModule,
    MatSnackBarModule,
    MatTooltipModule,
    MatBadgeModule,
    MatAutocompleteModule,
    MatButtonToggleModule,
    QRCodeModule,
    MatProgressSpinnerModule,
    MatDatepickerModule,
    MatNativeDateModule,
    BrowserAnimationsModule,
    MatSelectModule,
    MatListModule,
    
   
    
  ],
  exports: [
    AlertasStockComponent,
    NavbarComponent,
    FooterComponent,
    DashboardComponent,
    MatIconModule,
    MatDialogModule,
    RouterModule,
    MatGridListModule,
    MatCardModule,
    MatButtonModule,
    MatTableModule,
    MatPaginatorModule,
    ReactiveFormsModule,
    FormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatCheckboxModule,
    MatSlideToggleModule,
    MatDividerModule,
    MatSnackBarModule,
    MatTooltipModule,
    MatBadgeModule,
    MatAutocompleteModule,
    MatButtonToggleModule,
    WhatsappComponent,
    QRCodeModule,
    MatProgressSpinnerModule,
    MatDatepickerModule,
    MatNativeDateModule,
    BrowserAnimationsModule,
    MatSelectModule,
    MatListModule,
    EstiloMarquesinaComponent,
    CardCategoriasComponent,
    TasarEquipoComponent,
    CotizarReparacionComponent,
    InvitacionRegistroComponent,
    DeslizarDirective, MiniaturaDirective
    
 ],
  providers: [
      { provide: MAT_DATE_LOCALE, useValue: 'es-AR' } 
  ]
})
export class SharedModule { }
