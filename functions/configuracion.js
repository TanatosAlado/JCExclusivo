/**
 * Configuración de las funciones de Firebase.
 *
 * GA_PROPERTY_ID: ID de la PROPIEDAD de Google Analytics (solo números, NO es el G-XXXXXXXXXX).
 * Se ve en Google Analytics → Administrar → Configuración de la propiedad → Detalles de la propiedad.
 * Ejemplo: GA_PROPERTY_ID: '512345678'
 * Después de cambiarlo: firebase deploy --only functions
 */
module.exports = {
  GA_PROPERTY_ID: '562319924',

  /**
   * 💳 Mercado Pago: direcciones de la tienda a las que puede volver el cliente después de pagar.
   * Si se deja vacío, vuelve a la misma dirección desde la que pagó (si es https).
   * Ejemplo: SITIOS_TIENDA: ['https://www.jcexclusivo.com.ar', 'https://storejcexclusivo.web.app']
   */
  SITIOS_TIENDA: []
};
