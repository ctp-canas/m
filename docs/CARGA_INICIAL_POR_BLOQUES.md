# Carga inicial de matrícula por bloques

El 10 de diciembre de 2026 se verificó que una cuenta habilitada había completado la autenticación, pero las consultas posteriores a `load_application` habían sido canceladas por tiempo de espera. El servicio de autenticación respondió correctamente a la comprobación de salud actual.

La carga inicial utiliza las funciones de lectura ya instaladas `load_application_metadata` y `load_application_page`. Recupera bloques de hasta 100 registros por colección, conserva datos, fotografías, versiones y la revisión inicial y muestra el progreso. Una lectura incompleta no se presenta como un padrón completo. Las lecturas de pantallas desmontadas se cancelan.

Las funciones mantienen los permisos y las políticas de acceso originales. No se modifican contraseñas, cuentas, estudiantes, matrículas ni recursos de pago.

Verificación de producción, bajo el rol autenticado y las políticas del administrador, en una transacción de lectura finalizada con rollback: 691 estudiantes y 691 matrículas, siete páginas por colección, 0,97 segundos de ejecución en la base de datos. Este tiempo no incluye transporte de red ni carga de imágenes. La comprobación de metadatos y de las primeras páginas también respondió correctamente. Estas pruebas no equivalen a iniciar sesión con la contraseña del usuario.

Pasaron 191 pruebas unitarias y de integración. GitHub Actions vuelve a comprobar compilación, acceso en navegador y doce conexiones simultáneas antes de publicar.

La carga por bloques reduce el trabajo por consulta. No garantiza disponibilidad durante una saturación del proveedor. No se cambian los límites globales de la base de datos ni los guardados.
