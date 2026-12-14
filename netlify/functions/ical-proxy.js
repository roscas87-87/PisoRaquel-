// netlify/functions/ical-proxy.js
// Descarga un calendario iCal de Airbnb o Booking desde el servidor (sin CORS ni proxies externos).
// Solo acepta dominios de Airbnb y Booking para no ser un proxy abierto.
const ALLOWED = /^([a-z0-9-]+\.)*(airbnb\.(com|es|fr|de|it|pt|ie|nl|be|ch|at|ca|co\.uk|com\.mx|com\.ar|com\.au)|booking\.com)$/i;

exports.handler = async (event) => {
  const origin = (event.headers && (event.headers.origin || event.headers.Origin)) || '';
  const okOrigin = /^https:\/\/(www\.)?pisovegagranada\.es$/.test(origin) ? origin : 'https://pisovegagranada.es';
  const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8',
    'Access-Control-Allow-Origin': okOrigin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  try {
    if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: 'Usa POST' };
    let url;
    try { url = new URL(JSON.parse(event.body || '{}').url); } catch (e) { return { statusCode: 400, headers, body: 'URL no válida' }; }
    if (url.protocol !== 'https:' || !ALLOWED.test(url.hostname)) {
      return { statusCode: 400, headers, body: 'Solo se permiten calendarios de Airbnb o Booking' };
    }
    const res = await fetch(url.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VegaGranada-calendar/1.0)', 'Accept': 'text/calendar, */*' },
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    if (!res.ok) return { statusCode: 502, headers, body: `La plataforma respondió ${res.status}. Puede que el enlace haya caducado.` };
    if (!text.includes('BEGIN:VCALENDAR')) return { statusCode: 502, headers, body: 'La respuesta no es un calendario iCal. Revisa el enlace.' };
    return { statusCode: 200, headers: { ...headers, 'Content-Type': 'text/calendar; charset=utf-8' }, body: text };
  } catch (err) {
    return { statusCode: 502, headers, body: 'No se pudo conectar: ' + err.message };
  }
};
