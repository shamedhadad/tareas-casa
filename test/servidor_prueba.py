"""Servidor local de prueba: sirve la página y simula el Apps Script (mismas reglas que Code.gs).
Uso:  python3 test/servidor_prueba.py   → http://localhost:4510/#a=http://localhost:4510/api&k=ayudante  (o k=dueno)
Simular que no hay señal:  GET /control?caido=1   (volver: caido=0).  Los datos viven en memoria."""
import json, pathlib, time, uuid, datetime, http.server, urllib.parse, sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
TOKENS = {'ayudante': 'ayudante', 'dueno': 'dueno'}
datos = json.loads((RAIZ / 'apps-script' / 'datos_iniciales.json').read_text(encoding='utf-8')) if (RAIZ / 'apps-script' / 'datos_iniciales.json').exists() else {'tareas': [], 'ajustes': []}
CAB_T = ['id', 'tarea', 'hora', 'dias', 'foto', 'importancia', 'instrucciones', 'regla', 'activa']
TAREAS = [dict(zip(CAB_T, [str(x) for x in r])) for r in datos['tareas']]
AJUSTES = {r[0]: str(r[1]) for r in datos['ajustes']}
MENU = {'lunes': 'Avena con fruta\nHuevo con espinaca', 'martes': '', 'miércoles': 'Chilaquiles verdes horneados', 'jueves': '', 'viernes': 'Molletes integrales'}
EVENTOS, FOTOS, ESTADO = [], {}, {'caido': False, 'visto_ayudante': 0}
CORREGIR_MS = 16 * 60000

def hoy(): return datetime.date.today().isoformat()
def suma(f, n): return (datetime.date.fromisoformat(f) + datetime.timedelta(days=n)).isoformat()

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=str(RAIZ), **k)
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def _json(self, o, code=200):
        b = json.dumps(o).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        u = urllib.parse.urlparse(self.path); q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        if u.path == '/control':
            ESTADO['caido'] = q.get('caido') == '1'; return self._json({'caido': ESTADO['caido'], 'eventos': len(EVENTOS)})
        if u.path == '/eventos': return self._json(EVENTOS)
        if u.path != '/api': return super().do_GET()
        if ESTADO['caido']: self.close_connection = True; return
        rol = next((r for r, t in TOKENS.items() if t == q.get('k')), None)
        if not rol: return self._json({'error': 'liga'})
        if rol == 'ayudante': ESTADO['visto_ayudante'] = int(time.time() * 1000)
        if q.get('accion') == 'foto':
            if rol != 'dueno': return self._json({'error': 'permiso'})
            return self._json({'mime': 'image/jpeg', 'b64': FOTOS.get(q.get('id'), '')})
        h = hoy()
        desde = suma(h, -2) if rol == 'ayudante' else q.get('desde') or suma(h, -70)
        hasta = suma(h, 1) if rol == 'ayudante' else q.get('hasta') or suma(h, 1)
        ev = [dict(e) for e in EVENTOS if e['tipo'] in ('platillo', 'ausencia', 'ausencia-quitar', 'anulada') or desde <= e['f'] <= hasta]
        if rol == 'ayudante':
            for e in ev: [e.pop(k, None) for k in ('tsCel', 'tsSrv', 'foto')]
        r = {'rol': rol, 'ahora': int(time.time() * 1000), 'desde': desde, 'hasta': hasta, 'eventos': ev}
        if q.get('accion') != 'eventos':
            r.update(tareas=TAREAS, ajustes=AJUSTES, menu=MENU)
            if rol == 'dueno': r.update(hoja='https://docs.google.com/spreadsheets/d/prueba', vistoAyudante=ESTADO['visto_ayudante'])
        time.sleep(0.4)  # latencia de Apps Script
        self._json(r)
    def do_POST(self):
        if ESTADO['caido']: self.close_connection = True; return
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])) or b'{}')
        rol = next((r for r, t in TOKENS.items() if t == body.get('k')), None)
        if not rol: return self._json({'error': 'liga'})
        por_op = {e['op']: e for e in EVENTOS}
        ok, mal, ahora = [], [], int(time.time() * 1000)
        permit = ['hecha', 'anulada', 'ausencia', 'ausencia-quitar', 'platillo'] if rol == 'dueno' else ['hecha', 'anulada', 'platillo']
        for o in body.get('ops', [])[:50]:
            op = str(o.get('op', ''))[:40]
            if not op: continue
            if op in por_op: ok.append(op); continue
            if o.get('tipo') not in permit: mal.append(op); continue
            if o['tipo'] == 'anulada':
                orig = por_op.get(o.get('ref'))
                if not orig or (rol != 'dueno' and not (orig['quien'] == 'ayudante' and (orig['tipo'] == 'platillo' or o['ts'] - orig['ts'] <= CORREGIR_MS))):
                    mal.append(op); continue
            foto = ''
            if o.get('fotoB64'): foto = uuid.uuid4().hex; FOTOS[foto] = o['fotoB64']
            e = {'f': o['f'], 't': o.get('t', ''), 'tipo': o['tipo'], 'nota': o.get('nota', ''), 'foto': foto, 'quien': rol, 'op': op,
                 'ref': o.get('ref', ''), 'tsCel': o.get('tsCel'), 'ts': o.get('ts'), 'tsSrv': ahora}
            EVENTOS.append(e); por_op[op] = e; ok.append(op)
        time.sleep(0.6)
        self._json({'ok': True, 'guardados': ok, 'rechazados': mal, 'ahora': ahora})

if __name__ == '__main__':
    puerto = int(sys.argv[1]) if len(sys.argv) > 1 else 4510
    print('Prueba en http://localhost:%d' % puerto)
    http.server.ThreadingHTTPServer(('', puerto), H).serve_forever()
