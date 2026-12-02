// ===== Panel de administración de promociones =====
import { firebaseConfig, FIREBASE_SDK, firebaseListo, DATABASE_ID } from '../js/firebase-config.js';
import { crearSlideBanner, ENLACES, POSICIONES } from '../js/banner-slide.js';

const $ = sel => document.querySelector(sel);
const msg = (el, texto, tipo = '') => { el.textContent = texto; el.className = `msg ${tipo}`; };

if (!firebaseListo) {
  $('#msg-config').hidden = false;
  throw new Error('Firebase no configurado');
}

const { initializeApp } = await import(`${FIREBASE_SDK}/firebase-app.js`);
const {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  sendPasswordResetEmail, setPersistence, browserSessionPersistence
} = await import(`${FIREBASE_SDK}/firebase-auth.js`);
const {
  getFirestore, collection, getDocs, getDoc, addDoc, updateDoc, setDoc, deleteDoc, doc,
  query, orderBy, writeBatch, serverTimestamp
} = await import(`${FIREBASE_SDK}/firebase-firestore.js`);

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
auth.languageCode = 'es';
const db = getFirestore(app, DATABASE_ID);
const promosRef = collection(db, 'promos');

// La sesión se cierra al cerrar la pestaña del navegador
await setPersistence(auth, browserSessionPersistence);

// ---------- Mensajes de error en español ----------
const ERRORES = {
  'auth/invalid-credential': 'Correo o contraseña incorrectos.',
  'auth/invalid-email': 'El correo no es válido.',
  'auth/user-disabled': 'Esta cuenta está deshabilitada.',
  'auth/operation-not-allowed': 'El inicio de sesión con correo y contraseña no está habilitado en Firebase (Authentication > Método de acceso).',
  'auth/user-not-found': 'No existe una cuenta con ese correo.',
  'auth/wrong-password': 'Contraseña incorrecta.',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.',
  'auth/network-request-failed': 'Sin conexión a internet.',
  'permission-denied': 'Esta cuenta no tiene permiso para modificar promociones. Revisa que su UID esté en las reglas de Firestore.'
};
const textoError = e => ERRORES[e?.code] || (e?.message === SIN_RESPUESTA ? SIN_RESPUESTA : `Ocurrió un error (${e?.code || e?.message || e}).`);

// Si Firebase no responde en 10 segundos, se muestra un error en vez de quedar cargando
const SIN_RESPUESTA = 'Firebase no responde. Revisa que no haya un bloqueador de anuncios activo en esta página y que el projectId de js/firebase-config.js sea correcto.';
const conLimite = (promesa, ms = 10000) => Promise.race([
  promesa,
  new Promise((_, rej) => setTimeout(() => rej(new Error(SIN_RESPUESTA)), ms))
]);

// ---------- Login / sesión ----------
onAuthStateChanged(auth, user => {
  $('#vista-login').hidden = !!user;
  $('#vista-panel').hidden = !user;
  if (user) {
    $('#usuario').textContent = user.email;
    $('#uid').textContent = user.uid;
    cargarLista();
    cargarListaBanner();
    cargarConfigCarrusel();
    reiniciarInactividad();
  }
});

$('#form-login').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('button[type=submit]');
  btn.disabled = true;
  msg($('#msg-login'), 'Ingresando…');
  try {
    await signInWithEmailAndPassword(auth, f.email.value.trim(), f.password.value);
    f.reset();
    msg($('#msg-login'), '');
  } catch (err) {
    msg($('#msg-login'), textoError(err), 'error');
  } finally {
    btn.disabled = false;
  }
});

$('#btn-olvide').addEventListener('click', async () => {
  const email = $('#form-login').email.value.trim();
  if (!email) return msg($('#msg-login'), 'Escribe tu correo y vuelve a tocar "¿Olvidaste tu contraseña?".', 'error');
  try {
    await sendPasswordResetEmail(auth, email);
  } catch (_) { /* no revelamos si el correo existe */ }
  msg($('#msg-login'), 'Si el correo corresponde a una cuenta, te llegará un enlace para cambiar la contraseña.', 'ok');
});

