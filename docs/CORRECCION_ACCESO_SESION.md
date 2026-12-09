# Recuperación del acceso institucional

## Problema

La pantalla «Verificando su sesión…» dependía únicamente de que `getSession()` terminara satisfactoriamente. No trataba rechazos, no tenía tiempo máximo ni permitía restablecer el acceso durante la espera. Los eventos de autenticación tampoco finalizaban esa pantalla. La versión 2.57.4 del SDK utilizaba un bloqueo compartido del navegador durante las operaciones de sesión.

## Cambios

- Supabase JS actualizado y fijado a 2.120.0. Su coordinación oficial de renovación evita los bloqueos Web Locks por defecto y conserva la coordinación de renovaciones y cierres entre pestañas. Referencia: https://github.com/supabase/supabase-js/blob/master/packages/core/auth-js/migrations/lockless-coordination.md
- La sesión puede resolverse mediante `getSession` o los eventos de autenticación. Las respuestas anteriores no sobrescriben eventos más recientes; la limpieza de StrictMode descarta observadores anteriores.
- La verificación tiene una espera máxima de 15 segundos, con mensaje en español y botón «Reintentar acceso». Durante una espera o un error se puede «Restablecer acceso en este navegador», sin borrar otras aplicaciones ni modificar cuentas o estudiantes.
- Las lecturas de permisos se abortan al vencer su tiempo y pueden reintentarse. Una falla de red al consultar informes ya no fuerza un cierre de sesión. Ningún error concede permisos.
- Se mantienen las validaciones del servidor, recuperación por correo, cambio de contraseña y cierre local. No se modifica la base de datos.

## Verificación

175 pruebas unitarias/de integración, TypeScript y compilación de producción. Las pruebas nuevas incluyen sesión inexistente, respuesta tardía, eventos de acceso, rechazo de red, espera agotada, limpieza de StrictMode, permisos detenidos y renovación de una sesión ficticia con el SDK real.

`npm run test:access` ejecuta la interfaz real de acceso en Chromium con respuestas remotas ficticias e intercepta todo el tráfico externo. Comprueba bloqueo Web Lock antiguo, credenciales incorrectas y válidas, renovación y cierre, recuperación tras solicitudes detenidas y denegación de una cuenta no autorizada. Se ejecuta en GitHub Actions antes de publicar. No se utilizan credenciales reales ni se escriben expedientes estudiantiles.
