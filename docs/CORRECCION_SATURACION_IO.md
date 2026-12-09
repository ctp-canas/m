# Acceso durante saturación de disco

El 9 de diciembre de 2026 el usuario recibió de Supabase el aviso de agotamiento de Disk IO Budget del proyecto de matrícula. El proyecto figura activo, pero la disponibilidad de capacidad de ráfaga y la respuesta de sus consultas son condiciones diferentes. No se reinicia, borra ni amplía el proyecto.

Corrección publicada en esta entrega:

- La petición de ingreso espera hasta 20 segundos, se cancela y no instala una respuesta tardía. Las solicitudes de Auth tienen un límite de red de 10 segundos.
- Un error 503/429 se presenta como saturación; el servicio de ingreso distingue errores del servidor y credenciales rechazadas. Mantiene CORS, validación de entrada y el control de intentos existente.
- Se reutilizan los permisos que acaba de devolver `current_account`; se evita una consulta adicional de permisos de informes en cada ingreso. Las restricciones de base de datos no cambian.
- La comprobación periódica pasa de 20 a 60 segundos. Los errores de sincronización espacian sus reintentos entre 30 segundos y 5 minutos; los formularios conservan sus pausas de protección.
- Las pruebas usan datos ficticios y servicios simulados. No se hacen nuevas exploraciones ni pruebas pesadas de escritura/lectura en producción mientras el servidor está saturado.

El agotamiento de capacidad no se revierte reiniciando el navegador. La documentación del proveedor señala que puede ser necesario esperar la recuperación del presupuesto o ampliar la capacidad. Las optimizaciones no garantizan que un presupuesto ya agotado se recupere inmediatamente. No se cambian recursos de pago sin autorización.

Referencias: https://supabase.com/kb/troubleshooting/exhaust-disk-io y https://supabase.com/kb/troubleshooting/http-api-issues

La propuesta de carga inicial por bloques sigue separada en el borrador #15 y no forma parte de esta publicación.
