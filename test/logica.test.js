// Pruebas de la lógica pura. Correr con:  node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logica.js');

const FILAS = [
  { id: 'sala_juntas', tarea: 'Sala de juntas lista', hora: '9:00', dias: 'L M Mi J V', foto: 'sí', importancia: 2 },
  { id: 'desayuno', tarea: 'Desayuno servido', hora: '09:30', dias: 'todos', foto: 'sí', importancia: 3 },
  { id: 'porcion', tarea: 'Apartar porción', hora: '9:45', dias: 'L M Mi J V', regla: 'ausencia' },
  { id: 'cochera', tarea: 'Cochera', hora: '12:30', dias: 'Ma' },
  { id: 'alta_mie', tarea: 'Planta alta: repaso', hora: '13:00', dias: 'Mi', importancia: 2 },
  { id: 'compra', tarea: 'Compra de la quincena', hora: '13:30', regla: 'quincena', foto: 'sí' },
  { id: 'jard_conf', tarea: 'Confirmar jardinero', hora: '12:00', regla: 'jardinero-confirmar' },
  { id: 'jardinero', tarea: 'Jardinero', hora: '13:30', regla: 'Jardinero' },
  { id: 'vieja', tarea: 'Inactiva', hora: '10:00', dias: 'L', activa: 'no' },
];
const aj = (x) => L.normAjustes(Object.assign({ inicio: '2026-12-14', jardinero_base: '2026-12-17' }, x || {}));
const tareas = L.normTareas(FILAS).tareas;
const ids = (f, a, aus) => L.tareasDe(f, tareas, a || aj(), aus).map(t => t.id);
const ts = (f, h) => L.limite(f, L.parseHora(h));

test('lee días en varias formas', () => {
  assert.deepEqual(L.parseDias('L M Mi J V'), [1, 2, 3, 4, 5]);
  assert.deepEqual(L.parseDias('lunes, jueves'), [1, 4]);
  assert.deepEqual(L.parseDias('Miércoles'), [3]);
  assert.deepEqual(L.parseDias(''), [1, 2, 3, 4, 5]);
});

test('filas con error se saltan y se reportan, sin romper', () => {
  const r = L.normTareas([
    { id: 'a', tarea: 'A', hora: '25:00', dias: 'L' },
    { id: 'b', tarea: 'B', hora: '9:00', dias: 'L' },
    { id: 'b', tarea: 'B otra', hora: '9:00', dias: 'L' },
    { id: 'c', tarea: 'C', hora: '9:00', dias: 'L', regla: 'luna' },
  ]);
  assert.deepEqual(r.tareas.map(t => t.id), ['b']);
  assert.equal(r.errores.length, 3);
  assert.ok(!tareas.some(t => t.id === 'vieja'), 'la tarea inactiva no aparece');
});

test('fin de semana y festivo no tienen tareas', () => {
  assert.deepEqual(ids('2026-12-12'), []); // sábado
  assert.deepEqual(ids('2026-12-14', aj({ festivos: '2026-12-14' })), []);
});

test('tareas del día ordenadas por hora y por día de la semana', () => {
  assert.deepEqual(ids('2026-12-15'), ['sala_juntas', 'desayuno', 'jard_conf', 'cochera']); // martes; confirma jardinero del jueves 17
  assert.deepEqual(ids('2026-12-16'), ['sala_juntas', 'desayuno', 'alta_mie', 'compra']); // miércoles 16 = quincena
});

test('porción solo cuando el dueño no está', () => {
  assert.ok(!ids('2026-12-14').includes('porcion'));
  assert.ok(ids('2026-12-14', aj(), ['2026-12-14']).includes('porcion'));
});

test('compra de la quincena se recorre al siguiente día hábil', () => {
  const a = aj({ festivos: '2027-01-01' });
  assert.ok(!L.esQuincena('2027-01-01', a)); // viernes festivo
  assert.ok(L.esQuincena('2027-01-04', a)); // lunes
  assert.ok(L.esQuincena('2027-01-18', a)); // el 16 es sábado
  assert.ok(!L.esQuincena('2027-01-15', a));
});

test('jardinero cada 21 días, se recorre si cae en festivo, y se confirma 2 días hábiles antes', () => {
  assert.deepEqual(L.proximasVisitas('2026-12-14', 3, aj()), ['2026-12-17', '2027-01-07', '2027-01-28']);
  const a = aj({ festivos: '2027-01-07' });
  assert.deepEqual(L.proximasVisitas('2027-01-01', 1, a), ['2027-01-08']);
  assert.ok(L.esConfirmarJardin('2026-12-15', aj()));
  assert.ok(L.esConfirmarJardin('2027-01-05', a)); // 2 hábiles antes del viernes 8, saltando el festivo del 7
  assert.ok(!L.esVisitaJardin('2026-12-10', aj()), 'no hay visitas antes de la fecha base');
});

