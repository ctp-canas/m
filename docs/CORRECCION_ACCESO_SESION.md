# Recuperación del acceso institucional

## Problema

La pantalla «Verificando su sesión…» dependía únicamente de que `getSession()` terminara satisfactoriamente. No trataba rechazos, no tenía tiempo máximo ni permitía restablecer el acceso durante la espera. Los eventos de autenticación tampoco finalizaban esa pantalla. La versión 2.57.4 del SDK utilizaba un bloqueo compartido del navegador durante las operaciones de sesión.

## Cambios

- Supabase JS actualizado y fijado a 2.120.0. Su coordinación oficial de renovación evita los bloqueos Web Locks por defecto y conserva la coordinación de renovaciones y cierres entre pestañas. Referencia: https://github.com/supabase/supabase-js/blob/master/packages/core/auth-js/migrations/lockless-coordination.md
- La sesión puede resolverse mediante `getSession` o los eventos de autenticación. Las respuestas anteriores no sobrescriben eventos más recientes; la limpieza de StrictMode descarta observadores anteriores.
- La verificación tiene una espera máxima de 15 segundos, con mensaje en español y botón «Reintentar acceso». Durante una espera o un error se puede «Restablecer acceso en este navegador», sin borrar otras aplicaciones ni modificar cuentas o estudiantes.
- Las lecturas de permisos se abortan al vencer su tiempo y pueden reintentarse. Una falla de red al consultar informes ya no fuerza un cierre de sesión. Ningún error concede permisos.
- La carga inicial utiliza metadatos y bloques de hasta 100 expedientes, con cursores estables y versiones por registro. Conserva fotografías y datos completos; mantiene la revisión inicial para sincronizar cambios ocurridos durante la lectura. La pantalla muestra el progreso y cancela las lecturas de una pantalla desmontada. La migración `20261209221852_paged_application_startup.sql` agrega únicamente funciones de lectura con los mismos permisos y RLS. La migración `20261209222508_bounded_startup_read_timeouts.sql` permite hasta 30 segundos por lectura inicial; no cambia tiempos globales ni los guardados. El navegador mantiene un límite de 35 segundos por bloque.
- Se mantienen las validaciones del servidor, recuperación por correo, cambio de contraseña y cierre local. No se reescriben datos ni se modifican cuentas.

## Verificación

180 pruebas unitarias/de integración, TypeScript y compilación de producción. Las pruebas nuevas incluyen sesión inexistente, respuesta tardía, eventos de acceso, rechazo de red, espera agotada, limpieza de StrictMode, permisos detenidos y renovación de una sesión ficticia con el SDK real.

`npm run test:access` ejecuta la interfaz real de acceso en Chromium con respuestas remotas ficticias e intercepta todo el tráfico externo. Comprueba bloqueo Web Lock antiguo, credenciales incorrectas y válidas, renovación y cierre, recuperación tras solicitudes detenidas y denegación de una cuenta no autorizada. Se ejecuta en GitHub Actions antes de publicar. No se utilizan credenciales reales ni se escriben expedientes estudiantiles.

## Estado de la lectura por bloques

La corrección de autenticación pasó las pruebas de navegador y se publica por separado. La lectura inicial por bloques queda en revisión: las verificaciones en producción aún presentaron cancelaciones incluso con 30 segundos para metadatos y 8 segundos en una comprobación de permisos. Las funciones nuevas ya están instaladas, pero no se cambia la ruta de carga publicada hasta verificarla en producción. No se ha comprobado un problema de capacidad del plan ni se han cambiado recursos de pago.
