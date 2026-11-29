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
| Verificación de correo | Implementado y probado | `POST /api/v1/identity/email-verifications/` |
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
- `POST /api/v1/identity/email-verifications/`: confirma el correo con el token del
  enlace y activa la cuenta. Es idempotente y no inicia sesión.
- `GET /api/schema/`: esquema OpenAPI generado para lo implementado.
- `GET /api/docs/`: Swagger UI.

El contrato normativo está en `docs/openapi/identity.v0.yaml` y las instrucciones
para conectar el adaptador frontend en `docs/frontend-registration-contract.md`.

Después de que Base de Datos aplique `001` a `004`, registra el estado del modelo
no administrado y crea la tabla técnica de sesiones:

```powershell
python src/manage.py migrate accounts
python src/manage.py migrate sessions
```

El worker procesa un lote acotado y termina cuando ya no hay eventos disponibles:

```powershell
python src/manage.py process_email_verification_outbox --max-events 100
```

Cada evento genera un enlace a `EMAIL_VERIFICATION_URL` con un token firmado que vence
`EMAIL_VERIFICATION_MAX_AGE_SECONDS` después de crearse el evento (48 h por defecto). En
local, `ConsoleEmailProvider` escribe el enlace en la salida del comando en lugar de enviar
un correo; los logs no incluyen el token.

## Pruebas y verificación

```powershell
cd backend
python src/manage.py check --settings=legalcode.settings.development
python src/manage.py test legalcode.core.tests legalcode.identity.tests --settings=legalcode.settings.test
python -m ruff check src
```

La prueba de integración requiere una base **desechable** PostgreSQL 17 cuyo nombre
empiece por `legalcode_test_`, con las migraciones de BD aplicadas mediante
`tools/migrate.py`. Las pruebas se niegan a ejecutarse contra otra base, porque la
evidencia de registro es de solo inserción: cada prueba publica su propia versión
vigente de los documentos, cierra las anteriores y conserva cuentas y consentimientos.
Solo se limpian `outbox_event` e `idempotency_record`.

```powershell
$env:LEGALCODE_RUN_DB_INTEGRATION = '1'
$env:POSTGRES_DB = 'legalcode_test_<sufijo>'
python -m unittest discover -s tests/integration -v
Remove-Item Env:LEGALCODE_RUN_DB_INTEGRATION, Env:POSTGRES_DB
```

Verifica el mapeo no administrado, el registro concurrente idempotente, la única
cuenta y evento resultantes, y el consumo del outbox con `event_uuid` como llave
del proveedor. PostgreSQL conserva la autoridad del esquema físico.