test('doble toque: la primera hora manda', () => {
  const f = '2026-12-14';
  const c = L.consolidar([
    { op: 'b', f, t: 'desayuno', tipo: 'hecha', ts: ts(f, '9:40') },
    { op: 'a', f, t: 'desayuno', tipo: 'hecha', ts: ts(f, '9:20') },
  ]);
  assert.equal(c.reg[f + '|desayuno'].op, 'a');
  assert.equal(L.estado(c.reg, f, tareas.find(t => t.id === 'desayuno'), ts(f, '10:00')), 'ok');
});

test('corregir quita la marca sin borrar el historial, y se puede volver a marcar', () => {
  const f = '2026-12-14', t = tareas.find(x => x.id === 'desayuno');
  const ev = [
    { op: 'a', f, t: 'desayuno', tipo: 'hecha', ts: ts(f, '9:20') },
    { op: 'x', f, t: 'desayuno', tipo: 'anulada', ref: 'a', ts: ts(f, '9:25') },
  ];
  let c = L.consolidar(ev);
  assert.equal(c.reg[f + '|desayuno'], undefined);
  assert.ok(c.anulados.a);
  ev.push({ op: 'b', f, t: 'desayuno', tipo: 'hecha', ts: ts(f, '9:50') });
  c = L.consolidar(ev);
  assert.equal(L.estado(c.reg, f, t, ts(f, '12:00')), 'late');
});

test('solo se puede corregir dentro de 15 minutos', () => {
  const r = { ts: 1000 };
  assert.ok(L.puedeCorregir(r, 1000 + 14 * 60000));
  assert.ok(!L.puedeCorregir(r, 1000 + 16 * 60000));
});

test('estados: a tiempo con 1 minuto de tolerancia, tarde, vencida y pendiente', () => {
  const f = '2026-12-14', t = tareas.find(x => x.id === 'desayuno');
  assert.equal(L.estado({ [f + '|desayuno']: { ts: ts(f, '9:31') } }, f, t, 0), 'ok');
  assert.equal(L.estado({ [f + '|desayuno']: { ts: ts(f, '9:32') } }, f, t, 0), 'late');
  assert.equal(L.estado({}, f, t, ts(f, '9:29')), 'pend');
  assert.equal(L.estado({}, f, t, ts(f, '9:31')), 'miss');
});

test('medianoche: la marca cuenta para el día en que se tocó', () => {
  const f = '2026-12-14';
  const c = L.consolidar([{ op: 'a', f, t: 'desayuno', tipo: 'hecha', ts: ts('2026-12-15', '0:05') }]);
  assert.ok(c.reg[f + '|desayuno']);
  assert.equal(c.reg['2026-12-15|desayuno'], undefined);
});

test('puntaje ignora días antes del inicio y cuenta tardes del desayuno', () => {
  const a = aj();
  const ev = [];
  ['2026-12-14', '2026-12-15', '2026-12-16'].forEach((f, i) => {
    ids(f).forEach(id => ev.push({ op: f + id, f, t: id, tipo: 'hecha', ts: ts(f, id === 'desayuno' && i > 0 ? '9:45' : '8:00') }));
  });
  const c = L.consolidar(ev);
  const p = L.puntaje('2026-12-01', '2026-12-16', { tareas, aj: a, aus: [], reg: c.reg, now: ts('2026-12-16', '23:00') });
  assert.equal(p.desTot, 3);
  assert.equal(p.tardes, 2);
  assert.ok(p.pct > 80 && p.pct < 100);
  const vacio = L.puntaje('2026-12-01', '2026-12-12', { tareas, aj: a, aus: [], reg: {}, now: ts('2026-12-16', '23:00') });
  assert.equal(vacio.pct, null, 'antes del inicio no hay faltas');
});

test('bono: niveles, candado de desayunos y mes de prueba', () => {
  const a = aj({ mes_de_prueba_hasta: '2027-01' });
  assert.equal(L.bono({ pct: 96, tardes: 0 }, a).m, 1000);
  assert.equal(L.bono({ pct: 96, tardes: 3 }, a).m, 700);
  assert.equal(L.bono({ pct: 86, tardes: 3 }, a).m, 0);
  assert.equal(L.bono({ pct: 80, tardes: 0 }, a).m, 0);
  assert.equal(L.bono({ pct: 96, tardes: 0 }, a, '2027-01').prueba, true);
  assert.equal(L.bono({ pct: 96, tardes: 0 }, a, '2027-02').prueba, false);
});

test('ausencias se pueden quitar', () => {
  const c = L.consolidar([
    { op: '1', f: '2026-12-14', tipo: 'ausencia', ts: 1 },
    { op: '2', f: '2026-12-15', tipo: 'ausencia', ts: 2 },
    { op: '3', f: '2026-12-14', tipo: 'ausencia-quitar', ts: 3 },
  ]);
  assert.deepEqual(c.aus, ['2026-12-15']);
});
