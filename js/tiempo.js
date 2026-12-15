/* Previsión del tiempo · Vega Granada
   Datos: MET Norway (api.met.no), licencia CC BY 4.0. Se guarda 1 hora en el navegador
   para no repetir peticiones, como piden sus condiciones de uso. */
(function () {
  var LAT = 37.1460, LON = -3.6402;               // Churriana de la Vega (máx. 4 decimales)
  var URL = 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + LAT + '&lon=' + LON;
  var KEY = 'vg_tiempo_v2', TTL = 3600 * 1000, DIAS = 5;

  var SIM = {
    clearsky: ['☀️', 'Despejado', 'Clear'], fair: ['🌤️', 'Poco nuboso', 'Fair'],
    partlycloudy: ['⛅', 'Intervalos nubosos', 'Partly cloudy'], cloudy: ['☁️', 'Nublado', 'Cloudy'],
    fog: ['🌫️', 'Niebla', 'Fog'],
    lightrainshowers: ['🌦️', 'Chubascos débiles', 'Light showers'], rainshowers: ['🌦️', 'Chubascos', 'Showers'],
    heavyrainshowers: ['🌧️', 'Chubascos fuertes', 'Heavy showers'], lightrain: ['🌦️', 'Lluvia débil', 'Light rain'],
    rain: ['🌧️', 'Lluvia', 'Rain'], heavyrain: ['🌧️', 'Lluvia fuerte', 'Heavy rain'],
    lightsleet: ['🌨️', 'Aguanieve', 'Sleet'], sleet: ['🌨️', 'Aguanieve', 'Sleet'], heavysleet: ['🌨️', 'Aguanieve', 'Sleet'],
    lightsnow: ['🌨️', 'Nieve débil', 'Light snow'], snow: ['❄️', 'Nieve', 'Snow'], heavysnow: ['❄️', 'Nieve fuerte', 'Heavy snow'],
    lightsleetshowers: ['🌨️', 'Aguanieve', 'Sleet'], sleetshowers: ['🌨️', 'Aguanieve', 'Sleet'], heavysleetshowers: ['🌨️', 'Aguanieve', 'Sleet'],
    lightsnowshowers: ['🌨️', 'Nieve débil', 'Light snow'], snowshowers: ['🌨️', 'Nieve', 'Snow'], heavysnowshowers: ['❄️', 'Nieve fuerte', 'Heavy snow']
  };
  function sim(code) {
    if (!code) return ['🌡️', '—', '—'];
    var base = code.replace(/_(day|night|polartwilight)$/, '');
    if (/thunder/.test(base)) return ['⛈️', 'Tormenta', 'Thunderstorm'];
    return SIM[base] || ['🌡️', '—', '—'];
  }
  // Fecha local de Granada (YYYY-MM-DD) y hora local
  var fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' });
  var fmtHora = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false });
  function diaLocal(d) { return fmtDia.format(d); }
  function horaLocal(d) { return +fmtHora.format(d) % 24; }

  function resumir(json) {
    var ts = json.properties.timeseries, dias = {}, orden = [];
    ts.forEach(function (p) {
      var d = new Date(p.time), k = diaLocal(d), h = horaLocal(d);
      if (!dias[k]) { dias[k] = { min: 99, max: -99, lluvia: 0, sim: null, simDist: 99 }; orden.push(k); }
      var o = dias[k], t = p.data.instant.details.air_temperature;
      if (t < o.min) o.min = t; if (t > o.max) o.max = t;
      var n1 = p.data.next_1_hours, n6 = p.data.next_6_hours;
      // Tramo horario: suma la lluvia de cada hora. Tramo de 6 h (días lejanos): suma cada bloque de 6 h.
      if (n1 && n1.details) o.lluvia += n1.details.precipitation_amount || 0;
      else if (n6 && n6.details) o.lluvia += n6.details.precipitation_amount || 0;
      var s = (n6 && n6.summary && n6.summary.symbol_code) || (n1 && n1.summary && n1.summary.symbol_code);
      var dist = Math.abs(h - 12);                    // icono del día: el más cercano a mediodía
      if (s && dist < o.simDist) { o.sim = s; o.simDist = dist; }
    });
    var ahora = ts[0] && ts[0].data.instant.details.air_temperature;
    return { ahora: ahora, dias: orden.slice(0, DIAS).map(function (k) { var o = dias[k]; return { k: k, min: Math.round(o.min), max: Math.round(o.max), lluvia: Math.round(o.lluvia * 10) / 10, sim: o.sim }; }) };
  }

  function nombreDia(k, i, lang) {
    if (i === 0) return lang === 'es' ? 'Hoy' : 'Today';
    if (i === 1) return lang === 'es' ? 'Mañana' : 'Tomorrow';
    var p = k.split('-'), d = new Date(Date.UTC(+p[0], p[1] - 1, +p[2], 12));
    var s = d.toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function pintar(el, r) {
    var cards = r.dias.map(function (d, i) {
      var s = sim(d.sim);
      var ll = d.lluvia >= 0.3 ? '<div class="wx-rain">💧 ' + d.lluvia + ' mm</div>' : '<div class="wx-rain wx-dry">—</div>';
      return '<div class="wx-day' + (i === 0 ? ' wx-today' : '') + '">' +
        '<div class="wx-name"><span lc="es">' + esc(nombreDia(d.k, i, 'es')) + '</span><span lc="en">' + esc(nombreDia(d.k, i, 'en')) + '</span></div>' +
        '<div class="wx-ico" title="' + esc(s[1]) + '">' + s[0] + '</div>' +
        '<div class="wx-desc"><span lc="es">' + esc(s[1]) + '</span><span lc="en">' + esc(s[2]) + '</span></div>' +
        '<div class="wx-temp"><b>' + d.max + '°</b> <span>' + d.min + '°</span></div>' + ll + '</div>';
    }).join('');
    el.innerHTML =
      '<div class="wx-head"><div class="wx-now">' + (r.ahora != null ? Math.round(r.ahora) + '°' : '') + '</div>' +
      '<div class="wx-place"><span lc="es">Ahora en Churriana de la Vega</span><span lc="en">Now in Churriana de la Vega</span></div></div>' +
      '<div class="wx-grid">' + cards + '</div>' +
      '<div class="wx-credit"><span lc="es">Previsión:</span><span lc="en">Forecast:</span> <a href="https://www.met.no/en" target="_blank" rel="noopener">MET Norway</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> · <span lc="es">resumen diario elaborado por Vega Granada</span><span lc="en">daily summary by Vega Granada</span></div>';
  }

  function cargar() {
    var els = document.querySelectorAll('[data-tiempo]');
    if (!els.length) return;
    var cache = null;
    try { cache = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (cache && Date.now() - cache.t < TTL) { els.forEach(function (el) { pintar(el, cache.r); }); return; }
    fetch(URL).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function (j) {
        var r = resumir(j);
        try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), r: r })); } catch (e) {}
        els.forEach(function (el) { pintar(el, r); });
      })
      .catch(function (e) {
        if (cache) { els.forEach(function (el) { pintar(el, cache.r); }); return; }
        els.forEach(function (el) { var s = el.closest('.wx-sec'); if (s) s.style.display = 'none'; });
        if (window.vgLog) vgLog('tiempo', 'No se pudo cargar la previsión: ' + e.message);
      });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cargar); else cargar();
})();
