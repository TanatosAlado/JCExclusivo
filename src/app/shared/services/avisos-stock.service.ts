import { Injectable } from '@angular/core';
import { Firestore, addDoc, collection, doc, getDoc, getDocs, query, updateDoc, where } from '@angular/fire/firestore';
import { AuditoriaService } from './auditoria.service';
import { AvisoStock } from '../utils/avisos-stock';

/**
 * 🔔 "Avisame cuando esté disponible".
 *  - AvisosStock/{id}: lo crea cualquiera (cliente o invitado) desde la tienda.
 *  - Lo ven y lo marcan los que tienen permiso Pedidos (el aviso al cliente es manual, por WhatsApp).
 */
@Injectable({ providedIn: 'root' })
export class AvisosStockService {

  constructor(private firestore: Firestore, private auditoria: AuditoriaService) { }

  async anotar(aviso: AvisoStock): Promise<void> {
    const { id, ...datos } = aviso as any;
    await addDoc(collection(this.firestore, 'AvisosStock'), datos);
  }

  /** Pedidos de aviso (por defecto, los pendientes) */
  async listar(estado: 'pendiente' | 'avisado' = 'pendiente'): Promise<AvisoStock[]> {
    const snap = await getDocs(query(collection(this.firestore, 'AvisosStock'), where('estado', '==', estado)));
    return snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }) as AvisoStock)
      .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  }

  /** Stock actual de los documentos de 'productos' (los que no existen vienen null) */
  async productos(ids: string[]): Promise<Map<string, any>> {
    const unicos = [...new Set((ids || []).filter(Boolean))];
    const snaps = await Promise.all(unicos.map(id => getDoc(doc(this.firestore, 'productos', id)).catch(() => null)));
    const out = new Map<string, any>();
    snaps.forEach((s, i) => out.set(unicos[i], s && s.exists() ? s.data() : null));
    return out;
  }

  async marcar(avisos: AvisoStock[], estado: 'avisado' | 'cancelado'): Promise<void> {
    const usuario = this.auditoria.getUsuarioActual();
    const ahora = new Date().toISOString();
    await Promise.all(avisos.filter(a => a.id).map(a => updateDoc(doc(this.firestore, 'AvisosStock', a.id as string), {
      estado, avisadoEn: ahora, avisadoPor: usuario || null
    })));
    if (avisos.length) {
      const a = avisos[0];
      this.auditoria.registrar({
        accion: 'modificar', entidad: 'AvisosStock', entidadId: a.productoId,
        descripcion: `${estado === 'avisado' ? 'Avisó' : 'Descartó'} ${avisos.length} pedido(s) de aviso de stock de "${a.producto}${a.variante ? ' (' + a.variante + ')' : ''}"`
      });
    }
  }
}
