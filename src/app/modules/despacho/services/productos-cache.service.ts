import { Injectable } from '@angular/core';
import { Firestore, collection, getDocs } from '@angular/fire/firestore';
import { openDB } from 'idb';
import { Producto, VarianteProducto } from '../../shop/models/producto.model';
import { buscarProductosFlexible } from 'src/app/shared/utils/busqueda';

@Injectable({
  providedIn: 'root'
})
export class ProductosCacheService {

  private dbPromise: Promise<any>;

  constructor(private firestore: Firestore) {
    this.dbPromise = openDB('productosDB', 1, {
      upgrade(db) {
        db.createObjectStore('productos', { keyPath: 'id' });
      }
    });
  }

  // 🔹 Descargar productos de Firebase y guardarlos en IndexedDB
  async syncProductos() {

    const productosRef = collection(this.firestore, 'productos');
    const snapshot = await getDocs(productosRef);

    const productos = snapshot.docs.map(d => {

      const producto: any = {
        id: d.id,
        ...d.data()
      };

      // ✅ Compatibilidad con estructura vieja
      if (
        producto.stockSucursales &&
        !Array.isArray(producto.stockSucursales)
      ) {
        producto.stockSucursales = Object.keys(producto.stockSucursales).map(key => ({
          sucursalId: key,
          cantidad: producto.stockSucursales[key] || 0
        }));
      }

      return producto;

    });

    const db = await this.dbPromise;

    const tx = db.transaction('productos', 'readwrite');

    // =====================================================
    // 1️⃣ IDs que existen actualmente en Firestore
    // =====================================================

    const idsFirestore = new Set(
      productos.map(p => p.id)
    );

    // =====================================================
    // 2️⃣ Obtener todos los productos actuales de IndexedDB
    // =====================================================

    const productosCache = await tx.store.getAll();

    // =====================================================
    // 3️⃣ Eliminar de IndexedDB los que ya no existen
    //    en Firestore
    // =====================================================

    for (const productoCache of productosCache) {

      if (!idsFirestore.has(productoCache.id)) {

        await tx.store.delete(
          productoCache.id
        );

      }
    }

    // =====================================================
    // 4️⃣ Guardar / actualizar productos actuales
    // =====================================================

    for (const p of productos) {

      await tx.store.put(p);

    }

    // =====================================================
    // 5️⃣ Confirmar transacción
    // =====================================================

    await tx.done;

    return productos;
  }

  // 🔹 Obtener todos los productos desde IndexedDB
  async getProductos() {
    const db = await this.dbPromise;
    return await db.getAll('productos');
  }

  // 🔹 Buscar por código de barras localmente
  //    Sin distinguir mayúsculas/minúsculas ni espacios: hay lectoras que mandan todo en MAYÚSCULA y otras en minúscula.
  //    Si hay uno idéntico se prioriza; si no, el que coincide ignorando mayúsculas.
  async getProductoPorCodigo(codigo: string) {
    const buscado = String(codigo ?? '').trim();
    if (!buscado) return null;
    const productos = await this.getProductos();
    const clave = buscado.toLowerCase();
    return productos.find((p: any) => String(p.codigoBarras ?? '').trim() === buscado)
      || productos.find((p: any) => String(p.codigoBarras ?? '').trim().toLowerCase() === clave)
      || null;
  }

  // 🔹 Buscar localmente: palabras en cualquier orden, sin tildes ni mayúsculas,
  //    en descripción, código, marca, modelo, rubro y color (ver shared/utils/busqueda.ts)
  async buscarProductos(termino: string): Promise<any[]> {
    const productos: any[] = await this.getProductos();
    return buscarProductosFlexible<any>(productos, termino);
  }

  /**
   * Actualiza un producto en la copia local. Se COMBINA con lo que ya había: al editar un producto con
   * variantes llega solo la fila de la variante (código, color, stock), sin descripción, rubro ni padre.
   * Antes esa fila reemplazaba al producto entero en la copia local y, después, buscarlo por código
   * (ej. en Ingreso de stock) traía un producto "vacío" que al guardarse borraba esos datos en la base.
   */
  async actualizarProducto(
    producto: Producto | VarianteProducto
  ): Promise<void> {

    const db = await this.dbPromise;
    const id = (producto as any)?.id;
    if (!id) return;
    const anterior = await db.get('productos', id);

    await db.put(
      'productos',
      { ...(anterior || {}), ...JSON.parse(JSON.stringify(producto)) }
    );
  }

  async eliminarProducto(id: string): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('productos', id);
  }


}