// ===== Carrusel principal dinámico =====
// 1) Lee las diapositivas con foto desde Firestore (panel > Carrusel principal) y reemplaza las
//    que vienen escritas en index.html (las fotos de los locales, marcadas con data-banner).
//    Si Firebase falla o el panel aún no tiene diapositivas, se dejan las del HTML.
// 2) Lee el orden y las diapositivas ocultas del carrusel (documento config/carrusel) y los deja
//    en window.ordenCarrusel; js/main.js los aplica cada vez que se reinicia el carrusel.
import { firebaseConfig, FIREBASE_SDK, firebaseListo, DATABASE_ID } from './firebase-config.js';
import { crearSlideBanner } from './banner-slide.js';

const hero = document.querySelector('.hero');
const reiniciar = () => { if (typeof window.reiniciarCarrusel === 'function') window.reiniciarCarrusel(); };

function ponerBanner(nodos) {
  hero.querySelectorAll('.slide[data-banner]').forEach(s => s.remove());
  // Se insertan después de la bienvenida; el orden final lo define el panel (aplicarOrdenCarrusel)
  const fijas = hero.querySelectorAll('.slide[data-fija]');
  const ancla = fijas[fijas.length - 1];
  if (ancla) ancla.after(...nodos);
  else hero.prepend(...nodos);
  reiniciar();
}

async function conectar() {
  const [{ initializeApp, getApps }, firestore] = await Promise.all([
    import(`${FIREBASE_SDK}/firebase-app.js`),
    import(`${FIREBASE_SDK}/firebase-firestore-lite.js`)
  ]);
  const app = getApps().find(a => a.name === 'banner-web') || initializeApp(firebaseConfig, 'banner-web');
  return { db: firestore.getFirestore(app, DATABASE_ID), ...firestore };
}

async function cargarBanner({ db, collection, query, where, limit, getDocs }) {
  const ref = collection(db, 'banner');
  // Solo viajan al visitante las diapositivas visibles
  const snap = await getDocs(query(ref, where('activa', '==', true)));
  const activas = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(b => typeof b.imagen === 'string' && b.imagen.startsWith('data:image/'))
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));

  if (!activas.length) {
    // Panel sin ninguna diapositiva todavía: se mantienen las fotos del HTML.
    // Si las hay pero están todas ocultas, el administrador las ocultó a propósito.
    const alguna = await getDocs(query(ref, limit(1)));
    if (alguna.empty) return;
  }
  ponerBanner(activas.map(b => crearSlideBanner(b)));
}

async function cargarOrden({ db, doc, getDoc }) {
  const snap = await getDoc(doc(db, 'config', 'carrusel'));
  if (!snap.exists()) return;
  const { orden, ocultos } = snap.data();
  window.ordenCarrusel = {
    orden: Array.isArray(orden) ? orden : [],
    ocultos: Array.isArray(ocultos) ? ocultos : []
  };
  reiniciar();
}

// Avisa a js/main.js que esta parte del carrusel ya está lista (aunque haya fallado)
const lista = nombre => window.carruselParteLista?.(nombre);

if (firebaseListo && hero) {
  conectar().then(fs => Promise.all([
    cargarBanner(fs).catch(err => console.warn('No se pudo cargar el banner del panel:', err)).finally(() => lista('banner')),
    cargarOrden(fs).catch(err => console.warn('No se pudo cargar el orden del carrusel:', err)).finally(() => lista('orden'))
  ])).catch(err => {
    console.warn('No se pudo conectar con Firebase:', err);
    lista('banner');
    lista('orden');
  });
} else {
  lista('banner');
  lista('orden');
}