$('#btn-salir').addEventListener('click', () => signOut(auth));

// Cierre de sesión automático tras 30 minutos sin actividad
let timerInactividad;
function reiniciarInactividad() {
  clearTimeout(timerInactividad);
  if (auth.currentUser) timerInactividad = setTimeout(() => signOut(auth), 30 * 60 * 1000);
}
['click', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, reiniciarInactividad, { passive: true }));

// ---------- Imagen: se reduce y comprime antes de guardarla ----------
// (promociones: hasta 1200 px; banner: hasta 1600 px para que se vea nítido a lo ancho)
async function comprimirImagen(blob, maxLado = 1200) {
  const bmp = await createImageBitmap(blob);
  for (let intento = 0; intento < 6; intento++) {
    const escala = Math.min(1, maxLado / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * escala);
    canvas.height = Math.round(bmp.height * escala);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    for (const calidad of [0.85, 0.75, 0.65]) {
      const url = canvas.toDataURL('image/jpeg', calidad);
      if (url.length < 900000) return url;
    }
    maxLado = Math.round(maxLado * 0.8);
  }
  throw new Error('La imagen es demasiado grande. Prueba con una más liviana.');
}

// ---------- Agregar promoción ----------
let imagenNueva = null;
$('#input-imagen').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return msg($('#msg-nueva'), 'Formato no permitido. Usa JPG, PNG o WEBP.', 'error');
  if (file.size > 15 * 1024 * 1024) return msg($('#msg-nueva'), 'La imagen pesa más de 15 MB.', 'error');
  try {
    msg($('#msg-nueva'), 'Preparando imagen…');
    imagenNueva = await comprimirImagen(file);
    $('#drop-preview').src = imagenNueva;
    $('#drop-preview').hidden = false;
    $('#drop-texto').hidden = true;
    msg($('#msg-nueva'), '');
  } catch (err) {
    imagenNueva = null;
    msg($('#msg-nueva'), err.message, 'error');
  }
});

$('#form-nueva').addEventListener('submit', async e => {
  e.preventDefault();
  if (!imagenNueva) return msg($('#msg-nueva'), 'Primero elige la imagen de la promoción.', 'error');
  const btn = $('#btn-guardar');
  btn.disabled = true;
  msg($('#msg-nueva'), 'Publicando…');
  try {
    const primero = promos[0]?.orden ?? 0;
    await conLimite(addDoc(promosRef, {
      imagen: imagenNueva,
      descripcion: $('#input-desc').value.trim().slice(0, 300),
      orden: primero - 1, // las nuevas quedan primero
      activa: true,
      actualizada: serverTimestamp()
    }));
    e.target.reset();
    imagenNueva = null;
    $('#drop-preview').hidden = true;
    $('#drop-texto').hidden = false;
    msg($('#msg-nueva'), '¡Promoción publicada!', 'ok');
    cargarLista();
  } catch (err) {
    msg($('#msg-nueva'), textoError(err), 'error');
  } finally {
    btn.disabled = false;
  }
});

// ---------- Lista de promociones ----------
let promos = [];

async function cargarLista() {
  try {
    const snap = await conLimite(getDocs(query(promosRef, orderBy('orden'))));
    promos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    pintarLista();
    pintarCarrusel();
  } catch (err) {
    $('#lista').innerHTML = '';
    msg($('#msg-lista'), textoError(err), 'error');
  }
}

function boton(icono, titulo, clase, accion) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `icono ${clase}`;
  b.title = titulo;
  b.setAttribute('aria-label', titulo);
  b.innerHTML = `<i class="fa-solid ${icono}"></i>`;
  b.addEventListener('click', accion);
  return b;
}

