/**
 * 📱 Modales y teclado en pantalla (iPad / iPhone).
 *
 * En Safari de iOS el teclado NO achica la página: se pone encima. Los modales siguen midiendo el
 * alto de la pantalla entera, y la fila de botones (Guardar / Cancelar) queda tapada por el teclado
 * (y a veces, al cerrarlo, Safari deja la vista corrida).
 *
 * Solución: se mira la parte de la pantalla que de verdad se ve (visualViewport) y los modales con
 * la clase `dialogo-teclado` se ajustan a ese espacio. El formulario hace scroll adentro y los
 * botones quedan siempre a la vista (ver estilos en styles.css).
 * En computadoras no cambia nada (el visualViewport coincide con la pantalla).
 */

export const CLASE_DIALOGO_TECLADO = 'dialogo-teclado';

let instalado = false;
let pendiente = false;

function aplicar(): void {
  pendiente = false;
  const vv = window.visualViewport;
  if (!vv) return;
  const alto = Math.round(vv.height);
  // Con el teclado abierto se ve bastante menos que la ventana
  const tecladoAbierto = window.innerHeight - alto > 120;
  document.querySelectorAll<HTMLElement>(`.cdk-overlay-pane.${CLASE_DIALOGO_TECLADO}`).forEach(pane => {
    const wrapper = pane.parentElement;
    if (wrapper) {
      wrapper.style.top = `${Math.round(vv.offsetTop)}px`;
      wrapper.style.height = `${alto}px`;
    }
    pane.style.maxHeight = `${Math.max(240, alto - 16)}px`;
    pane.classList.toggle('teclado-abierto', tecladoAbierto);
  });
}

function programar(): void {
  if (pendiente) return;
  pendiente = true;
  requestAnimationFrame(aplicar);
}

/** Llamar al abrir un modal con la clase `dialogo-teclado` (instala la escucha una sola vez) */
export function ajustarDialogosAlTeclado(): void {
  if (typeof window === 'undefined' || !window.visualViewport) return;
  if (!instalado) {
    instalado = true;
    window.visualViewport.addEventListener('resize', programar);
    window.visualViewport.addEventListener('scroll', programar);
  }
  setTimeout(programar, 0);
}
