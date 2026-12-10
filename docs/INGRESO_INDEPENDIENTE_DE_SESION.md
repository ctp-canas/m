# Ingreso independiente de una sesión anterior

El 10 de diciembre de 2026 se recibió una captura del formulario con un error de conexión al ingresar. La comprobación directa del endpoint público respondió a OPTIONS y rechazó correctamente un cuerpo inválido, con CORS limitado al sitio institucional. Los registros disponibles no mostraban una nueva solicitud de ingreso en la ventana reciente: no permiten atribuir con certeza la captura a una causa concreta de red o de navegador.

Se identificó una dependencia evitable: `client.functions.invoke` consulta la sesión anterior para agregar su token antes de enviar la contraseña. Si su renovación falla o no responde, el nuevo ingreso puede no llegar al endpoint.

La solicitud de contraseña ahora usa directamente el mismo endpoint de ingreso, con la clave pública de la aplicación, sin cookies ni token anterior. El endpoint sigue verificando el control de intentos, cuenta habilitada y contraseña. La sesión recibida se instala mediante el mismo SDK. Se conservan los límites de tiempo, los mensajes de rechazo y la cancelación, sin reintentos automáticos de contraseñas.

No se modifica la base de datos, la función de ingreso, la autorización de usuarios ni sus credenciales. La prueba de navegador reproduce una sesión vencida dejada después de abrir el formulario y una renovación que no responde; exige que el ingreso nuevo funcione sin intentar renovar esa sesión. Todas las credenciales de pruebas son ficticias y el tráfico se intercepta.

La prueba de la cuenta afectada y de su conexión requiere un ingreso real desde su navegador. Esta corrección no permite afirmar que cualquier falla de red del usuario esté resuelta.