function pintarLista() {
  const lista = $('#lista');
  lista.replaceChildren();
  $('#importar').hidden = promos.length > 0;
  if (!promos.length) {
    lista.innerHTML = '<p class="vacio">Aún no hay promociones en el panel. Mientras tanto, la web muestra las que están escritas en el código.</p>';
    return;
  }
  promos.forEach((p, i) => {
    const item = document.createElement('div');
    item.className = `item${p.activa ? '' : ' inactiva'}`;
    item.dataset.id = p.id;

    const img = document.createElement('img');
    img.src = p.imagen;
    img.alt = '';

    const info = document.createElement('div');
    const ta = document.createElement('textarea');
    ta.maxLength = 300;
    ta.value = p.descripcion || '';
    ta.setAttribute('aria-label', 'Descripción de la promoción');
    ta.addEventListener('change', () => guardar(p.id, { descripcion: ta.value.trim().slice(0, 300) }, 'Descripción guardada.'));
    const estado = document.createElement('p');
    estado.className = `estado ${p.activa ? 'on' : 'off'}`;
    estado.textContent = p.activa ? '● Visible en la web' : '○ Oculta';
    info.append(ta, estado);

    const acc = document.createElement('div');
    acc.className = 'item__acciones';
    acc.append(
      boton('fa-arrow-up', 'Subir', '', () => mover(i, -1)),
      boton('fa-arrow-down', 'Bajar', '', () => mover(i, 1)),
      boton(p.activa ? 'fa-eye' : 'fa-eye-slash', p.activa ? 'Ocultar de la web' : 'Mostrar en la web', p.activa ? 'icono--verde' : '',
        () => guardar(p.id, { activa: !p.activa }, p.activa ? 'Promoción ocultada.' : 'Promoción visible.')),
      boton('fa-trash', 'Eliminar', 'icono--rojo', () => eliminar(p))
    );

    item.append(img, info, acc);
    lista.append(item);
  });
}

async function guardar(id, cambios, textoOk) {
  try {
    await updateDoc(doc(db, 'promos', id), { ...cambios, actualizada: serverTimestamp() });
    msg($('#msg-lista'), textoOk, 'ok');
    cargarLista();
  } catch (err) {
    msg($('#msg-lista'), textoError(err), 'error');
  }
}

async function mover(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= promos.length) return;
  try {
    const batch = writeBatch(db);
    // se renumera todo para evitar órdenes repetidos
    const nueva = [...promos];
    [nueva[i], nueva[j]] = [nueva[j], nueva[i]];
    nueva.forEach((p, k) => batch.update(doc(db, 'promos', p.id), { orden: k, actualizada: serverTimestamp() }));
    await batch.commit();
    msg($('#msg-lista'), 'Orden actualizado.', 'ok');
    cargarLista();
  } catch (err) {
    msg($('#msg-lista'), textoError(err), 'error');
  }
}

async function eliminar(p) {
  if (!confirm('¿Eliminar esta promoción? Se quita de la sección Promociones y del carrusel principal. No se puede deshacer.')) return;
  try {
    await deleteDoc(doc(db, 'promos', p.id));
    msg($('#msg-lista'), 'Promoción eliminada.', 'ok');
    cargarLista();
  } catch (err) {
    msg($('#msg-lista'), textoError(err), 'error');
  }
}

// ---------- Importar las promociones que están hoy en el HTML ----------
$('#btn-importar').addEventListener('click', async () => {
  const btn = $('#btn-importar');
  btn.disabled = true;
  msg($('#msg-lista'), 'Importando…');
  try {
    const html = await (await fetch('../index.html', { cache: 'no-store' })).text();
    const pagina = new DOMParser().parseFromString(html, 'text/html');
    // Las promociones de respaldo están en un <template> (no se descargan si el panel funciona)
    const respaldo = pagina.querySelector('#promos-respaldo');
    const imgs = respaldo ? respaldo.content.querySelectorAll('img') : pagina.querySelectorAll('#promociones .promos img');
    let orden = 0;
    for (const im of imgs) {
      const src = new URL(im.getAttribute('src'), new URL('../', location.href)).href;
      const imagen = await comprimirImagen(await (await fetch(src)).blob());
      await addDoc(promosRef, { imagen, descripcion: (im.alt || '').slice(0, 300), orden: orden++, activa: true, actualizada: serverTimestamp() });
    }
    msg($('#msg-lista'), `Se importaron ${orden} promociones.`, 'ok');
    cargarLista();
  } catch (err) {
    msg($('#msg-lista'), textoError(err), 'error');
  } finally {
    btn.disabled = false;
  }
});

