# Botones del expediente en pantallas pequeñas

La zona de datos del editor tenía una altura mínima de 330 píxeles. Al reducir la altura disponible, por resolución o zoom, el encabezado, los pasos y esa zona ocupaban más que la ventana; el pie con los botones quedaba recortado por el contenedor. El editor no condiciona estos botones al nombre o rol de la cuenta.

La zona de datos ahora puede reducirse y conserva su desplazamiento independiente. El pie mantiene su espacio y permite reorganizar los botones en varias filas. Se añade una altura compatible con navegadores que todavía no reconocen las unidades dinámicas de ventana. No se cambian permisos ni información de estudiantes.

## Verificación

- `npm run typecheck`, `npm test` y `npm run build` comprueban la aplicación y sus 152 pruebas actuales.
- `npx playwright install --with-deps --only-shell chromium` prepara el navegador de pruebas.
- `npm run test:layout` abre el componente real del editor con un expediente ficticio, sin autenticación ni escrituras en Supabase. Recorre los seis pasos, desplaza cada sección y comprueba que los botones permanezcan dentro de la ventana y se puedan accionar. También ejecuta un guardado ficticio.
- Tamaños de ventana: 1280×550, 1366×600, 1024×600, 800×500, 640×480, 390×660, 320×568 y 768×380. Los tamaños reducidos reproducen el espacio efectivo disponible con zoom aumentado.
- GitHub ejecuta esta prueba visual antes de permitir que continúe la publicación.

El archivo `qa/student-editor.html` es una pantalla aislada de pruebas del servidor de desarrollo. No se incluye entre las entradas de la compilación pública.
