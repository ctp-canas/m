# Guardado simultáneo: confirmación breve y sincronización por cambios

## Causa observada

Los registros de Supabase del 9 de diciembre de 2026 mostraron cancelaciones por tiempo de espera al terminar `save_application_concurrent`, dentro de `load_application`, y otras solicitudes esperando el bloqueo de `application_control`. Después de escribir, el servidor volvía a agregar todos los expedientes y fotografías dentro de la transacción. Ese trabajo mantenía el bloqueo de revisión y demoraba a los demás usuarios.

## Corrección

El cliente solicita ahora una confirmación compacta: identificadores, versiones y valores canónicos de los registros guardados. No descarga todo el padrón ni las fotografías dentro de la transacción. Los permisos, la auditoría, la comprobación de versiones y los cupos siguen en las operaciones existentes. La ruta compacta también evita recopilar y volver a revisar todos los identificadores del padrón: comprueba que no se haya solicitado ninguna eliminación y ejecuta únicamente las inserciones o actualizaciones explícitas.

El navegador integra la confirmación con el formulario que acaba de guardar. Conserva una revisión de sincronización separada: una confirmación de guardado no significa que ya se hayan descargado los cambios de otros usuarios. La sincronización posterior consulta solo los expedientes cuyas versiones cambiaron; mantiene los demás y los metadatos institucionales. Reutiliza las filas modificadas para actualizar las versiones, sin volver a recorrer el padrón completo para construir ese mapa. Se conservan las pausas de sincronización mientras hay formularios abiertos.

Se renuevan las vistas previas de fotografías solo de los expedientes afectados. Los errores de bloqueo, interbloqueo o serialización que PostgreSQL revierte pueden reintentarse brevemente. No se reintenta automáticamente un resultado de red desconocido, ni se sobrescribe un expediente que haya cambiado en otra sesión. Los borradores permanecen en el formulario si hay un conflicto.

Las migraciones `20261209212642_compact_concurrent_save_receipts.sql`, `20261209214745_avoid_full_identifier_scan_compact_saves.sql` y `20261209215832_reuse_changed_records_in_sync.sql` agregan funciones y ajustan el retorno y las validaciones del guardado. Desactivan JIT únicamente en estas consultas interactivas pequeñas para evitar su costo de compilación. No reescribe estudiantes, fotografías ni matrículas. Los clientes anteriores conservan su respuesta compatible; para usar la corrección es necesario abrir la versión actualizada en todas las computadoras.

## Verificación

- 167 pruebas unitarias y de integración con PGlite, TypeScript y compilación de producción.
- PostgreSQL 17.12 real, aislado, con 691 estudiantes ficticios y una fotografía de prueba: 12 conexiones distintas envían al mismo tiempo 12 ediciones y 12 altas desde la misma revisión. Se conservan todos los cambios; las confirmaciones pesan menos de 50 KB. La primera ejecución local terminó en 1037 ms en total. Es una medición aislada, no una promesa de rendimiento de producción.
- Durante esa prueba, `load_application` está sustituida por una excepción para detectar cualquier recarga completa dentro del guardado.
- Dos conexiones sobre el mismo expediente: un guardado aceptado y el otro rechazado por conflicto de versión.
- Dos solicitudes simultáneas del último cupo: una matrícula aceptada, sin exceder 17 ni dejar un estudiante insertado parcialmente.
- La prueba se incorpora a GitHub Actions mediante un servicio PostgreSQL desechable. `qa/check-concurrent-saves.mjs` rechaza conexiones a servicios remotos o a bases que no sean la base local de pruebas.

Para comprobar localmente: `npm run test:concurrency` con `TEST_DATABASE_URL` apuntando a una base local vacía llamada `ctp_concurrency_test`. No se utilizan expedientes reales para las pruebas de escritura.
