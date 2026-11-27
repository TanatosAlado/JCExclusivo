/**
 * 🖨️ Hoja para armar un pedido web (impresora de tickets, 80 mm).
 * Mismo formato que los tickets de Despacho: negro puro, monoespaciada y en negrita, para que
 * la impresora térmica no lo saque grisáceo (antes se imprimía la pantalla, con texto gris
 * oscuro, título en azul y bordes gris claro, todo achicado al ancho del papel).
 */

const esc = (v: any): string => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function htmlImpresionPedido(pedido: any, tienda = 'JC Exclusivo'): string {
  const carrito: any[] = Array.isArray(pedido?.carrito) ? pedido.carrito : [];
  const cliente = [pedido?.nombreCliente || pedido?.user, pedido?.apellidoCliente].filter(Boolean).join(' ').trim();
  const unidades = carrito.reduce((a, i) => a + (Number(i?.cantidad) || 0), 0);

  const renglones = carrito.map(i => {
    const detalle = [i?.modelo, i?.color && !/^#/.test(String(i.color)) ? i.color : ''].filter(Boolean).join(' · ');
    return `<tr>
      <td class="box">☐</td>
      <td><div class="nombre">${esc(i?.nombre || i?.descripcion || 'Producto')}</div>${detalle ? `<div class="det">${esc(detalle)}</div>` : ''}</td>
      <td class="cant">x${esc(Number(i?.cantidad) || 1)}</td>
    </tr>`;
  }).join('');

  return `<html>
<head>
  <meta charset="utf-8">
  <title>Pedido #${esc(pedido?.nroPedido ?? '')}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { color: #000 !important; }
    body { width: 80mm; margin: 0; padding: 5px; font-family: monospace; font-size: 13px; font-weight: bold;
           -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    h2 { text-align: center; margin: 4px 0; font-size: 18px; }
    .tienda { text-align: center; font-size: 13px; margin-bottom: 2px; }
    p { margin: 2px 0; }
    .titulo-bloque { text-align: center; border-top: 2px solid #000; border-bottom: 2px solid #000; padding: 3px 0; margin: 8px 0 4px; }
    table { width: 100%; border-collapse: collapse; font: inherit; font-size: 13px; font-weight: bold; }
    td { padding: 5px 2px; border-bottom: 1px dashed #000; vertical-align: top; }
    .box { width: 18px; font-size: 16px; }
    .cant { text-align: right; white-space: nowrap; font-size: 15px; }
    .det { font-size: 12px; }
    .total { text-align: right; margin-top: 8px; font-size: 14px; }
  </style>
</head>
<body>
  <div class="tienda">${esc(tienda)}</div>
  <h2>Pedido #${esc(pedido?.nroPedido ?? '?')}</h2>
  ${cliente ? `<p>Cliente: ${esc(cliente)}</p>` : ''}
  ${pedido?.telefono ? `<p>Tel: ${esc(pedido.telefono)}</p>` : ''}
  ${pedido?.fecha ? `<p>Fecha: ${esc(pedido.fecha)}</p>` : ''}
  ${pedido?.entrega ? `<p>Entrega: ${esc(pedido.entrega)}</p>` : ''}
  <div class="titulo-bloque">PARA ARMAR</div>
  <table>${renglones}</table>
  <div class="total">${carrito.length} artículo${carrito.length === 1 ? '' : 's'} · ${unidades} unidad${unidades === 1 ? '' : 'es'}</div>
</body>
</html>`;
}