// =====================================================================
// ---------- Pestañas del panel (Promociones / Carrusel principal) ----------
// =====================================================================
function mostrarTab(nombre) {
  if (!['promos', 'banner'].includes(nombre)) nombre = 'promos';
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('is-on', t.dataset.tab === nombre));
  document.querySelectorAll('.vista').forEach(v => { v.hidden = v.dataset.vista !== nombre; });
  $('#btn-ver-web').href = nombre === 'banner' ? '../#inicio' : '../#promociones';
  history.replaceState(null, '', `#${nombre}`);
  if (nombre === 'banner') ajustarPreview();
}
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => mostrarTab(t.dataset.tab)));

// =====================================================================
// ---------- Banner principal (diapositivas con foto) ----------
// =====================================================================
const bannerRef = collection(db, 'banner');
const IMG_VACIA = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const campos = {
  kicker: $('#banner-kicker'), titulo: $('#banner-titulo'), destacado: $('#banner-destacado'),
  texto: $('#banner-texto'), boton: $('#banner-boton'), enlace: $('#banner-enlace'), posicion: $('#banner-posicion')
};
campos.posicion.append(...Object.entries(POSICIONES).map(([v, t]) => new Option(t, v)));
campos.enlace.append(...Object.entries(ENLACES).map(([v, e]) => new Option(e.texto, v)));
campos.enlace.value = 'sucursales';

let banners = [];
let imagenBanner = null;   // imagen elegida (data URL ya comprimida)
let editandoId = null;     // id de la diapositiva que se está editando (null = nueva)

const datosFormulario = () => ({
  imagen: imagenBanner,
  kicker: campos.kicker.value.trim().slice(0, 60),
  titulo: campos.titulo.value.trim().slice(0, 60),
  destacado: campos.destacado.value.trim().slice(0, 60),
  texto: campos.texto.value.trim().slice(0, 200),
  boton: campos.boton.value.trim().slice(0, 30),
  enlace: campos.enlace.value,
  posicion: campos.posicion.value
});

// ---------- Vista previa: la web real (mismo CSS) dentro de un iframe escalado ----------
// El iframe tiene el ancho real de la pantalla (1440 px computador / 390 px celular), así se
// aplican los mismos estilos responsive que en la web, y luego se achica para caber en el panel.
const PANTALLAS = { escritorio: { ancho: 1440, alto: 700 }, movil: { ancho: 390, alto: 820 } };
let pantalla = 'escritorio';
const preview = $('#preview');
const marco = $('#preview-marco');
const raizWeb = new URL('../', location.href).href;

preview.srcdoc = `<!DOCTYPE html><html lang="es" class="js"><head><meta charset="utf-8">
<base href="${raizWeb}">
<link rel="stylesheet" href="css/iconos.css">
<link rel="stylesheet" href="css/styles.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;500;600;700&family=Poppins:wght@300;500;600&family=Roboto:wght@400;500;700;900&display=swap">
<style>html{scroll-behavior:auto}body{overflow:hidden;background:#fff}a,button{pointer-events:none}</style>
</head><body>
<section class="hero" data-slides="3">
  <div class="slide is-active"></div>
  <button class="hero__arrow hero__arrow--prev" tabindex="-1"><i class="fa-solid fa-chevron-left"></i></button>
  <button class="hero__arrow hero__arrow--next" tabindex="-1"><i class="fa-solid fa-chevron-right"></i></button>
  <div class="hero__dots"><button></button><button class="is-active"></button><button></button></div>
</section>
<section class="highlight"><div class="highlight__card">
  <p class="highlight__sub">Más Variedad / Mejor Atención / Mejores Precios</p>
  <h2>Tu ferretería y amiga en Chillán y Quirihue</h2>
  <a class="btn btn--outline"><i class="fa-solid fa-store"></i> Ver nuestras sucursales</a>
</div></section>
</body></html>`;
preview.addEventListener('load', actualizarPreview);

