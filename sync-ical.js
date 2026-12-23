// sync-ical.js — Lee iCals de Airbnb y Booking y guarda en Firebase
import fetch from 'node-fetch';
import admin from 'firebase-admin';

// ── Firebase init ──
admin.initializeApp({
  credential: admin.credential.cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
  }),
  databaseURL: `https://${process.env.FIREBASE_PROJECT_ID}-default-rtdb.firebaseio.com`
});

const db = admin.database();

// ── iCal parser ──
function parseIcal(text) {
  const dates = [];
  const events = text.split('BEGIN:VEVENT');
  events.shift();
  for (const ev of events) {
    const dtstart = ev.match(/DTSTART[^:]*:(\d{8})/);
    const dtend   = ev.match(/DTEND[^:]*:(\d{8})/);
    if (!dtstart || !dtend) continue;
    const start = parseDate(dtstart[1]);
    const end   = parseDate(dtend[1]);
    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
      const str = fmt(new Date(d));
      if (!dates.includes(str)) dates.push(str);
    }
  }
  return dates;
}

function parseDate(s) {
  return new Date(
    parseInt(s.slice(0,4)),
    parseInt(s.slice(4,6)) - 1,
    parseInt(s.slice(6,8))
  );
}

function fmt(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

// ── Fetch iCal ──
async function fetchIcal(url, name) {
  try {
    // Algunas plataformas rechazan peticiones sin cabeceras de navegador: se prueba con dos perfiles
    const perfiles = [
      { 'User-Agent': 'Mozilla/5.0 (compatible; calendar-reader/1.0)', 'Accept': 'text/calendar, */*' },
      { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept': 'text/calendar,text/plain;q=0.9,*/*;q=0.8', 'Accept-Language': 'es-ES,es;q=0.9' },
    ];
    let res, detalle = '';
    for (const headers of perfiles) {
      res = await fetch(url, { headers, redirect: 'follow' });
      if (res.ok) break;
      detalle = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}${detalle ? ' — ' + detalle : ''}`);
    const text = await res.text();
    if (!text.includes('VCALENDAR')) throw new Error('Respuesta no es un iCal válido');
    const dates = parseIcal(text);
    console.log(`✅ ${name}: ${dates.length} días ocupados`);
    return dates;
  } catch(e) {
    console.error(`❌ ${name}: ${e.message}`);
    await logSync(`No se pudo leer el calendario de ${name}: ${e.message}. Se mantienen las fechas anteriores.`);
    return null; // null = fallo (distinto de "sin reservas")
  }
}

// ── Registro de errores (se ve en admin → Estado) ──
async function logSync(msg) {
  try {
    await db.ref('vegagranada/logs').push({ t: Date.now(), src: 'sync', msg: String(msg).slice(0, 480), page: 'GitHub Actions' });
  } catch (e) { console.error('No se pudo registrar el error:', e.message); }
}

// ── Main ──
// Cada plataforma se guarda por separado (icalBySource). Si una falla, se conservan SUS fechas
// anteriores y se actualizan las demás: así nunca se "liberan" noches por un fallo puntual.
async function main() {
  console.log('🔄 Iniciando sincronización iCal...');

  // Enlaces: primero los guardados en el panel admin (pestaña iCal / Sync); si no hay, los secretos de GitHub
  const adminIcal = (await db.ref('vegagranada/admin/ical').once('value')).val() || {};
  const valido = u => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u.trim());
  // Para cada plataforma se prueban los enlaces en orden (admin y luego GitHub) y se usa el primero que funcione
  const candidatos = (desdeAdmin, desdeSecreto) => [...new Set([valido(desdeAdmin) ? desdeAdmin.trim() : null, desdeSecreto].filter(Boolean))];
  const fuentes = [
    ['airbnb', 'Airbnb', candidatos(adminIcal.airbnb, process.env.ICAL_AIRBNB)],
    ['booking', 'Booking', candidatos(adminIcal.booking, process.env.ICAL_BOOKING)],
  ];

  const prevSnap = await db.ref('vegagranada/admin/icalBySource').once('value');
  const prev = prevSnap.val() || {};
  const porFuente = {};
  const fallos = [];

  for (const [key, name, urls] of fuentes) {
    if (!urls.length) continue;
    let d = null;
    for (const [i, url] of urls.entries()) {
      d = await fetchIcal(url, name + (urls.length > 1 ? (i === 0 && valido(adminIcal[key]) ? ' (enlace de admin)' : ' (enlace de GitHub)') : ''));
      if (d !== null) break;
    }
    if (d === null) {
      fallos.push(name);
      porFuente[key] = Array.isArray(prev[key]) ? prev[key] : [];
      console.log(`↩️ ${name}: se mantienen ${porFuente[key].length} fechas guardadas anteriormente`);
    } else {
      porFuente[key] = [...new Set(d)].sort();
      // Aviso si una plataforma pasa de golpe a tener muchísimas más noches ocupadas
      // (suele ser un anuncio pausado o un calendario bloqueado por error)
      // Solo cuentan los próximos 12 meses: Airbnb marca como ocupado todo lo que queda fuera de su ventana de reservas
      const hoy = new Date().toISOString().slice(0, 10);
      const limite = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
      const enAnio = a => (Array.isArray(a) ? a : []).filter(x => x >= hoy && x < limite).length;
      const antes = enAnio(prev[key]);
      const ahora = enAnio(porFuente[key]);
      if (ahora >= 150 && ahora > antes * 3 + 30) {
        await logSync(`⚠️ ${name} marca de golpe ${ahora} noches ocupadas en los próximos 12 meses (antes ${antes}). ¿Has pausado el anuncio o bloqueado el calendario en ${name}? Tu web y las demás plataformas también las verán ocupadas.`);
      }
    }
  }

  // Unión de todas las plataformas
  const unique = [...new Set(Object.values(porFuente).flat())].sort();
  console.log(`📅 Total fechas ocupadas: ${unique.length}`);

  await db.ref('vegagranada/admin/icalBySource').set(porFuente);
  await db.ref('vegagranada/admin/icalBlocked').set(unique);
  await db.ref('vegagranada/admin/icalSyncDate').set(new Date().toISOString());
  console.log('✅ Guardado en Firebase correctamente');

  if (fallos.length) {
    console.error(`⚠️ Ha fallado: ${fallos.join(', ')}. Revisa su enlace en admin → iCal / Sync.`);
    process.exit(1); // la ejecución sale en rojo en GitHub para que se vea el aviso
  }
  process.exit(0);
}

main().catch(async e => {
  console.error('💥 Error fatal:', e);
  await logSync('La sincronización de calendarios ha fallado: ' + (e && e.message));
  process.exit(1);
});
