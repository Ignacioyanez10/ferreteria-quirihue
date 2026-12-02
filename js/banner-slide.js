// ===== Diapositiva del banner principal =====
// Arma una diapositiva con foto de fondo (.slide--foto) a partir de los datos guardados en el panel.
// La usan la web (js/banner.js) y la vista previa del panel (gestion-fq/panel.js), así la
// vista previa es exactamente igual a lo que se publica.

// Destinos permitidos para el botón (deben coincidir con firestore.rules)
export const ENLACES = {
  catalogo: { texto: 'Nuestro catálogo', href: '#catalogo' },
  promociones: { texto: 'Promociones', href: '#promociones' },
  sucursales: { texto: 'Sucursales', href: '#sucursales' },
  contacto: { texto: 'Formulario de contacto', href: '#contacto' },
  whatsapp: { texto: 'WhatsApp', href: 'https://wa.me/56962044623?text=Hola%20Buenos%20dias%2C%20necesito%20ayuda%20con%20una%20cotizaci%C3%B3n.' }
};

// Encuadre de la foto cuando no cabe completa (se recorta para llenar el banner)
export const POSICIONES = {
  center: 'Centro',
  top: 'Arriba',
  bottom: 'Abajo'
};

export function crearSlideBanner(datos, doc = document) {
  const el = (tag, clase, texto) => {
    const n = doc.createElement(tag);
    if (clase) n.className = clase;
    if (texto) n.textContent = texto;
    return n;
  };

  const slide = el('div', 'slide slide--foto');
  slide.setAttribute('data-banner', '');
  if (datos.id) slide.dataset.clave = `b:${datos.id}`;   // para el orden del carrusel (panel)

  const img = el('img', 'slide__bg');
  img.decoding = 'async';
  img.src = datos.imagen;
  img.alt = [datos.titulo, datos.destacado].filter(Boolean).join(' ') || 'Ferretería Quirihue';
  img.style.objectPosition = POSICIONES[datos.posicion] ? datos.posicion : 'center';
  slide.append(img);

  const contenido = el('div', 'slide__content');
  if (datos.kicker) contenido.append(el('p', 'slide__kicker', datos.kicker));
  if (datos.titulo || datos.destacado) {
    const h2 = el('h2', '', datos.titulo || '');
    if (datos.destacado) h2.append(el('span', '', datos.destacado));
    contenido.append(h2);
  }
  if (datos.texto) contenido.append(el('p', '', datos.texto));
  const destino = ENLACES[datos.enlace];
  if (datos.boton && destino) {
    const a = el('a', 'btn btn--red', datos.boton);
    a.href = destino.href;
    if (datos.enlace === 'whatsapp') { a.target = '_blank'; a.rel = 'noopener'; }
    contenido.append(a);
  }
  if (contenido.children.length) slide.append(contenido);
  else slide.classList.add('slide--solo-foto');

  return slide;
}
