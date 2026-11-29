# Registro de decisiones

## ADR-020 - Despliegue web de mismo origen para el piloto

- Decisión: empaquetar React y Django juntos para desplegar el piloto en un servicio web de Render. El mismo dominio conserva las cookies de sesión, la protección CSRF y la ruta de retorno de Google.
- PostgreSQL, MongoDB, objetos y correo usan servicios externos. El DDL y los validadores se aplican explícitamente antes de iniciar el servicio.

## ADR-001 - Persistencia políglota v2.0

- Fecha: 2026-11-01
- Estado: Aceptada
- Decisión: PostgreSQL 17 es autoridad transaccional y MongoDB 8.0 autoridad documental versionada. La coordinación usa UUID, checksums, outbox, idempotencia y reconciliación; no hay transacción distribuida.

## ADR-002 - Alcance inicial

- Fecha: 2026-11-01
- Estado: Aceptada
- Decisión: piloto con LFDA, LFPDPPP y LFEA. Juegos independientes, multijugador, rankings, rachas, portal docente, chatbot libre e IA del auditor quedan fuera de alcance.

## ADR-003 - Trabajo paralelo por carpetas

- Fecha: 2026-11-10
- Estado: Aceptada
- Decisión: separar `frontend/`, `backend/` y `database/`; compartir únicamente contratos y contexto versionado.

## ADR-004 - Prototipo HTML

- Fecha: 2026-11-10
- Estado: Aceptada
- Decisión: mover la SPA estática de `web/legalcode/` a `frontend/prototype-html/` y conservarla como referencia visual, no como aplicación de producción.

## ADR-005 - Primera verificación del correo local

- Fecha: 2026-11-28
- Estado: Aceptada para la integración local
- Decisión: `user_account.email_verified_at` registra la primera activación. Un token firmado, ligado al evento de registro y al correo actual, vence 24 horas después de creación del evento. El canje se realiza por POST y los reintentos válidos son idempotentes. Un enlace consumido no vuelve a activar una cuenta deshabilitada.
- Contrato: `POST /api/v1/identity/email-verifications/` recibe `{ "token": "..." }` y devuelve `204` si se verificó el correo o el canje válido ya se había completado. Devuelve `400` para enlaces inválidos, vencidos o inhabilitados. La verificación no crea una sesión.

## ADR-006 - Sesión local del piloto

- Fecha: 2026-11-28
- Estado: Aceptada para la integración local
- Decisión: Cookie de sesión Django HttpOnly y protección CSRF de mismo origen. PostgreSQL controla cuentas, roles y bloqueo de 15 minutos tras cinco intentos fallidos. La llave `Idempotency-Key` evita contabilizar dos veces la misma operación de acceso.
- Contrato: `GET /api/v1/identity/session/` devuelve la sesión o `204` y establece la cookie CSRF. `POST` recibe correo y contraseña, devuelve la sesión o un error genérico. `DELETE` cierra la sesión de forma idempotente. Los campos públicos son `user.publicId`, `fullName`, `email`, `role` e `issuedAt`.

## ADR-007 - Catálogo de lectura del piloto

- Fecha: 2026-11-28
- Estado: Aceptada para la integración local
- Decisión: `GET /api/v1/courses/` requiere sesión y lista la última versión publicada de LFDA, LFPDPPP y LFEA, con metadatos canónicos de PostgreSQL y progreso del usuario autenticado. `GET /api/v1/courses/{course_uuid}/` agrega la ruta del mismo curso y el estado de maestría. El catálogo no lee los cuerpos de reactivos ni sustituye el manifiesto y las revisiones de MongoDB.

## ADR-008 - Lectura del glosario publicado

- Fecha: 2026-11-28
- Estado: Aceptada para la integración local
- Decisión: `GET /api/v1/courses/{course_uuid}/glossary/` requiere sesión. Las revisiones se toman en el orden de la publicación vigente y se verifican contra los UUID y checksums registrados en PostgreSQL. Un documento ausente o inconsistente devuelve `503`, sin resultados parciales.

## ADR-009 - Intentos y respuestas del simulador

- Fecha: 2026-11-28
- Estado: Aceptada para la integración local
- Decisión: Solo el propietario de la sesión puede iniciar, responder y consultar sus intentos. Django lee la revisión exacta de MongoDB y verifica el checksum antes de evaluar. PostgreSQL serializa respuestas, mantiene vidas y conserva las mejores estrellas.
- Contrato: `POST /api/v1/learning/attempts/` recibe `coursePublicId` y `nodePublicId`. En maestría, el nodo es el UUID de la versión. `POST /api/v1/learning/attempts/{attempt_uuid}/answers/` recibe `questionPublicId` y una respuesta de opción, texto o pares. Ambas operaciones usan CSRF y `Idempotency-Key` UUID. Repetir la misma llave y payload no modifica progreso. `GET /api/v1/courses/{course_uuid}/nodes/{node_uuid}/result/` devuelve el último resultado cerrado del propietario o `204`.

## ADR-010 - Emisión y descarga de constancias

- Fecha: 2026-11-28
- Estado: Aceptada para la integración local
- Decisión: Una constancia válida por propietario y versión acreditada. Django genera folio, PDF y SHA-256, conserva el archivo en almacenamiento privado y autoriza la descarga con un enlace firmado de cinco minutos y sesión del propietario.
- Contrato: `POST /api/v1/course-versions/{version_uuid}/certificate/` requiere sesión, CSRF y `Idempotency-Key` igual al UUID de esa versión. Devuelve la constancia emitida o existente, o `204` si aún no está disponible. `GET /api/v1/certificates/{certificate_uuid}/pdf/` descarga el PDF con firma y sesión. `GET /api/v1/certificates/{certificate_uuid}/verification/` devuelve folio, curso, versión, fecha y estado, sin nombre ni archivo.