function actualizarPreview() {
  const docPrev = preview.contentDocument;
  const actual = docPrev?.querySelector('.hero .slide');
  if (!actual) return;
  const datos = datosFormulario();
  const slide = crearSlideBanner({ ...datos, imagen: datos.imagen || IMG_VACIA }, docPrev);
  slide.classList.add('is-active');
  actual.replaceWith(slide);
  $('#preview-vacio').hidden = !!imagenBanner;
}

function ajustarPreview() {
  const { ancho, alto } = PANTALLAS[pantalla];
  const disponible = marco.clientWidth;
  if (!disponible) return;
  const movil = pantalla === 'movil';
  // En celular se limita la altura para que no ocupe toda la pantalla del panel
  const escala = movil ? Math.min(1, 520 / alto, (disponible - 24) / ancho) : disponible / ancho;
  preview.style.width = `${ancho}px`;
  preview.style.height = `${alto}px`;
  preview.style.transform = `scale(${escala})`;
  preview.style.left = movil ? `${(disponible - ancho * escala) / 2}px` : '0';
  preview.style.top = movil ? '12px' : '0';
  marco.style.height = `${alto * escala + (movil ? 24 : 0)}px`;
  marco.classList.toggle('is-movil', movil);
}
new ResizeObserver(ajustarPreview).observe(marco);

document.querySelectorAll('[data-disp]').forEach(b => b.addEventListener('click', () => {
  pantalla = b.dataset.disp;
  document.querySelectorAll('[data-disp]').forEach(x => x.classList.toggle('is-on', x === b));
  ajustarPreview();
}));

Object.values(campos).forEach(c => c.addEventListener('input', actualizarPreview));

$('#banner-imagen').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return msg($('#msg-banner'), 'Formato no permitido. Usa JPG, PNG o WEBP.', 'error');
  if (file.size > 20 * 1024 * 1024) return msg($('#msg-banner'), 'La imagen pesa más de 20 MB.', 'error');
  try {
    msg($('#msg-banner'), 'Preparando imagen…');
    imagenBanner = await comprimirImagen(file, 1600);
    $('#banner-archivo-texto').textContent = file.name.length > 28 ? `${file.name.slice(0, 25)}…` : file.name;
    actualizarPreview();
    const { width } = await createImageBitmap(file);
    if (width < 1200) msg($('#msg-banner'), 'Ojo: la imagen es pequeña (menos de 1200 px de ancho) y puede verse borrosa en computadores.', 'error');
    else msg($('#msg-banner'), '');
  } catch (err) {
    msg($('#msg-banner'), err.message, 'error');
  }
});

function limpiarFormularioBanner() {
  $('#form-banner').reset();
  campos.enlace.value = 'sucursales';
  campos.posicion.value = 'center';
  imagenBanner = null;
  editandoId = null;
  $('#banner-archivo-texto').textContent = 'Elegir imagen…';
  $('#banner-form-titulo').textContent = 'Agregar diapositiva al banner';
  $('#btn-banner-guardar').innerHTML = '<i class="fa-solid fa-plus"></i> Publicar diapositiva';
  $('#btn-banner-cancelar').hidden = true;
  document.querySelectorAll('.item.is-editando').forEach(i => i.classList.remove('is-editando'));
  actualizarPreview();
}
$('#btn-banner-cancelar').addEventListener('click', () => { limpiarFormularioBanner(); msg($('#msg-banner'), ''); });

