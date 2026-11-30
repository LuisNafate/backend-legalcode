# Backend de LegalCode

[![Python](https://img.shields.io/badge/Python-3.12%20%7C%203.13-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Django](https://img.shields.io/badge/Django-5.2-092E20?logo=django&logoColor=white)](https://www.djangoproject.com/)
[![DRF](https://img.shields.io/badge/Django_REST_Framework-3.16-A30000)](https://www.django-rest-framework.org/)
[![Estado](https://img.shields.io/badge/estado-hito_1_en_desarrollo-F5A623)](#estado-del-proyecto)

Servicio Django/DRF de LegalCode. El hito 1 incorpora identidad local
idempotente, evidencia de privacidad y entrega de verificación mediante outbox.

## Estado del proyecto

| Componente | Estado | Evidencia |
| --- | --- | --- |
| Configuración Django/DRF | Implementado | `src/legalcode/settings/` |
| Endpoint de salud | Implementado y probado | `GET /api/v1/health/` |
| OpenAPI y Swagger UI | Implementado | `/api/schema/` y `/api/docs/` |
| Registro local | Implementado y probado | `POST /api/v1/identity/registrations/` |
| Opciones de registro | Implementado | `GET /api/v1/identity/registration-options/` |
| Worker de verificación | Implementado | `process_email_verification_outbox` |
| Activación por correo | Implementada en desarrollo | `POST /api/v1/identity/email-verifications/` |
| Sesión local | Implementada | `GET/POST/DELETE /api/v1/identity/session/` |
| Catálogo y ruta publicados | Implementados en lectura | `GET /api/v1/courses/` y `GET /api/v1/courses/{course_uuid}/` |
| Glosario publicado | Implementado en lectura | `GET /api/v1/courses/{course_uuid}/glossary/` |
| Simulador y maestría | Integrados | Intentos, respuestas y resultados definidos en ADR-009 |
| Constancias | Integradas | Emisión por versión, descarga privada y verificación pública en ADR-010 |
| Auditor normativo | Integrado | Plantillas, dictamen, historial y reporte PDF en ADR-011 |
| Privacidad | Recepción y seguimiento | Solicitudes propias y folios en ADR-012 |
| Contrato para Frontend | Cerrado | `docs/frontend-registration-contract.md` |

## Arquitectura del hito

```mermaid
flowchart LR
    Client[Frontend React] -->|HTTP / JSON| API[Django REST Framework]
    API --> Health[Salud y OpenAPI]
    API -->|Transacción de registro| PG[(PostgreSQL 17)]
    PG -->|claim_outbox_event| Worker[Worker de verificación]
    Worker -->|event_uuid idempotente| Email[Proveedor de correo]
    API -. contenido futuro .-> Mongo[(MongoDB 8.0)]
```

PostgreSQL será la autoridad transaccional. MongoDB conservará únicamente los
documentos versionados que le correspondan; los contratos públicos utilizan UUID
y nunca exponen IDs secuenciales ni `ObjectId`.

## Requisitos

- Python 3.12 o 3.13
- PostgreSQL 17 para desarrollo integrado (el test de salud no necesita BD)

## Instalación y arranque

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
Copy-Item .env.example .env
python src/manage.py runserver
```

Rutas disponibles:

- `GET /api/v1/health/`: liveness público.
- `GET /api/v1/identity/registration-options/`: documentos y finalidades vigentes.
- `POST /api/v1/identity/registrations/`: alta local idempotente.
- `GET /api/schema/`: esquema OpenAPI generado para lo implementado.
- `GET /api/docs/`: Swagger UI.

El contrato normativo está en `docs/openapi/identity.v0.yaml` y las instrucciones
para conectar el adaptador frontend en `docs/frontend-registration-contract.md`.

Después de aplicar las migraciones de negocio `001` a `016`, registra el estado del modelo
no administrado y crea la tabla técnica de sesiones:

```powershell
python src/manage.py migrate accounts
python src/manage.py migrate sessions
```

Si usas el rol técnico `legalcode_app`, aplica `database/postgres/security.sql`
con la cuenta administradora después de crear `django_session`.

El worker procesa un lote acotado y termina cuando ya no hay eventos disponibles:

```powershell
python src/manage.py process_email_verification_outbox --max-events 100
```

En desarrollo, el proveedor de consola imprime el correo con el enlace de
activación. Ajusta `LEGALCODE_FRONTEND_ORIGIN` si Vite usa otra dirección.

### Origen del frontend y CSRF en desarrollo

`LEGALCODE_FRONTEND_ORIGIN` también es el único origen de confianza para CSRF en
`legalcode.settings.development`. El proxy de Vite reenvía `/api` a Django y
cambia la cabecera `Host`, así que Django acepta los formularios del navegador
solo si su `Origin` coincide exactamente con ese valor. Si no coincide, el
inicio de sesión responde `403` con «Origin checking failed».

Si Vite usa un puerto distinto de 5173 (por ejemplo, con `pnpm dev --port 5174`
o porque 5173 está ocupado), define el origen que muestra el navegador y
reinicia Django:

```powershell
$env:LEGALCODE_FRONTEND_ORIGIN = 'http://localhost:5174'
python src/manage.py runserver
```

`localhost` y `127.0.0.1` son orígenes distintos: usa el mismo que abres en el
navegador. El valor debe tener la forma `http://host:puerto`, sin ruta ni
comodines; si no, Django no arranca. Producción no cambia: exige HTTPS y usa la
URL pública del servicio.
Para el envío real, selecciona `legalcode.outbox.providers.ResendEmailProvider`
y configura `RESEND_API_KEY` y `RESEND_FROM_EMAIL` con un remitente verificado.

El glosario requiere `MONGO_URI` y `MONGO_DATABASE` de una instancia con
las publicaciones y revisiones correspondientes a PostgreSQL.

Las constancias se guardan en `backend/.local/private` en desarrollo.
Configura `LEGALCODE_OBJECT_BUCKET`, el endpoint opcional y las credenciales
estándar de AWS para usar almacenamiento privado compatible con S3.

## Pruebas y verificación

```powershell
cd backend
python src/manage.py check --settings=legalcode.settings.development
python src/manage.py test legalcode.core.tests --settings=legalcode.settings.test
python -m ruff check src
```

La prueba de integración requiere una base **desechable** PostgreSQL 17 llamada
`legalcode_test*`, con el DDL completo y la migración de sesiones aplicados:

```powershell
$env:LEGALCODE_RUN_DB_INTEGRATION = '1'
python -m unittest discover -s tests/integration -v
Remove-Item Env:LEGALCODE_RUN_DB_INTEGRATION
```

Verifica el registro concurrente idempotente, el outbox, la activación,
el bloqueo y cierre de sesión, y la consulta de cursos publicados con datos
ficticios. PostgreSQL conserva la autoridad del esquema físico.
Define `LEGALCODE_TEST_MONGO_URI` para incluir la comprobación entre ambos
motores. La prueba crea una base temporal propia en esa instancia.
Para verificar el auditor con los validadores instalados, define
`LEGALCODE_TEST_VALIDATOR_DB` con el nombre de la base que contiene dichos
validadores en la misma instancia desechable.

### Acceso con Google

Crea un cliente web de Google OAuth y configura `LEGALCODE_GOOGLE_CLIENT_ID`,
`LEGALCODE_GOOGLE_CLIENT_SECRET` y `LEGALCODE_GOOGLE_REDIRECT_URI`. Registra
como URI de retorno la ruta `/api/v1/identity/google/callback/` del
mismo origen que el frontend. En local, usa
`http://localhost:5173/api/v1/identity/google/callback/`. Deja la clave
privada en Django. El alta desde Google admite Gmail y Google Workspace.
Las demás direcciones pueden registrarse por correo y contraseña.

## Operación del piloto

- [Aprovisionar el primer administrador](docs/admin-provisioning.md) con
  `python src/manage.py provision_admin --email <correo>`.
- [Editor e importación de ejercicios](docs/admin-content.md).
- El perfil consulta estrellas, maestrías y logros del titular.
- El auditor puede detectar señales en un README. Guarda el hash y las señales
  de la revisión, sin guardar el texto.
- Privacidad separa el seguimiento del titular y la cola de atención para
  administradores. La exportación JSON cubre los datos relacionales incluidos
  en la API. La cancelación requiere el flujo de supresión y restauración.

## Despliegue web del piloto

Clona las ramas `main` de backend, frontend y base de datos en carpetas hermanas
`backend`, `frontend` y `database`. Desde su carpeta común, construye la imagen:

```powershell
docker build --platform linux/amd64 -f backend/Dockerfile -t ghcr.io/TU_CUENTA/legalcode:pilot .
```

Publica la imagen en un registro privado y elígela como **Existing Image** en
un servicio web de Render. Usa `/api/v1/health/` para la comprobación HTTP.
La imagen sirve React y Django desde un solo dominio. [Imágenes privadas en Render](https://render.com/docs/deploying-an-image).

Configura en Render los valores de `.env.example` correspondientes a los
servicios externos. Para Django usa `DJANGO_SECRET_KEY` e
`IDEMPOTENCY_HMAC_KEY` aleatorios. Define `LEGALCODE_FRONTEND_ORIGIN`
con la URL HTTPS exacta del servicio y registra esa misma URL, seguida de
`/api/v1/identity/google/callback/`, en Google OAuth.

Aplica las migraciones SQL de `database/postgres/migrations/draft` en orden y
ejecuta el instalador de validadores de MongoDB antes de arrancar. Carga los
documentos legales vigentes y fuentes, cursos y plantillas aprobados. Las
fuentes legales se cargan con `python src/manage.py load_legal_sources`
([instrucciones y plantilla](docs/legal-sources.md)). El
arranque de la imagen aplica la migración de sesiones de Django.

Usa un bucket privado compatible con S3. Configura `LEGALCODE_OBJECT_BUCKET`,
`LEGALCODE_OBJECT_ENDPOINT`, `AWS_REGION`, `AWS_ACCESS_KEY_ID` y
`AWS_SECRET_ACCESS_KEY` en Render. Verifica el remitente en Resend y ejecuta
`python src/manage.py process_email_verification_outbox --max-events 100`
mediante un ejecutor programado con las mismas variables del backend. El
servicio web gratuito puede suspenderse por inactividad.

Antes de abrir el piloto, comprueba una cuenta de prueba, su correo de
verificación, acceso con Google, una actividad y una descarga de constancia.

## Licencia

El código original de LegalCode se distribuye bajo la [licencia MIT](LICENSE). La marca, los documentos legales y los materiales de terceros conservan sus derechos y condiciones de uso.
