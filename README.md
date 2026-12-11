# Tareas de casa

Lista diaria de tareas con botones grandes, que funciona sin conexión, y un tablero de seguimiento.

- La página es estática: `index.html`, `app.js`, `logica.js`, `sw.js` y `manifest.webmanifest`.
- Los datos **no están aquí**. Viven en una hoja de Google privada y se leen con una liga secreta (`#a=<id>&k=<token>`).
- Pruebas de la lógica: `node --test test/`
- Prueba local con datos falsos: `python3 test/servidor_prueba.py` y abrir `http://localhost:4510/#a=http://localhost:4510/api&k=ayudante` (o `k=dueno`).