function editarBanner(b) {
  editandoId = b.id;
  imagenBanner = b.imagen;
  for (const [k, c] of Object.entries(campos)) c.value = b[k] ?? '';
  if (!ENLACES[campos.enlace.value]) campos.enlace.value = 'sucursales';
  if (!POSICIONES[campos.posicion.value]) campos.posicion.value = 'center';
  $('#banner-archivo-texto').textContent = 'Cambiar imagen…';
  $('#banner-form-titulo').textContent = 'Editar diapositiva';
  $('#btn-banner-guardar').innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Guardar cambios';
  $('#btn-banner-cancelar').hidden = false;
  msg($('#msg-banner'), '');
  actualizarPreview();
  pintarCarrusel();
  $('#form-banner').closest('.card').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#form-banner').addEventListener('submit', async e => {
  e.preventDefault();
  if (!imagenBanner) return msg($('#msg-banner'), 'Primero elige la imagen de la diapositiva.', 'error');
  const btn = $('#btn-banner-guardar');
  btn.disabled = true;
  const eraEdicion = !!editandoId;
  msg($('#msg-banner'), eraEdicion ? 'Guardando…' : 'Publicando…');
  try {
    const datos = { ...datosFormulario(), actualizada: serverTimestamp() };
    if (eraEdicion) {
      await conLimite(updateDoc(doc(db, 'banner', editandoId), datos));
    } else {
      // las nuevas quedan al final (antes de las promociones)
      const ultimo = banners.length ? (banners[banners.length - 1].orden ?? 0) : -1;
      await conLimite(addDoc(bannerRef, { ...datos, orden: ultimo + 1, activa: true }));
    }
    limpiarFormularioBanner();
    msg($('#msg-banner'), eraEdicion ? '¡Cambios guardados!' : '¡Diapositiva publicada!', 'ok');
    cargarListaBanner();
  } catch (err) {
    msg($('#msg-banner'), textoError(err), 'error');
  } finally {
    btn.disabled = false;
  }
});

// ---------- Lista del carrusel principal (todas las diapositivas en un solo orden) ----------
// El orden y las diapositivas ocultas se guardan en el documento config/carrusel:
//   orden:   ['bienvenida', 'b:<id foto>', 'p:<id promoción>', ...]
//   ocultos: claves que no se muestran en el carrusel (bienvenida o promociones; las fotos usan su campo "activa")
// La web (js/main.js) aplica ese orden. Lo que no está en la lista va al final.
let configCarrusel = { orden: [], ocultos: [] };
let configCargada = false;
const configRef = doc(db, 'config', 'carrusel');

async function cargarListaBanner() {
  try {
    const snap = await conLimite(getDocs(query(bannerRef, orderBy('orden'))));
    banners = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    $('#importar-banner').hidden = banners.length > 0;
    pintarCarrusel();
  } catch (err) {
    msg($('#msg-lista-banner'), textoError(err), 'error');
  }
}

async function cargarConfigCarrusel() {
  try {
    const snap = await conLimite(getDoc(configRef));
    const d = snap.exists() ? snap.data() : {};
    configCarrusel = {
      orden: Array.isArray(d.orden) ? d.orden : [],
      ocultos: Array.isArray(d.ocultos) ? d.ocultos : []
    };
    configCargada = true;
    pintarCarrusel();
  } catch (err) {
    msg($('#msg-lista-banner'), textoError(err), 'error');
  }
}

// Todas las diapositivas, en el orden en que se verán en la web
function itemsCarrusel() {
  const ocultos = new Set(configCarrusel.ocultos);
  const items = [
    {
      clave: 'bienvenida', tipo: 'Bienvenida', img: '../img/logo.webp', contain: true,
      titulo: 'Construyendo junto a usted', sub: 'Diapositiva de bienvenida con el logo (texto fijo)',
      visible: !ocultos.has('bienvenida')
    },
    ...banners.map(b => ({
      clave: `b:${b.id}`, tipo: 'Foto', datos: b, img: b.imagen, posicion: b.posicion,
      titulo: [b.titulo, b.destacado].filter(Boolean).join(' ') || '(solo foto, sin texto)',
      sub: [b.kicker, b.boton && `Botón: ${b.boton} → ${ENLACES[b.enlace]?.texto || ''}`].filter(Boolean).join(' · '),
      visible: !!b.activa
    })),
    // Solo las promociones visibles en la web (las ocultas en la pestaña Promociones no salen en ningún lado)
    ...promos.filter(p => p.activa).map(p => ({
      clave: `p:${p.id}`, tipo: 'Promoción', datos: p, img: p.imagen, contain: true,
      titulo: 'Oferta especial', sub: p.descripcion || '',
      visible: !ocultos.has(`p:${p.id}`)
    }))
  ];
  const pos = it => { const i = configCarrusel.orden.indexOf(it.clave); return i < 0 ? Infinity : i; };
  return items.sort((a, b) => pos(a) - pos(b));   // sort estable: lo nuevo queda al final, en su orden
}

