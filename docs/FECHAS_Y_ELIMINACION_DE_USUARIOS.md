# Fechas y eliminación de usuarios

## Fechas

Todos los campos de fecha de matrícula e informes usan una entrada explícita `dd/mm/aaaa`, independiente de la configuración regional del navegador. Se puede digitar con barras o como ocho cifras; el formulario muestra las barras automáticamente. Las fechas imposibles o incompletas impiden guardar o generar el informe. El valor válido conserva el formato interno `aaaa-mm-dd` para Supabase y los filtros.

Las fechas existentes solo cambian su presentación. Esta actualización no reescribe fechas ni invierte día y mes en la base de datos.

## Eliminar una cuenta

En **Usuarios y permisos**, el administrador selecciona **Eliminar usuario** y escribe la cédula mostrada para confirmar. **Eliminar permanentemente** borra la cuenta de Supabase Auth y su autorización institucional. Las sesiones asociadas desaparecen con la cuenta. El acceso a los datos se retira antes de solicitar el borrado a Auth. La cuenta actual no puede eliminarse a sí misma.

Los expedientes, las matrículas, las verificaciones, las notas, las plantillas y la auditoría se conservan. Sus UUID de autoría pasan a ser referencias históricas, como ya ocurre con auditoría; no dependen de que exista una cuenta de acceso activa. Así no se actualizan ni se revalidan matrículas cerradas al eliminar una cuenta. Las fotografías y archivos mantienen su contenido y rutas; su propiedad de almacenamiento se transfiere al administrador que ejecuta la eliminación.

La operación solo se ejecuta desde la función de servidor `manage-user`, después de validar la sesión y el rol del administrador. La preparación en PostgreSQL también comprueba rol, cuenta objetivo y cédula, y está disponible únicamente para `service_role`. Las claves privadas permanecen en el servidor. Si Auth falla después de retirar el acceso, se informa que la eliminación quedó incompleta y la cuenta permanece deshabilitada para permitir un nuevo intento.

La migración `20261209151824_delete_managed_users_preserve_history.sql` no elimina cuentas ni modifica expedientes al aplicarse. Elimina el vínculo de las columnas de autoría histórica con Auth y configura la eliminación en cascada únicamente para la autorización privada de la cuenta.

## Verificación

Pruebas unitarias de fechas, años bisiestos, fechas imposibles y conservación del día y el mes; pruebas de permisos, confirmación, borrado propio y fallo del servicio Auth; prueba PostgreSQL local de eliminación de cuenta ficticia con sesión, matrícula cerrada, nota, plantilla, auditoría y fotografía. La prueba de navegador usa exclusivamente formularios reales con datos ficticios y acciones en memoria en ocho tamaños de pantalla. Las pantallas aisladas de QA no forman parte de la compilación pública.

No se eliminan cuentas reales ni se modifican fechas de estudiantes para probar esta función.
