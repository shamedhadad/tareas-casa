/* Tareas de casa — interfaz. Todo lo que se toca se guarda primero en el teléfono (cola) y se envía
   cuando hay señal. Nada se borra: corregir agrega un evento «anulada». Sin datos personales en este archivo. */
(function () {
  'use strict';
  var L = window.Logica;
  var K = { cfg: 'casa1_cfg', datos: 'casa1_datos', cola: 'casa1_cola', off: 'casa1_off', pend: 'casa1_pend' };
  var DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var CHK = '<svg class="chk" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1E4A72"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* ---------- almacenamiento local ---------- */
  function leer(k, def) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function $(s) { return document.querySelector(s); }
  function esc(v) { return String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nuevoId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* liga: #a=<id implementación o URL>&k=<token>. Se guarda y se quita de la barra de direcciones. */
  var cfg = leer(K.cfg, null);
  function leerLiga() {
    var h = location.hash.slice(1), q = {};
    if (!h) return false;
    h.split('&').forEach(function (p) { var i = p.indexOf('='); if (i > 0) q[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); });
    if (q.a && q.k) {
      if (!cfg || cfg.k !== q.k) { localStorage.removeItem(K.datos); }
      cfg = { a: q.a, k: q.k }; guardar(K.cfg, cfg);
    }
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* sin historial */ }
    return !!(q.a && q.k);
  }
  leerLiga();
  function urlApi() { return /^https?:\/\//.test(cfg.a) ? cfg.a : 'https://script.google.com/macros/s/' + encodeURIComponent(cfg.a) + '/exec'; }

  var D = leer(K.datos, null);          // última copia del servidor
  var cola = leer(K.cola, []);          // toques sin confirmar
  var offset = +leer(K.off, 0) || 0;    // diferencia reloj del servidor - reloj del celular
  var red = { estado: '', ultimo: 0, error: '' };
  var vista = 'hoy', preview = false, semOff = 0, mesOff = 0, enviando = false, cargando = false;
  var bloqueo = {};                     // evita doble toque mientras se procesa
  var fotos = {};                       // id -> dataURL (solo dueño, en memoria)
  function ahora() { return Date.now() + offset; }
  function hoyF() { return L.ymd(new Date(ahora())); }
  function hm(ts) { var d = new Date(ts); return d.getHours() + ':' + L.pad(d.getMinutes()); }
  function hora(h) { return h.replace(/^0/, ''); }
  function largo(f) { var d = L.parse(f); return DIAS[d.getDay()] + ' ' + d.getDate() + ' de ' + MESES[d.getMonth()]; }

  function toast(t) { var e = $('#toast'); e.textContent = t; e.classList.remove('hide'); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.add('hide'); }, 3500); }

  /* ---------- estado derivado ---------- */
  function ctx() {
    var aj = L.normAjustes(D.ajustes), nt = L.normTareas(D.tareas), mapa = {};
    (D.eventos || []).forEach(function (e) { mapa[e.op] = e; });
    cola.forEach(function (o) { if (!mapa[o.op]) mapa[o.op] = { op: o.op, f: o.f, t: o.t, tipo: o.tipo, ref: o.ref, nota: o.nota, ts: o.ts, tsCel: o.tsCel, local: true, conFoto: !!o.fotoB64 }; });
    var ev = Object.keys(mapa).map(function (k) { return mapa[k]; });
    var c = L.consolidar(ev);
    return { aj: aj, tareas: nt.tareas, errores: nt.errores, reg: c.reg, aus: c.aus, plat: c.platillos, now: ahora(), menu: D.menu || {} };
  }

  /* ---------- red ---------- */
  function conTiempo(p, ms) { return new Promise(function (ok, mal) { var t = setTimeout(function () { mal(new Error('tiempo')); }, ms); p.then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); mal(e); }); }); }
  function pedir(params) {
    var q = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    return conTiempo(fetch(urlApi() + '?' + q + '&k=' + encodeURIComponent(cfg.k), { cache: 'no-store', credentials: 'omit' }), 30000)
      .then(function (r) { return r.json(); });
  }
  function ajustarReloj(srv) { if (srv) { offset = srv - Date.now(); guardar(K.off, offset); } }
  function mezclar(eventos) {
    var mapa = {};
    (D.eventos || []).forEach(function (e) { mapa[e.op] = e; });
    (eventos || []).forEach(function (e) { mapa[e.op] = e; });
    D.eventos = Object.keys(mapa).map(function (k) { return mapa[k]; });
  }
  function cargar() {
    if (!cfg || cargando) return Promise.resolve();
    cargando = true;
    var p = { accion: 'inicio' };
    if (D && D.rol === 'dueno' && D.desde) p.desde = D.desde;
    return pedir(p).then(function (r) {
      cargando = false;
      if (r.error) { red.estado = 'error'; red.error = r.error; render(); return; }
      ajustarReloj(r.ahora);
      var viejos = D && D.rol === r.rol ? D.eventos : [];
      D = { rol: r.rol, tareas: r.tareas, ajustes: r.ajustes, menu: r.menu, hoja: r.hoja, vistoAyudante: r.vistoAyudante, desde: r.desde, eventos: viejos, actualizado: Date.now() };
      mezclar(r.eventos);
      if (D.rol === 'ayudante') { var lim = L.addD(hoyF(), -3); D.eventos = D.eventos.filter(function (e) { return e.f >= lim || ['platillo', 'anulada'].indexOf(e.tipo) >= 0; }); }
      guardar(K.datos, D);
      red.estado = 'ok'; red.ultimo = Date.now(); red.error = '';
      render(); enviar();
    }, function () { cargando = false; red.estado = 'sin'; render(); });
  }
  var trayendo = false;
  function cargarRango(desde) {
    if (!D || D.rol !== 'dueno' || desde >= D.desde || trayendo) return;
    trayendo = true;
    pedir({ accion: 'eventos', desde: desde, hasta: L.addD(D.desde, -1) }).then(function (r) {
      trayendo = false;
      if (r.error) return;
      mezclar(r.eventos); D.desde = desde; guardar(K.datos, D); render();
    }, function () { trayendo = false; toast('Sin conexión para traer ese mes'); });
  }
  function enviar() {
    if (!cfg || enviando || !cola.length) return;
    enviando = true;
    var conFoto = cola.filter(function (o) { return o.fotoB64; });
    var lote = cola.filter(function (o) { return !o.fotoB64; }).slice(0, 20);
    if (conFoto.length) lote.push(conFoto[0]);            // una foto por envío: más fácil con mala señal
    var cuerpo = JSON.stringify({ k: cfg.k, ops: lote });
    conTiempo(fetch(urlApi(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: cuerpo, credentials: 'omit' }), conFoto.length ? 90000 : 30000)
      .then(function (r) { return r.json(); })
      .then(function (r) {
        enviando = false;
        if (r.error) { red.estado = 'error'; red.error = r.error; render(); if (r.error !== 'liga') setTimeout(enviar, 30000); return; }
        ajustarReloj(r.ahora);
        var listos = {}; (r.guardados || []).concat(r.rechazados || []).forEach(function (op) { listos[op] = 1; });
        var confirmados = cola.filter(function (o) { return listos[o.op] && (r.guardados || []).indexOf(o.op) >= 0; })
          .map(function (o) { return { op: o.op, f: o.f, t: o.t, tipo: o.tipo, ref: o.ref, nota: o.nota, ts: o.ts, tsCel: o.tsCel, quien: D && D.rol, conFoto: !!o.fotoB64 }; });
        if ((r.rechazados || []).length) toast('Una corrección ya no se pudo hacer: pasaron más de ' + L.CORREGIR_MIN + ' minutos.');
        cola = cola.filter(function (o) { return !listos[o.op]; });
        guardar(K.cola, cola);
        if (D) { mezclar(confirmados); guardar(K.datos, D); }
        red.estado = 'ok'; red.ultimo = Date.now(); red.error = '';
        render();
        if (cola.length) setTimeout(enviar, 300);
      }, function () { enviando = false; red.estado = 'sin'; render(); setTimeout(enviar, 20000); });
  }
  window.addEventListener('online', function () { enviar(); cargar(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { enviar(); if (Date.now() - red.ultimo > 120000) cargar(); render(); } });

  /* ---------- registrar ---------- */
  function registrar(campos) {
    var o = { op: nuevoId(), ts: ahora(), tsCel: Date.now() };
    Object.keys(campos).forEach(function (k) { o[k] = campos[k]; });
    cola.push(o);
    if (!guardar(K.cola, cola)) {
      if (o.fotoB64) { delete o.fotoB64; o.nota = (o.nota ? o.nota + ' · ' : '') + 'la foto no cupo en el teléfono'; }
      if (!guardar(K.cola, cola)) { cola.pop(); toast('El teléfono está lleno. Avisa para que lo revisen.'); return null; }
    }
    render(); enviar();
    return o;
  }
  function marcar(f, t, extra) {
    var c = ctx();
    if (c.reg[f + '|' + t.id] || bloqueo[t.id]) return;  // doble toque: no hace nada
    bloqueo[t.id] = 1; setTimeout(function () { delete bloqueo[t.id]; }, 1500);
    var campos = { tipo: 'hecha', f: f, t: t.id };
    if (extra) Object.keys(extra).forEach(function (k) { campos[k] = extra[k]; });
    if (registrar(campos)) toast('¡Guardado! ' + t.n + ' a las ' + hm(ahora()));
  }

  /* ---------- fotos: se reducen a 800 px antes de guardarlas ---------- */
  function dibujar(src, w, h) {
    var s = Math.min(1, 800 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    var u = c.toDataURL('image/jpeg', 0.6); c.width = c.height = 0;
    return u;
  }
  function comprimir(file) {
    function porImagen() {
      return new Promise(function (ok) {
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () { var u = null; try { u = dibujar(img, img.naturalWidth, img.naturalHeight); } catch (e) { /* memoria */ } URL.revokeObjectURL(url); ok(u); };
        img.onerror = function () { URL.revokeObjectURL(url); ok(null); };
        img.src = url;
      });
    }
    if (!window.createImageBitmap) return porImagen();
    return createImageBitmap(file, { resizeWidth: 800, resizeQuality: 'medium' })
      .then(function (b) { var u = dibujar(b, b.width, b.height); if (b.close) b.close(); return u; }, porImagen);
  }
  $('#cam').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0], pend = leer(K.pend, null);
    e.target.value = '';
    if (!file || !pend) return;
    dialogo('<p>Guardando la foto…</p>', null);
    comprimir(file).then(function (u) {
      cerrar();
      localStorage.removeItem(K.pend);
      var c = ctx(), t = c.tareas.filter(function (x) { return x.id === pend.t; })[0];
      if (!t) return;
      if (!u) { toast('No se pudo leer la foto. Intenta otra vez.'); return; }
      marcar(pend.f, t, { fotoB64: u.split(',')[1] });
    });
  });
  function pedirFoto(f, t) {
    if (bloqueo['cam']) return;
    bloqueo['cam'] = 1; setTimeout(function () { delete bloqueo['cam']; }, 2000);
    guardar(K.pend, { f: f, t: t.id, ts: Date.now() });  // si el celular cierra la página al abrir la cámara, no se pierde la tarea
    $('#cam').click();
  }

  /* ---------- diálogo grande ---------- */
  function dialogo(html, botones) {
    var b = (botones || []).map(function (x, i) { return '<button class="go ' + (x.cls || '') + '" data-b="' + i + '">' + esc(x.t) + '</button>'; }).join('');
    $('#capa').innerHTML = '<div class="velo"><div class="dlg" role="dialog" aria-modal="true">' + html + b + '</div></div>';
    (botones || []).forEach(function (x, i) { $('#capa [data-b="' + i + '"]').onclick = function () { cerrar(); if (x.fn) x.fn(); }; });
  }
  function cerrar() { $('#capa').innerHTML = ''; }
  function hayDialogo() { return !!$('#capa').innerHTML; }

  /* ===================== pantalla de quien ayuda ===================== */
  var pantallaAyudante = 'hoy';
  function vistaAyudante() {
    var c = ctx(), f = hoyF(), ts = L.tareasDe(f, c.tareas, c.aj, c.aus), now = c.now;
    $('#hola').textContent = 'Hola' + (c.aj.nombre ? ', ' + c.aj.nombre : '');
    $('#fecha').textContent = 'Hoy es ' + largo(f);
    var hechas = ts.filter(function (t) { return c.reg[f + '|' + t.id]; });
    $('#bar').style.width = (ts.length ? hechas.length / ts.length * 100 : 0) + '%';
    if (pantallaAyudante === 'platillos') return vistaPlatillos(c);
    var h = estadoRed(true);
    var pend = leer(K.pend, null);
    if (pend && pend.f === f && Date.now() - pend.ts < 20 * 60000 && !c.reg[f + '|' + pend.t]) {
      var tp = ts.filter(function (x) { return x.id === pend.t; })[0];
      if (tp) h += '<div class="aviso mal">La foto de «' + esc(tp.n) + '» no se guardó. Tómala otra vez.</div>';
    }
    if (!ts.length) h += '<div class="aviso ok" style="font-size:20px">Hoy no hay tareas. ¡Descansa!</div>';
    var faltan = ts.filter(function (t) { return !c.reg[f + '|' + t.id]; });
    if (ts.length && !faltan.length) h += '<div class="aviso ok" style="font-size:20px"><b>¡Terminaste todo por hoy!</b> Gracias.</div>';
    if (faltan.length) {
      var t = faltan[0], vencida = now > L.limite(f, t.h);
      h += '<section class="ahora" aria-label="Ahora toca"><div class="et">AHORA TOCA</div>' +
        '<div class="hr">' + (vencida ? '<span class="vence">Antes de las ' + hora(t.h) + '</span>' : 'Antes de las ' + hora(t.h)) + '</div>' +
        '<div class="nm">' + esc(t.n) + '</div><div class="q">' + esc(t.q) + '</div>' +
        (t.id === 'desayuno' && c.menu[DIAS[L.diaSemana(f)]] ? '<div class="menu"><b>Menú de hoy:</b>\n' + esc(c.menu[DIAS[L.diaSemana(f)]]) + '</div>' : '') +
        botonTarea(t, true) + '</section>';
    }
    if (faltan.length > 1) {
      h += '<h2>Después</h2>' + faltan.slice(1).map(function (t) {
        var v = now > L.limite(f, t.h);
        return '<div class="fila"><div class="hr' + (v ? ' vence' : '') + '">' + hora(t.h) + '</div><div><div class="nm">' + esc(t.n) + '</div>' + (v ? '<div class="x vence">Ya pasó la hora</div>' : '') + '</div>' + botonTarea(t, false) + '</div>';
      }).join('');
    }
    if (hechas.length) {
      h += '<h2>Ya hechas</h2>' + hechas.slice().sort(function (a, b) { return c.reg[f + '|' + b.id].ts - c.reg[f + '|' + a.id].ts; }).map(function (t) {
        var r = c.reg[f + '|' + t.id], tarde = r.ts > L.limite(f, t.h) + 60000;
        return '<div class="fila hecha"><div class="hr">' + hm(r.ts) + '</div><div><div class="nm">' + esc(t.n) + '</div>' +
          '<div class="ok">' + CHK + ' Guardado' + (tarde ? ' <span class="tarde">(tarde)</span>' : '') + (r.local ? ' · <span class="muted">por enviar</span>' : '') + '</div></div>' +
          (L.puedeCorregir(r, now) && !preview ? '<button class="corr" data-corr="' + esc(t.id) + '">Corregir</button>' : '<span></span>') + '</div>';
      }).join('');
    }
    h += '<p style="margin-top:28px"><button class="btn" id="irPlat" style="width:100%">Anotar platillos que sé hacer</button></p>';
    if (preview) h = '<p><button class="btn" id="volver">‹ Volver al tablero</button> <span class="muted small">Vista previa: los botones no guardan</span></p>' + h;
    $('#main').innerHTML = h;
    var tareaDe = function (id) { return c.tareas.filter(function (x) { return x.id === id; })[0]; };
    Array.prototype.forEach.call(document.querySelectorAll('[data-hecha]'), function (b) {
      b.onclick = function () {
        if (preview) return toast('Vista previa');
        var t = tareaDe(b.getAttribute('data-hecha'));
        if (!t) return;
        b.disabled = true;
        if (t.foto) pedirFoto(f, t); else marcar(f, t);
        setTimeout(function () { b.disabled = false; }, 1500);
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-sinfoto]'), function (b) {
      b.onclick = function () {
        if (preview) return toast('Vista previa');
        var t = tareaDe(b.getAttribute('data-sinfoto'));
        dialogo('<p>¿Marcar «' + esc(t.n) + '» sin foto?</p><div class="muted" style="margin:-8px 0 14px">Quedará anotado que fue sin foto.</div>', [
          { t: 'Sí, marcar sin foto', fn: function () { marcar(f, t, { nota: 'sin foto' }); } },
          { t: 'No, voy a tomar la foto', cls: 'gris' }]);
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-corr]'), function (b) {
      b.onclick = function () {
        var t = tareaDe(b.getAttribute('data-corr')), r = ctx().reg[f + '|' + t.id];
        if (!r) return;
        dialogo('<p>¿Quitar la marca de «' + esc(t.n) + '»?</p><div class="muted" style="margin:-8px 0 14px">Úsalo solo si la marcaste por error.</div>', [
          { t: 'No, dejarla', cls: 'gris' },
          { t: 'Sí, quitar la marca', cls: 'rojo', fn: function () { if (registrar({ tipo: 'anulada', f: f, t: t.id, ref: r.op })) toast('Se quitó la marca'); } }]);
      };
    });
    var ip = $('#irPlat'); if (ip) ip.onclick = function () { pantallaAyudante = 'platillos'; render(); window.scrollTo(0, 0); };
    var vv = $('#volver'); if (vv) vv.onclick = function () { preview = false; render(); };
  }
  function botonTarea(t, grande) {
    var id = esc(t.id);
    if (grande) return t.foto
      ? '<button class="go foto" data-hecha="' + id + '">Tomar foto y terminar</button><button class="sin" data-sinfoto="' + id + '">No puedo tomar foto</button>'
      : '<button class="go" data-hecha="' + id + '">Ya quedó</button>';
    return '<button class="chico' + (t.foto ? ' foto' : '') + '" data-hecha="' + id + '">' + (t.foto ? 'Foto' : 'Ya quedó') + '</button>';
  }
  function vistaPlatillos(c) {
    var h = '<p><button class="btn" id="volverL">‹ Regresar a mis tareas</button></p><h2>Platillos que sé hacer</h2>' +
      '<p class="muted">Escribe uno y toca «Agregar». Con esto se arma el menú.</p>' +
      '<input type="text" id="platIn" maxlength="80" placeholder="Ej. Huevos a la mexicana" autocomplete="off">' +
      '<p><button class="go" id="platAdd">Agregar</button></p><div class="chips">' +
      c.plat.map(function (p) { return '<span class="chip">' + esc(p.n) + '<button aria-label="Quitar ' + esc(p.n) + '" data-pq="' + esc(p.op) + '">×</button></span>'; }).join('') + '</div>';
    $('#main').innerHTML = h;
    $('#volverL').onclick = function () { pantallaAyudante = 'hoy'; render(); };
    var add = function () {
      var v = $('#platIn').value.trim();
      if (!v || preview) return;
      if (registrar({ tipo: 'platillo', f: hoyF(), t: '', nota: v })) { toast('Agregado'); }
    };
    $('#platAdd').onclick = add;
    $('#platIn').onkeydown = function (e) { if (e.key === 'Enter') add(); };
    Array.prototype.forEach.call(document.querySelectorAll('[data-pq]'), function (b) {
      b.onclick = function () {
        var op = b.getAttribute('data-pq');
        dialogo('<p>¿Quitar este platillo?</p>', [{ t: 'No', cls: 'gris' }, { t: 'Sí, quitar', cls: 'rojo', fn: function () { registrar({ tipo: 'anulada', f: hoyF(), t: '', ref: op }); } }]);
      };
    });
  }
  function estadoRed(paraAyudante) {
    var n = cola.length;
    if (red.error === 'liga') return '<div class="aviso mal">Esta liga ya no funciona. Pide la liga nueva.</div>';
    if (n) return '<div class="aviso">' + (red.estado === 'sin' ? 'Sin señal. ' : '') + 'Lo que marcaste está guardado en el teléfono. ' + (n === 1 ? 'Falta enviar 1.' : 'Faltan enviar ' + n + '.') + ' Se envía solo.</div>';
    if (red.estado === 'sin' && !paraAyudante) return '<div class="aviso">Sin conexión. Datos de las ' + (D.actualizado ? hm(D.actualizado) : '—') + '.</div>';
    if (red.estado === 'error' && !paraAyudante) return '<div class="aviso mal">El servidor no respondió bien (' + esc(red.error) + '). Se reintentará.</div>';
    return '';
  }

  /* ===================== tablero del dueño ===================== */
  var TABS = [['hoy', 'Hoy'], ['semana', 'Semana'], ['mes', 'Mes y bono'], ['mas', 'Más']];
  var ST = { ok: 'A tiempo', late: 'Tarde', miss: 'No se hizo', pend: 'Pendiente' };
  function dot(s) { return '<span class="dot s-' + s + '" title="' + ST[s] + '" aria-label="' + ST[s] + '"></span>'; }
  function leyenda() { return '<div class="leyenda">' + Object.keys(ST).map(function (k) { return '<span>' + dot(k) + ' ' + ST[k] + '</span>'; }).join('') + '</div>'; }
  function tabs() {
    var n = $('#tabs'); n.classList.remove('hide');
    n.innerHTML = TABS.map(function (x) { return '<button aria-selected="' + (vista === x[0]) + '" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('');
    Array.prototype.forEach.call(n.querySelectorAll('button'), function (b) { b.onclick = function () { vista = b.getAttribute('data-v'); render(); window.scrollTo(0, 0); }; });
  }
  function banderas(r) {
    var out = '';
    if (r.nota) out += '<span class="flag">' + esc(r.nota) + '</span>';
    if (r.tsCel && Math.abs(r.ts - r.tsCel) > 10 * 60000) out += '<span class="flag">reloj del celular desfasado</span>';
    if (r.tsSrv && r.tsSrv - r.ts > 15 * 60000) out += '<span class="flag i">llegó ' + hm(r.tsSrv) + ' (sin señal)</span>';
    if (r.local) out += '<span class="flag i">por enviar</span>';
    return out;
  }
  function vHoy(c) {
    var f = hoyF(), ts = L.tareasDe(f, c.tareas, c.aj, c.aus), aus = c.aus.indexOf(f) >= 0, cuenta = { ok: 0, late: 0, miss: 0, pend: 0 };
    var antes = f < c.aj.inicio, est = function (t) { var s = L.estado(c.reg, f, t, c.now); return antes && s === 'miss' ? 'pend' : s; };
    ts.forEach(function (t) { cuenta[est(t)]++; });
    var des = c.reg[f + '|desayuno'];
    var visto = D.vistoAyudante ? Math.round((Date.now() - D.vistoAyudante) / 60000) : null;
    var h = estadoRed(false) + '<div class="row" style="justify-content:space-between"><h2 style="margin:10px 0">Checklist de hoy</h2>' +
      '<button class="btn' + (aus ? ' on' : '') + '" id="aus">' + (aus ? 'Hoy no desayuno aquí ✓' : 'Hoy no desayuno aquí') + '</button></div>' +
      '<div class="kpis"><div class="kpi"><b>' + (cuenta.ok + cuenta.late) + '/' + ts.length + '</b><span>hechas</span></div>' +
      '<div class="kpi"><b>' + (des ? hm(des.ts) : '—') + '</b><span>desayuno (meta 9:30)</span></div>' +
      '<div class="kpi"><b>' + cuenta.miss + '</b><span>vencidas sin hacer</span></div>' +
      '<div class="kpi"><b>' + (visto === null ? '—' : visto < 60 ? visto + ' min' : Math.round(visto / 60) + ' h') + '</b><span>desde que su celular se conectó</span></div></div>' +
      (antes ? '<p class="small muted">Día de práctica: el conteo empieza el ' + esc(largo(c.aj.inicio)) + '.</p>' : '') +
      leyenda() + '<div class="scroll"><table><thead><tr><th>Límite</th><th>Tarea</th><th>Estado</th><th>Foto</th></tr></thead><tbody>' +
      (ts.length ? ts.map(function (t) {
        var s = est(t), r = c.reg[f + '|' + t.id];
        return '<tr><td>' + hora(t.h) + '</td><td>' + esc(t.n) + (r ? '<br>' + banderas(r) : '') + '</td><td style="white-space:nowrap">' + dot(s) + ' ' + (r ? hm(r.ts) : '') + '</td><td>' + celdaFoto(r, t) + '</td></tr>';
      }).join('') : '<tr><td colspan="4">Hoy no hay tareas.</td></tr>') + '</tbody></table></div>';
    $('#main').innerHTML = h;
    $('#aus').onclick = function () { registrar({ tipo: aus ? 'ausencia-quitar' : 'ausencia', f: f, t: '' }); };
    cargarFotos();
  }
  function celdaFoto(r, t) {
    if (!r) return t.foto ? '<span class="small muted">pide foto</span>' : '';
    if (r.foto) return '<a href="#" data-ver="' + esc(r.foto) + '"><img class="th" data-foto="' + esc(r.foto) + '" alt="Foto: ' + esc(t.n) + '"' + (fotos[r.foto] ? ' src="' + fotos[r.foto] + '"' : '') + '></a>';
    if (r.conFoto) return '<span class="small muted">subiendo…</span>';
    return t.foto ? '<span class="flag">sin foto</span>' : '';
  }
  var bajando = false;
  function cargarFotos() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-ver]'), function (a) {
      a.onclick = function (e) { e.preventDefault(); var id = a.getAttribute('data-ver'); if (fotos[id]) dialogo('<img src="' + fotos[id] + '" alt="Foto" style="width:100%;border-radius:12px;margin-bottom:12px">', [{ t: 'Cerrar', cls: 'gris' }]); };
    });
    if (bajando) return;
    var falta = Array.prototype.filter.call(document.querySelectorAll('img[data-foto]'), function (i) { return !fotos[i.getAttribute('data-foto')]; })[0];
    if (!falta) return;
    var id = falta.getAttribute('data-foto');
    bajando = true;
    pedir({ accion: 'foto', id: id }).then(function (r) {
      bajando = false;
      if (r.b64) { fotos[id] = 'data:' + (r.mime || 'image/jpeg') + ';base64,' + r.b64; Array.prototype.forEach.call(document.querySelectorAll('img[data-foto="' + id + '"]'), function (i) { i.src = fotos[id]; }); }
      else fotos[id] = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
      cargarFotos();
    }, function () { bajando = false; });
  }
  function lunes(off) { var f = hoyF(), w = L.diaSemana(f) || 7; return L.addD(f, 1 - w + off * 7); }
  function vSemana(c) {
    var L0 = lunes(semOff), fs = [0, 1, 2, 3, 4].map(function (i) { return L.addD(L0, i); });
    if (fs[0] < D.desde) cargarRango(L.addD(fs[0], -L.parse(fs[0]).getDate() + 1));
    var ids = {}, lista = [];
    fs.forEach(function (f) { L.tareasDe(f, c.tareas, c.aj, c.aus).forEach(function (t) { if (!ids[t.id]) { ids[t.id] = 1; lista.push(t); } }); });
    lista.sort(function (a, b) { return a.h < b.h ? -1 : 1; });
    var p = L.puntaje(fs[0], fs[4], c), d0 = L.parse(L0);
    var h = '<div class="row" style="justify-content:space-between"><h2 style="margin:10px 0">Semana del ' + d0.getDate() + ' de ' + MESES[d0.getMonth()] + '</h2><div class="row"><button class="btn" id="ant">‹ Anterior</button><button class="btn" id="sig">Siguiente ›</button></div></div>' +
      '<div class="kpis"><div class="kpi"><b>' + (p.pct === null ? '—' : Math.round(p.pct) + '%') + '</b><span>cumplimiento</span></div><div class="kpi"><b>' + p.desOk + '/' + p.desTot + '</b><span>desayunos a tiempo</span></div></div>' +
      leyenda() + '<div class="scroll"><table><thead><tr><th>Tarea</th>' + fs.map(function (f) { return '<th class="c">' + DIAS[L.diaSemana(f)].slice(0, 3) + '<br>' + L.parse(f).getDate() + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (lista.length ? lista.map(function (t) {
        return '<tr><td>' + esc(t.n) + ' <span class="small muted">' + hora(t.h) + '</span></td>' + fs.map(function (f) {
          var aplica = f >= c.aj.inicio && L.tareasDe(f, c.tareas, c.aj, c.aus).indexOf(t) >= 0;
          return '<td class="c">' + (aplica ? dot(L.estado(c.reg, f, t, c.now)) : '') + '</td>';
        }).join('') + '</tr>';
      }).join('') : '<tr><td colspan="6">Sin tareas esta semana.</td></tr>') + '</tbody></table></div>' +
      (fs[0] < c.aj.inicio ? '<p class="small muted">Los días antes del ' + esc(largo(c.aj.inicio)) + ' no cuentan.</p>' : '');
    $('#main').innerHTML = h;
    $('#ant').onclick = function () { semOff--; render(); };
    $('#sig').onclick = function () { semOff++; render(); };
  }
  function vMes(c) {
    var d = L.parse(hoyF()); d.setDate(1); d.setMonth(d.getMonth() + mesOff);
    var ini = L.ymd(d), fin = L.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)), mes = ini.slice(0, 7);
    if (ini < D.desde) cargarRango(ini);
    var p = L.puntaje(ini, fin, c), bn = L.bono(p, c.aj, mes), tiers = c.aj.tiers;
    var nom = MESES[d.getMonth()]; nom = nom.charAt(0).toUpperCase() + nom.slice(1) + ' ' + d.getFullYear();
    var h = '<div class="row" style="justify-content:space-between"><h2 style="margin:10px 0">' + nom + '</h2><div class="row"><button class="btn" id="ant">‹ Anterior</button><button class="btn" id="sig">Siguiente ›</button></div></div>' +
      (bn.prueba ? '<div class="aviso">Mes de prueba: el bono se muestra como referencia, sin descuentos.</div>' : '') +
      '<div class="kpis"><div class="kpi"><b>' + (p.pct === null ? '—' : p.pct.toFixed(1) + '%') + '</b><span>cumplimiento</span></div>' +
      '<div class="kpi"><b>$' + bn.m.toLocaleString('es-MX') + '</b><span>bono que va ganando</span></div>' +
      '<div class="kpi"><b>' + p.desOk + '/' + p.desTot + '</b><span>desayunos a tiempo</span></div>' +
      '<div class="kpi"><b>' + p.tardes + '</b><span>desayunos tarde (tope ' + c.aj.tardesMax + ')</span></div></div>' +
      '<h2>Niveles</h2><div class="tier">' + tiers.map(function (t, i) { return '<div class="' + (i === bn.i ? 'on' : '') + '"><b>$' + t.m.toLocaleString('es-MX') + '</b><br><span class="small muted">desde ' + t.min + '%</span></div>'; }).join('') +
      '<div class="' + (bn.i < 0 ? 'on' : '') + '"><b>$0</b><br><span class="small muted">menos de ' + tiers[tiers.length - 1].min + '%</span></div></div>' +
      (bn.bajo ? '<p class="small"><b>Bajó un nivel</b> por pasar el tope de desayunos tarde.</p>' : '') +
      '<p class="small muted">Cada tarea cuenta completa si se hizo a tiempo y la mitad si fue tarde. Las importantes (desayuno, sala de juntas, terraza, compras) pesan más.</p>';
    var filas = Object.keys(p.porT).map(function (k) { return p.porT[k]; }).sort(function (a, b) { return a.g / a.n - b.g / b.n; });
    h += '<h2>Por tarea</h2>' + (filas.length ? filas.map(function (r) {
      var v = r.g / r.n * 100;
      return '<div class="hb"><span>' + esc(r.t.n) + '</span><span class="tr"><i style="width:' + v + '%' + (v < 85 ? ';background:#F07E22' : '') + '"></i></span><span class="v">' + Math.round(v) + '%</span></div>';
    }).join('') : '<p class="muted">Todavía no hay tareas vencidas este mes.</p>');
    $('#main').innerHTML = h;
    $('#ant').onclick = function () { mesOff--; render(); };
    $('#sig').onclick = function () { mesOff++; render(); };
  }
  function vMas(c) {
    var h = '<h2>Editar tareas, menú, festivos y bono</h2><p>Todo se cambia en tu hoja de Google. La app toma los cambios la próxima vez que se abre.</p>' +
      (D.hoja && /^https:\/\/docs\.google\.com\//.test(D.hoja) ? '<p><a class="btn" style="display:inline-flex;align-items:center;text-decoration:none" href="' + esc(D.hoja) + '" target="_blank" rel="noopener noreferrer">Abrir la hoja</a></p>' : '') +
      (c.errores.length ? '<div class="aviso mal">Filas de «Tareas» que la app no pudo leer (se saltan):<br>' + c.errores.map(esc).join('<br>') + '</div>' : '<p class="small muted">Las ' + c.tareas.length + ' tareas activas de la hoja se leen bien.</p>') +
      '<h2>Próximas visitas del jardinero</h2><p>' + L.proximasVisitas(hoyF(), 3, c.aj).map(function (f) { return esc(largo(f)); }).join(' · ') + '</p>' +
      '<h2>Platillos que anotó</h2>' + (c.plat.length ? '<div class="chips">' + c.plat.map(function (p) { return '<span class="chip" style="padding-right:14px">' + esc(p.n) + '</span>'; }).join('') + '</div>' : '<p class="muted">Todavía no anota ninguno.</p>') +
      '<h2>Herramientas</h2><div class="row"><button class="btn" id="prev">Ver su pantalla</button><button class="btn" id="act">Actualizar ahora</button></div>' +
      '<p class="small muted">Última actualización: ' + (D.actualizado ? hm(D.actualizado) : '—') + '. Ajuste de reloj del servidor: ' + Math.round(offset / 1000) + ' s.</p>';
    $('#main').innerHTML = h;
    $('#prev').onclick = function () { preview = true; render(); window.scrollTo(0, 0); };
    $('#act').onclick = function () { cargar().then(function () { toast('Actualizado'); }); };
  }

  /* ===================== render ===================== */
  function render() {
    if (!cfg) { $('#main').innerHTML = '<div class="aviso mal">Para usar la app abre la liga que te mandaron.</div>'; return; }
    if (!D || !D.tareas) {
      $('#main').innerHTML = red.error === 'liga' ? estadoRed(true) : red.estado === 'sin'
        ? '<div class="aviso">No hay señal. La primera vez se necesita internet. Se intentará otra vez.</div>' : '<p class="muted">Cargando…</p>';
      return;
    }
    if (D.rol !== 'dueno' || preview) { $('#tabs').classList.add('hide'); return vistaAyudante(); }
    var c = ctx(), f = hoyF(), ts = L.tareasDe(f, c.tareas, c.aj, c.aus), n = ts.filter(function (t) { return c.reg[f + '|' + t.id]; }).length;
    $('#hola').textContent = 'Tareas de casa'; $('#fecha').textContent = 'Hoy es ' + largo(f) + (ts.length ? ' · ' + n + ' de ' + ts.length + ' hechas' : '');
    $('#bar').style.width = (ts.length ? n / ts.length * 100 : 0) + '%';
    tabs();
    ({ hoy: vHoy, semana: vSemana, mes: vMes, mas: vMas })[vista](c);
  }
  /* cada minuto se refresca (cambia «ya pasó la hora» y el día a medianoche), salvo si hay un diálogo o se está escribiendo */
  setInterval(function () {
    var a = document.activeElement;
    if (hayDialogo() || (a && /INPUT|TEXTAREA/.test(a.tagName))) return;
    render();
    if (cola.length) enviar();
  }, 60000);
  setInterval(function () { if (!document.hidden) cargar(); }, 10 * 60000);

  window.addEventListener('hashchange', function () { if (leerLiga()) { D = leer(K.datos, null); fotos = {}; render(); cargar(); } });
  render();
  cargar();
  enviar();
  if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { /* sin SW */ }); });
})();