function pintarCarrusel() {
  const lista = $('#lista-banner');
  if (!configCargada) return;
  const items = itemsCarrusel();
  lista.replaceChildren();
  items.forEach((it, i) => {
    const item = document.createElement('div');
    item.className = `item item--banner${it.visible ? '' : ' inactiva'}${it.datos && it.datos.id === editandoId && it.tipo === 'Foto' ? ' is-editando' : ''}`;

    const img = document.createElement('img');
    img.src = it.img;
    img.alt = '';
    if (it.contain) { img.style.objectFit = 'contain'; img.style.background = '#fff'; }
    else img.style.objectPosition = it.posicion || 'center';

    const info = document.createElement('div');
    const tipo = document.createElement('span');
    tipo.className = `tipo tipo--${it.tipo === 'Promoción' ? 'promo' : it.tipo === 'Foto' ? 'foto' : 'fija'}`;
    tipo.textContent = `${i + 1}. ${it.tipo}`;
    const titulo = document.createElement('p');
    titulo.className = 'item__titulo';
    titulo.textContent = it.titulo;
    const sub = document.createElement('p');
    sub.className = 'item__sub';
    sub.textContent = it.sub;
    const estado = document.createElement('p');
    estado.className = `estado ${it.visible ? 'on' : 'off'}`;
    estado.textContent = it.visible ? '● Visible en el carrusel' : '○ Oculta en el carrusel';
    info.append(tipo, titulo, sub, estado);

    const acc = document.createElement('div');
    acc.className = 'item__acciones';
    const subir = boton('fa-arrow-up', 'Subir', '', () => moverCarrusel(items, i, -1));
    const bajar = boton('fa-arrow-down', 'Bajar', '', () => moverCarrusel(items, i, 1));
    subir.disabled = i === 0;
    bajar.disabled = i === items.length - 1;
    acc.append(subir, bajar, boton(it.visible ? 'fa-eye' : 'fa-eye-slash',
      it.visible ? 'Ocultar del carrusel' : 'Mostrar en el carrusel', it.visible ? 'icono--verde' : '',
      () => alternarVisible(it)));

    if (it.tipo === 'Foto') {
      acc.append(
        boton('fa-pen', 'Editar', '', () => editarBanner(it.datos)),
        boton('fa-trash', 'Eliminar', 'icono--rojo', () => eliminarBanner(it.datos))
      );
    } else if (it.tipo === 'Promoción') {
      acc.append(
        boton('fa-pen', 'Editar (en la pestaña Promociones)', '', () => irAPromo(it.datos.id)),
        boton('fa-trash', 'Eliminar', 'icono--rojo', () => eliminar(it.datos))
      );
    }

    item.append(img, info, acc);
    lista.append(item);
  });
}

async function guardarConfig(cambios, textoOk) {
  const nueva = { ...configCarrusel, ...cambios };
  try {
    await conLimite(setDoc(configRef, { orden: nueva.orden, ocultos: nueva.ocultos, actualizada: serverTimestamp() }));
    configCarrusel = nueva;
    msg($('#msg-lista-banner'), textoOk, 'ok');
    pintarCarrusel();
  } catch (err) {
    msg($('#msg-lista-banner'), textoError(err), 'error');
  }
}

function moverCarrusel(items, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= items.length) return;
  const claves = items.map(it => it.clave);
  [claves[i], claves[j]] = [claves[j], claves[i]];
  guardarConfig({ orden: claves }, 'Orden del carrusel actualizado.');
}

