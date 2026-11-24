# Propuesta de mapeo Django / PostgreSQL para identidad

Estado: **pendiente de acuerdo con el frente de base de datos**. Este documento
no autoriza modelos ni migraciones Django.

## Mapeo recomendado

| Concepto Django | Esquema PostgreSQL v2 | Regla |
|---|---|---|
| PK interna | `user_account.id bigint` | Solo relaciones internas; nunca sale por API. |
| Identificador público | `user_account.public_uuid uuid` | Lo genera el servicio antes del `INSERT`; es el único ID de cuenta expuesto. |
| Nombre de acceso | `user_account.email citext` | `USERNAME_FIELD = "email"`; normalización y unicidad las refuerza PostgreSQL. |
| Contraseña Django | `user_account.password_hash` | Campo Django `password` con `db_column="password_hash"`; solo hashes de Django. |
| Último acceso | `user_account.last_login` | `DateTimeField(null=True)` heredado de `AbstractBaseUser`; no confundir con actividad o retención. |
| Estado activo | `user_account.status` | `is_active` se deriva de `status == "ACTIVE"`; no crear columna duplicada. |
| Autorización | `role` + `user_role` | `USER`/`ADMIN`; no crear `auth_group`, permisos ni `is_superuser`. |
| Proveedor | `auth_identity` | `LOCAL` o `GOOGLE`; el `sub` de Google vive en `provider_subject`. |
| Evidencia de alta | tablas de privacidad | Alta atómica con aceptación de Términos y consentimientos requeridos. |

Tras el acuerdo, el backend definiría un `AbstractBaseUser` propio con
`Meta.managed = False` y `db_table = "user_account"`. No heredaría
`PermissionsMixin`, porque sus tablas y semántica duplicarían el RBAC de v2.
La autoridad de creación y evolución física continuaría en las migraciones SQL
de `database/**`.

## Orden de despliegue propuesto

1. BD aprueba y aplica las migraciones SQL de identidad y privacidad.
2. Backend incorpora el modelo no administrado y una comprobación de sistema
   que falle si faltan columnas/restricciones esperadas.
3. Backend fija `AUTH_USER_MODEL` antes de cualquier migración propia que lo
   referencie.
4. Se implementa registro en una transacción PostgreSQL; después, login local y
   Google OAuth.
5. Las pruebas de contrato confirman UUID público, bloqueo, RBAC y evidencia.

## Acuerdos incorporados del borrador de BD

1. `password_hash` es `NOT NULL`; Google y cuentas sin clave local usan
   `set_unusable_password()`.
2. `last_login` es el campo compatible con `AbstractBaseUser` y
   `last_activity_at` conserva su semántica separada.
3. BD aplica el DDL; Django registra una migración de estado `managed = False`.
4. La cuenta nace `INACTIVE` y pasa a `ACTIVE` al verificar el correo.
5. Una identidad `LOCAL` usa como `provider_subject` la representación textual
   canónica del `public_uuid` de la cuenta, no el correo rectificable.
6. Documentos legales y finalidades ya tienen `public_uuid` para la API.

## Propuesta de sesiones

- Usar sesiones de servidor de Django en PostgreSQL y cookie opaca; no JWT en
  almacenamiento del navegador.
- Django puede administrar `django_session` como tabla técnica del framework;
  no modifica tablas de negocio de `database/**`.
- Cookie de producción: `__Host-legalcode_session`, `Secure`, `HttpOnly`,
  `Path=/`, sin `Domain` y `SameSite=Lax`. Frontend y API deben desplegarse bajo
  el mismo sitio registrable. Si esto no es posible, se debe revisar
  `SameSite=None`, CORS y CSRF antes del despliegue.
- CSRF obligatorio para toda mutación; rotar el identificador al autenticar y
  vaciar la sesión al cerrar sesión.
- Duración propuesta: 8 horas deslizantes. Cada petición autenticada vuelve a
  cargar la cuenta y rechaza estados distintos de `ACTIVE`; una sesión existente
  no evita bloqueo, desactivación ni cancelación.

## Propuesta de idempotencia del registro

Hace falta una tabla PostgreSQL de idempotencia aprobada por BD; no se reutiliza
`outbox_event` ni se confía solo en la unicidad del correo.

- Clave: encabezado `Idempotency-Key`, entre 16 y 128 caracteres, única dentro
  del alcance `identity.registration`.
- Huella: HMAC-SHA-256 de la solicitud canónica con secreto separado. No se
  guarda la contraseña ni un hash simple que pueda servir como verificador.
- Primera solicitud: crea el registro `PROCESSING` y, en la misma transacción,
  cuenta, identidad, rol, aceptación y consentimientos.
- Misma clave y misma huella completada: devuelve el mismo `201` y
  `account_uuid`, sin repetir escrituras ni correo de verificación.
- Misma clave con huella distinta: `409 IDEMPOTENCY_KEY_REUSED`.
- Misma clave todavía en proceso: `409 IDEMPOTENCY_IN_PROGRESS` con
  `Retry-After`.
- Persistencia propuesta: 7 días para registros completados o fallidos; la
  unicidad del correo sigue protegiendo después de purgar la llave.
- El correo de verificación se emite mediante outbox dentro de la transacción y
  el consumidor usa el UUID del evento para no enviarlo dos veces.

## Decisiones que todavía deben cerrarse

1. Aprobar `django_session` como tabla técnica y confirmar dominios de frontend
   y API para fijar `SameSite`.
2. Aprobar y nombrar la tabla de idempotencia sin romper el inventario v2.0.
3. Definir los campos de perfil opcionales del alta.
4. Precisar revocación global de sesiones ante cambio de contraseña y ARCO.

Hasta resolverlos, no se implementan modelos, registro, login, Google OAuth ni
flujos persistentes.
