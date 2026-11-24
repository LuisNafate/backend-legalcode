# Backend de LegalCode

[![Python](https://img.shields.io/badge/Python-3.12%20%7C%203.13-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Django](https://img.shields.io/badge/Django-5.2-092E20?logo=django&logoColor=white)](https://www.djangoproject.com/)
[![DRF](https://img.shields.io/badge/Django_REST_Framework-3.16-A30000)](https://www.django-rest-framework.org/)
[![Estado](https://img.shields.io/badge/estado-hito_1_en_desarrollo-F5A623)](#estado-del-proyecto)

Base del servicio Django/DRF. El hito 1 incluye configuración local, liveness y
documentación OpenAPI; todavía no contiene modelos de negocio ni flujos de
identidad persistentes.

## Estado del proyecto

| Componente | Estado | Evidencia |
| --- | --- | --- |
| Configuración Django/DRF | Implementado | `src/legalcode/settings/` |
| Endpoint de salud | Implementado y probado | `GET /api/v1/health/` |
| OpenAPI y Swagger UI | Implementado | `/api/schema/` y `/api/docs/` |
| Contrato de identidad | Borrador | `docs/openapi/identity.v0.yaml` |
| Persistencia de identidad | Pendiente de integración | `docs/identity-mapping-proposal.md` |

## Arquitectura del hito

```mermaid
flowchart LR
    Client[Frontend React] -->|HTTP / JSON| API[Django REST Framework]
    API --> Health[Salud y OpenAPI]
    API -. pendiente .-> PG[(PostgreSQL 17)]
    API -. futuro mediante outbox .-> Mongo[(MongoDB 8.0)]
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
- `GET /api/schema/`: esquema OpenAPI generado para lo implementado.
- `GET /api/docs/`: Swagger UI.

El contrato propuesto de identidad, aún no implementado, está en
`docs/openapi/identity.v0.yaml`. Su mapeo de datos pendiente está documentado
en `docs/identity-mapping-proposal.md`.

## Pruebas y verificación

```powershell
cd backend
python src/manage.py check --settings=legalcode.settings.development
python src/manage.py test legalcode.core.tests --settings=legalcode.settings.test
python -m ruff check src
```

La prueba de integración de identidad requiere una base **desechable** con
`001_identity.sql` y `002_registration_evidence.sql` aplicados:

```powershell
$env:LEGALCODE_RUN_DB_INTEGRATION = '1'
python -m unittest discover -s tests/integration -v
Remove-Item Env:LEGALCODE_RUN_DB_INTEGRATION
```

Verifica PostgreSQL 17, tipos/nulabilidad, PK interna, `password_hash`,
`last_login` y una identidad `LOCAL` cuyo sujeto es el UUID público. Cada alta
de prueba se revierte.

No ejecutar `makemigrations` para identidad hasta que el frente de base de
datos y backend acepten el mapeo. PostgreSQL conserva la autoridad del esquema.
