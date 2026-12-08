# Operación simultánea de matrícula

El personal autorizado puede trabajar desde varias computadoras con cuentas independientes. Cada cuenta conserva sus permisos institucionales.

- Los guardados de expedientes distintos se aceptan aunque otra persona haya guardado después de abrir el formulario.
- Si otra persona modificó el mismo estudiante o cualquiera de sus matrículas, se detiene el segundo guardado. El formulario conserva el borrador. Abra el expediente actualizado en otra pestaña y contraste los cambios antes de volver a registrarlos.
- Las listas, estadísticas y consultas comprueban cambios cada 20 segundos y al regresar a la pestaña. Solo descargan los registros cuando cambia la revisión. La sincronización se pausa durante formularios, selecciones, vistas previas y pantallas de configuración para proteger el trabajo pendiente.
- Los límites de 34 estudiantes por sección y 17 por subgrupo o especialidad se verifican en la transacción. Solicitar simultáneamente el último cupo no permite sobrepasarlos.
- Las fotografías nuevas se mantienen en almacenamiento privado; el guardado envía referencias y únicamente los registros modificados.

## Implementación

La migración `20261208154911_multi_user_record_versions.sql` reutiliza las columnas `version` existentes. Añade versiones a `load_application` y la operación `save_application_concurrent`, que verifica las versiones de los expedientes afectados dentro de la misma transacción del guardado. También protege cambios concurrentes de grupos, cursos y configuración. No agrega tablas ni elimina o modifica registros de estudiantes. Conserva las comprobaciones de permisos, seguridad por filas, auditoría y capacidad existentes. Los clientes anteriores mantienen su operación de guardado compatible.

## Verificación del 8 de diciembre de 2026

- 152 pruebas automatizadas satisfactorias, comprobación de TypeScript y compilación de producción.
- Seis cuentas ficticias parten de una misma revisión y registran y editan expedientes distintos; se conservan las seis altas y todas las ediciones, sin reintentos por revisión general.
- Conflictos entre datos personales y matrícula del mismo estudiante: rechazados sin sobrescribir el primer guardado.
- Cambios de configuración y cursos: preservados y protegidos ante borradores antiguos.
- Último cupo solicitado desde dos sesiones: una matrícula aceptada; la segunda rechazada sin registro parcial.
- Usuarios sin autorización, eliminación de registros y ausencia de versiones: rechazados.
- Actualización de consultas: sin descargas innecesarias, recuperación tras desconexión y descarte de solicitudes pendientes al abrir un formulario.

Las pruebas de escritura usan PostgreSQL de prueba en PGlite con registros ficticios. No representan una prueba de carga de producción ni una verificación presencial desde seis computadoras físicas. No se modifican expedientes reales para probar.