function alternarVisible(it) {
  if (it.tipo === 'Foto') {
    return guardarBanner(it.datos.id, { activa: !it.visible }, it.visible ? 'Diapositiva ocultada.' : 'Diapositiva visible.');
  }
  const ocultos = new Set(configCarrusel.ocultos);
  if (it.visible) ocultos.add(it.clave); else ocultos.delete(it.clave);
  // Si todo queda oculto, la web igual muestra la bienvenida
  guardarConfig({ ocultos: [...ocultos] }, it.visible ? 'Diapositiva ocultada del carrusel.' : 'Diapositiva visible en el carrusel.');
}

// Las promociones se editan en su pestaña (imagen y descripción son las mismas en la sección Promociones)
function irAPromo(id) {
  mostrarTab('promos');
  const item = document.querySelector(`#lista .item[data-id="${id}"]`);
  if (!item) return;
  item.scrollIntoView({ behavior: 'smooth', block: 'center' });
  item.classList.add('is-editando');
  setTimeout(() => item.classList.remove('is-editando'), 2500);
  item.querySelector('textarea')?.focus({ preventScroll: true });
}

async function guardarBanner(id, cambios, textoOk) {
  try {
    await updateDoc(doc(db, 'banner', id), { ...cambios, actualizada: serverTimestamp() });
    msg($('#msg-lista-banner'), textoOk, 'ok');
    cargarListaBanner();
  } catch (err) {
    msg($('#msg-lista-banner'), textoError(err), 'error');
  }
}

async function eliminarBanner(b) {
  if (!confirm('¿Eliminar esta diapositiva del carrusel? No se puede deshacer.')) return;
  try {
    await deleteDoc(doc(db, 'banner', b.id));
    if (editandoId === b.id) limpiarFormularioBanner();
    msg($('#msg-lista-banner'), 'Diapositiva eliminada.', 'ok');
    cargarListaBanner();
  } catch (err) {
    msg($('#msg-lista-banner'), textoError(err), 'error');
  }
}

// ---------- Importar las diapositivas con foto que están hoy en index.html ----------
$('#btn-importar-banner').addEventListener('click', async () => {
  const btn = $('#btn-importar-banner');
  btn.disabled = true;
  msg($('#msg-lista-banner'), 'Importando…');
  try {
    const html = await (await fetch('../index.html', { cache: 'no-store' })).text();
    const pagina = new DOMParser().parseFromString(html, 'text/html');
    const slides = pagina.querySelectorAll('.hero .slide[data-banner]');
    const texto = el => el?.textContent.trim() || '';
    let orden = 0;
    for (const s of slides) {
      const im = s.querySelector('.slide__bg');
      if (!im) continue;
      const src = new URL(im.getAttribute('src'), new URL('../', location.href)).href;
      const imagen = await comprimirImagen(await (await fetch(src)).blob(), 1600);
      const h2 = s.querySelector('h2');
      const destacado = texto(h2?.querySelector('span'));
      const tituloCompleto = texto(h2);
      const a = s.querySelector('.slide__content a.btn');
      const enlace = Object.entries(ENLACES).find(([, e]) => e.href === a?.getAttribute('href'))?.[0] || 'sucursales';
      await addDoc(bannerRef, {
        imagen,
        kicker: texto(s.querySelector('.slide__kicker')).slice(0, 60),
        titulo: tituloCompleto.slice(0, tituloCompleto.length - destacado.length).trim().slice(0, 60),
        destacado: destacado.slice(0, 60),
        texto: texto(s.querySelector('.slide__content > p:not(.slide__kicker)')).slice(0, 200),
        boton: texto(a).slice(0, 30),
        enlace,
        posicion: 'center',
        orden: orden++,
        activa: true,
        actualizada: serverTimestamp()
      });
    }
    msg($('#msg-lista-banner'), `Se importaron ${orden} diapositivas.`, 'ok');
    cargarListaBanner();
  } catch (err) {
    msg($('#msg-lista-banner'), textoError(err), 'error');
  } finally {
    btn.disabled = false;
  }
});

mostrarTab(location.hash.slice(1));