## ADR-011 - Auditor normativo con historial

- Fecha: 2026-11-28
- Estado: Aceptada para la integración local
- Decisión: La API permite iniciar una auditoría con una plantilla publicada por tipología y volver a auditar un proyecto propio. Django evalúa las preguntas aplicables y determina el dictamen por el peor hallazgo. PostgreSQL mantiene el historial y MongoDB conserva el snapshot inmutable.
- Contrato: `GET /api/v1/audit/templates/{kind}/` entrega preguntas, opciones y reglas de visibilidad. `GET/POST /api/v1/audit/runs/` lista o finaliza auditorías del propietario. El POST requiere CSRF y UUID en `Idempotency-Key`. Una repetición del mismo envío recupera el mismo dictamen. El detalle entrega un enlace firmado para descargar el reporte PDF.

## ADR-012 - Recepción y seguimiento de solicitudes de privacidad

- Fecha: 2026-11-28
- Estado: Aceptada para la integración local
- Decisión: El usuario autenticado crea y consulta sus propias solicitudes. PostgreSQL genera el folio, calcula el vencimiento con el calendario hábil y conserva el detalle.
- Contrato: `GET/POST /api/v1/privacy/requests/` lista y crea solicitudes del propietario. El POST requiere CSRF y UUID en `Idempotency-Key`. La recepción no cambia el estado de la cuenta ni ejecuta la solicitud.

## ADR-013 - Administración operativa de cuentas

- Fecha: 2026-11-28
- Estado: Aceptada para la integración local
- Decisión: Django valida `ADMIN` contra PostgreSQL en cada solicitud al panel. El panel lista cuentas con UUID público y permite desactivar cuentas de usuario activas, conservando sus datos y registrando el cambio en la bitácora. Las cuentas administrativas se gestionan por aprovisionamiento.
- Contrato: `GET /api/v1/admin/accounts/` lista cuentas y `POST /api/v1/admin/accounts/{account_uuid}/deactivate/` desactiva de forma idempotente con CSRF y el UUID de la cuenta en `Idempotency-Key`. Las solicitudes de supresión siguen el flujo de privacidad.

## ADR-014 - Identidad de Google

- Fecha: 2026-11-28
- Decisión: Django realiza OAuth con estado, PKCE y nonce. Solo una identidad vinculada por el identificador de Google permite iniciar sesión. El alta exige mayoría de edad, términos y finalidades vigentes en el mismo formulario de registro. Una coincidencia de correo no vincula cuentas.
- Contrato: `GET /api/v1/identity/google/` inicia el flujo. El callback verifica el código e inicia sesión o redirige al registro. `GET/POST /api/v1/identity/google/registration/` recupera los datos verificados y confirma el alta con CSRF y llave de idempotencia.

## ADR-015 - Diálogo guiado de Lex

- Fecha: 2026-11-28
- Decisión: PostgreSQL mantiene el diálogo por contexto. Django sirve únicamente nodos publicados y opciones publicadas con UUID de negocio.
- Contrato: `GET /api/v1/lex/dialog/?context=GLOBAL|LEVEL|MASTERY|AUDITOR|GLOSSARY` devuelve la raíz publicada o 204. El parámetro opcional `node` selecciona un UUID publicado en el mismo contexto.

## ADR-016 - Atención operativa de solicitudes ARCO

- Decisión: La cola administrativa exige rol ADMIN. La transición registra evidencia y requiere CSRF e idempotencia. Completar una cancelación exige evidencia de la supresión en todos los almacenes.
- Contrato: `GET /api/v1/admin/privacy/requests/` lista solicitudes y `POST /api/v1/admin/privacy/requests/{request_uuid}/` recibe acción y resolución. `GET /api/v1/privacy/requests/{request_uuid}/export/` limita la exportación al titular de una solicitud de acceso autorizada.

## ADR-017 - Publicación administrativa de cursos

- Decisión: Toda publicación crea una versión del curso. Django valida el lote completo, niveles, banco de maestría y fuentes vigentes antes de activar la versión en PostgreSQL. Las revisiones documentales se escriben idempotentemente en MongoDB.
- Contrato: `GET /api/v1/admin/content/` lista cursos y fuentes publicadas. `POST /api/v1/admin/content/` recibe un lote CSV o JSON con CSRF e idempotencia. Los errores se devuelven por línea y campo.

## ADR-018 - Evidencia opcional de README

- Decisión: Django detecta secciones y menciones con reglas deterministas. Conserva SHA-256, las señales permitidas y la versión de las reglas en el snapshot. Las señales no cambian las respuestas ni el dictamen.
- Contrato: `POST /api/v1/audit/runs/` admite `readme` de hasta 20 000 caracteres. El detalle devuelve las señales detectadas. El texto no se guarda.

## ADR-019 - Perfil de progreso

- Decisión: El perfil del titular consulta las mejores estrellas, maestrías y logros desde PostgreSQL. Calcula las insignias a partir de evidencia ya confirmada, incluyendo versiones históricas.
- Contrato: `GET /api/v1/profile/progress/` requiere sesión y devuelve niveles, maestrías y logros del titular.
