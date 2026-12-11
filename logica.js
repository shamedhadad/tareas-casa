/* Lógica pura de la app: qué toca cada día, estado de cada tarea, puntaje y bono.
   Sin DOM ni red. La usan el navegador (window.Logica), las pruebas (Node) y Apps Script (Logica.gs). */
(function (root) {
  'use strict';
  var MIN = 60000, DIA = 864e5;
  var CORREGIR_MIN = 15;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addD(f, n) { var d = parse(f); d.setDate(d.getDate() + n); return ymd(d); }
  function diaSemana(f) { return parse(f).getDay(); }
  function diasEntre(a, b) { return Math.round((parse(b) - parse(a)) / DIA); }

  /* ---------- lectura de la hoja ---------- */
  var MAPA_DIAS = { D: 0, DO: 0, L: 1, LU: 1, M: 2, MA: 2, MI: 3, J: 4, JU: 4, V: 5, VI: 5, S: 6, SA: 6 };
  function sinAcentos(s) { s = String(s === undefined || s === null ? '' : s); return s.normalize ? s.normalize('NFD').replace(/[̀-ͯ]/g, '') : s; }
  function parseDias(txt) {
    var t = sinAcentos(txt).toUpperCase().trim();
    if (!t || t === 'TODOS' || t === 'DIARIO') return [1, 2, 3, 4, 5];
    var out = [];
    t.split(/[\s,;/]+/).forEach(function (x) {
      if (!x) return;
      var k = x.length > 2 ? x.slice(0, 2) : x;
      if (MAPA_DIAS[k] !== undefined && out.indexOf(MAPA_DIAS[k]) < 0) out.push(MAPA_DIAS[k]);
    });
    return out.sort();
  }
  function parseHora(h) {
    var m = String(h || '').match(/(\d{1,2})\s*[:.]\s*(\d{2})/);
    if (!m) return null;
    var a = +m[1], b = +m[2];
    if (a > 23 || b > 59) return null;
    return pad(a) + ':' + pad(b);
  }
  function siNo(v) { if (v === true) return true; var s = sinAcentos(v).toLowerCase().trim(); return s === 'si' || s === 'x' || s === '1' || s === 'true'; }
  var REGLAS = ['', 'quincena', 'jardinero', 'jardinero-confirmar', 'ausencia'];
  /* filas: [{id, tarea, hora, dias, foto, importancia, instrucciones, regla, activa}] -> tareas listas para usar.
     Devuelve {tareas, errores}: una fila con error se salta y se reporta, nunca rompe la app. */
  function normTareas(filas) {
    var tareas = [], errores = [], vistos = {};
    (filas || []).forEach(function (r, i) {
      var fila = i + 2;
      if (!r || (!r.id && !r.tarea)) return;
      if (r.activa !== undefined && r.activa !== '' && !siNo(r.activa)) return;
      var id = String(r.id || '').trim(), h = parseHora(r.hora), regla = sinAcentos(r.regla).toLowerCase().trim();
      if (!id) { errores.push('Fila ' + fila + ': falta el id'); return; }
      if (vistos[id]) { errores.push('Fila ' + fila + ': el id "' + id + '" está repetido'); return; }
      if (!h) { errores.push('Fila ' + fila + ': la hora "' + r.hora + '" no se entiende (usa 9:30)'); return; }
      if (REGLAS.indexOf(regla) < 0) { errores.push('Fila ' + fila + ': regla "' + r.regla + '" desconocida'); return; }
      var d = parseDias(r.dias);
      if (!d.length && (regla === '' || regla === 'ausencia')) { errores.push('Fila ' + fila + ': no tiene días'); return; }
      vistos[id] = 1;
      tareas.push({ id: id, n: String(r.tarea || id), h: h, d: d, foto: siNo(r.foto), p: Math.max(1, +r.importancia || 1), q: String(r.instrucciones || ''), regla: regla });
    });
    return { tareas: tareas, errores: errores };
  }
  function fechaTxt(v) { var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : ''; }
  /* ajustes: objeto clave/valor de la hoja -> ajustes con valores por defecto */
  function normAjustes(a) {
    a = a || {};
    var fest = String(a.festivos || '').split(/[\s,;]+/).map(function (x) {
      var m = x.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); return m ? m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]) : null;
    }).filter(Boolean);
    var tiers = [];
    [1, 2, 3, 4].forEach(function (i) {
      var dv = a['bono_' + i + '_desde'], mv = a['bono_' + i + '_monto'];
      if (dv !== undefined && dv !== '' && +dv > 0 && +mv >= 0) tiers.push({ min: +dv, m: +mv });
    });
    if (!tiers.length) tiers = [{ min: 95, m: 1000 }, { min: 90, m: 700 }, { min: 85, m: 400 }];
    tiers.sort(function (x, y) { return y.min - x.min; });
    return {
      nombre: String(a.nombre || ''),
      inicio: fechaTxt(a.inicio) || '2026-12-14',
      jardinBase: fechaTxt(a.jardinero_base) || '2026-12-17',
      jardinCada: +a.jardinero_cada_dias > 0 ? +a.jardinero_cada_dias : 21,
      festivos: fest,
      tiers: tiers,
      tardesMax: a.tardes_max === '' || a.tardes_max === undefined ? 2 : +a.tardes_max,
      graciaHasta: String(a.mes_de_prueba_hasta || '').slice(0, 7)
    };
  }

  /* ---------- calendario ---------- */
  function esHabil(f, aj) { var w = diaSemana(f); return w >= 1 && w <= 5 && aj.festivos.indexOf(f) < 0; }
  function sigHabil(f, aj) { var x = f, i = 0; while (!esHabil(x, aj) && i++ < 30) x = addD(x, 1); return x; }
  function prevHabil(f, n, aj) { var x = f, k = 0, i = 0; while (k < n && i++ < 60) { x = addD(x, -1); if (esHabil(x, aj)) k++; } return x; }
  /* compra de la quincena: primer día hábil a partir del 1 y del 16 (si cae en festivo o fin de semana, se recorre) */
  function esQuincena(f, aj) {
    var d = parse(f), y = d.getFullYear(), m = d.getMonth();
    return [new Date(y, m, 1), new Date(y, m, 16), new Date(y, m - 1, 16)].map(ymd)
      .some(function (c) { return sigHabil(c, aj) === f; });
  }
  /* jardinero: cada N días desde la fecha base; si cae en día no hábil, pasa al siguiente hábil */
  function visitasCerca(f, aj) {
    var cada = aj.jardinCada, k0 = Math.floor(diasEntre(aj.jardinBase, f) / cada), out = [];
    for (var k = k0 - 1; k <= k0 + 2; k++) if (k >= 0) out.push(sigHabil(addD(aj.jardinBase, k * cada), aj));
    return out;
  }
  function esVisitaJardin(f, aj) { return visitasCerca(f, aj).indexOf(f) >= 0; }
  function esConfirmarJardin(f, aj) { return visitasCerca(f, aj).some(function (v) { return v > f && prevHabil(v, 2, aj) === f; }); }
  function proximasVisitas(desde, n, aj) {
    var out = [], f = desde;
    for (var i = 0; i < 400 && out.length < n; i++) { if (esVisitaJardin(f, aj)) out.push(f); f = addD(f, 1); }
    return out;
  }
  function tareasDe(f, tareas, aj, aus) {
    if (!esHabil(f, aj)) return [];
    var w = diaSemana(f);
    return tareas.filter(function (t) {
      if (t.regla === 'quincena') return esQuincena(f, aj);
      if (t.regla === 'jardinero') return esVisitaJardin(f, aj);
      if (t.regla === 'jardinero-confirmar') return esConfirmarJardin(f, aj);
      if (t.d.indexOf(w) < 0) return false;
      if (t.regla === 'ausencia') return (aus || []).indexOf(f) >= 0;
      return true;
    }).sort(function (a, b) { return a.h < b.h ? -1 : a.h > b.h ? 1 : 0; });
  }

  /* ---------- eventos -> estado ----------
     Cada toque es un evento que nunca se borra: hecha | anulada | ausencia | ausencia-quitar | platillo.
     La primera «hecha» manda (un doble toque no cambia la hora); «anulada» (ref = op) la quita. */
  function consolidar(eventos) {
    var reg = {}, aus = {}, plat = [], anulados = {};
    var ev = (eventos || []).slice().sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    ev.forEach(function (e) { if (e.tipo === 'anulada' && e.ref) anulados[e.ref] = e; });
    ev.forEach(function (e) {
      if (e.tipo === 'hecha') {
        if (anulados[e.op]) return;
        var k = e.f + '|' + e.t;
        if (!reg[k]) reg[k] = e;
      } else if (e.tipo === 'ausencia') aus[e.f] = 1;
      else if (e.tipo === 'ausencia-quitar') delete aus[e.f];
      else if (e.tipo === 'platillo' && e.nota && !anulados[e.op]) plat.push({ op: e.op, n: e.nota, ts: e.ts });
    });
    return { reg: reg, aus: Object.keys(aus).sort(), platillos: plat, anulados: anulados };
  }
  function limite(f, h) { var d = parse(f), p = h.split(':'); d.setHours(+p[0], +p[1], 0, 0); return d.getTime(); }
  function estado(reg, f, t, now) {
    var r = reg[f + '|' + t.id], lim = limite(f, t.h);
    if (r) return r.ts <= lim + MIN ? 'ok' : 'late';
    return now > lim ? 'miss' : 'pend';
  }
  function puedeCorregir(r, now) { return !!r && now - r.ts <= CORREGIR_MIN * MIN; }

  /* ---------- puntaje y bono ----------
     A tiempo = 1, tarde = 0.5, sin hacer = 0, multiplicado por la importancia de la tarea. */
  function puntaje(desde, hasta, ctx) {
    var gan = 0, pos = 0, porT = {}, tardes = 0, desTot = 0, desOk = 0;
    var hoy = ymd(new Date(ctx.now));
    for (var f = desde; f <= hasta; f = addD(f, 1)) {
      if (f > hoy) break;
      if (f < ctx.aj.inicio) continue;
      tareasDe(f, ctx.tareas, ctx.aj, ctx.aus).forEach(function (t) {
        var s = estado(ctx.reg, f, t, ctx.now);
        if (s === 'pend') return;
        var v = s === 'ok' ? 1 : s === 'late' ? 0.5 : 0;
        gan += v * t.p; pos += t.p;
        var k = porT[t.id] || (porT[t.id] = { t: t, g: 0, n: 0 });
        k.g += v; k.n++;
        if (t.id === 'desayuno') { desTot++; if (s === 'ok') desOk++; else tardes++; }
      });
    }
    return { pct: pos ? gan / pos * 100 : null, porT: porT, tardes: tardes, desTot: desTot, desOk: desOk };
  }
  function bono(p, aj, mes) {
    var tiers = aj.tiers, prueba = !!(mes && aj.graciaHasta && mes <= aj.graciaHasta);
    if (p.pct === null) return { m: 0, i: -1, prueba: prueba, bajo: false };
    var i = -1;
    for (var j = 0; j < tiers.length; j++) if (p.pct >= tiers[j].min) { i = j; break; }
    var bajo = i >= 0 && p.tardes > aj.tardesMax;
    if (bajo) i++;
    if (i >= tiers.length) i = -1;
    return { m: i >= 0 ? tiers[i].m : 0, i: i, prueba: prueba, bajo: bajo };
  }

  var L = {
    pad: pad, ymd: ymd, parse: parse, addD: addD, diaSemana: diaSemana,
    parseDias: parseDias, parseHora: parseHora, normTareas: normTareas, normAjustes: normAjustes,
    esHabil: esHabil, sigHabil: sigHabil, prevHabil: prevHabil, esQuincena: esQuincena,
    esVisitaJardin: esVisitaJardin, esConfirmarJardin: esConfirmarJardin, proximasVisitas: proximasVisitas,
    tareasDe: tareasDe, consolidar: consolidar, limite: limite, estado: estado, puedeCorregir: puedeCorregir,
    puntaje: puntaje, bono: bono, CORREGIR_MIN: CORREGIR_MIN
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
  else root.Logica = L;
})(typeof globalThis !== 'undefined' ? globalThis : this);
