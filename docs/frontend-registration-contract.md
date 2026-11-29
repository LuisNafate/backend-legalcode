# Entrega a Frontend — registro local

Estado: contrato cerrado para integración HTTP.

## Flujo

1. Consultar `GET /api/v1/identity/registration-options/`.
2. Mostrar los Términos, el Aviso de Privacidad y las finalidades recibidas.
3. Enviar `POST /api/v1/identity/registrations/` con una llave opaca y estable en
   `Idempotency-Key`.
4. Ante `201`, dirigir a la pantalla de verificación pendiente. El registro **no**
   crea una sesión y la respuesta contiene únicamente `account_uuid`.

## Respuesta de éxito

```json
{
  "account_uuid": "00000000-0000-4000-8000-000000000000"
}
```

Un replay exitoso conserva cuerpo y código `201`, y añade
`Idempotency-Replayed: true`.

## Adaptador esperado

El método `register` del adaptador HTTP debe devolver
`Promise<{ account_uuid: string }>`; no debe construir `AuthSession` ni asumir que
la cuenta está activa. El cliente debe reutilizar la misma llave solo al reintentar
la misma solicitud. Si cambia cualquier campo, genera una llave nueva.

Los códigos estables relevantes son:

| HTTP | Código | Acción del cliente |
| --- | --- | --- |
| 400 | `INVALID_IDEMPOTENCY_KEY` | Generar o corregir la llave. |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Generar una llave nueva para la solicitud distinta. |
| 409 | `IDEMPOTENCY_IN_PROGRESS` | Reintentar la misma solicitud y llave. |
| 409 | `EMAIL_ALREADY_REGISTERED` | Ofrecer inicio de sesión o recuperación. |
| 422 | `VALIDATION_ERROR` | Mostrar errores de campos. |
| 422 | `TERMS_NOT_CURRENT` | Volver a consultar opciones. |
| 422 | `PURPOSE_NOT_CURRENT` | Volver a consultar opciones. |
| 422 | `REQUIRED_PURPOSE_NOT_GRANTED` | Solicitar finalidades obligatorias. |
| 503 | `REGISTRATION_CONFIGURATION_INVALID` | Mostrar indisponibilidad temporal. |

## Verificación de correo

El worker envía un enlace a la página de React
`/#/verificar-correo?token=<token>` (configurable con `EMAIL_VERIFICATION_URL`).
En local, `ConsoleEmailProvider` lo escribe en la salida del comando
`process_email_verification_outbox` en lugar de enviar un correo.

1. La página lee `token` del enlace y pide al usuario confirmar. No llama a la API
   al cargar, para que un escáner de correo no active la cuenta.
2. Al confirmar, envía `POST /api/v1/identity/email-verifications/` con
   `{ "token": "<token>" }`.
3. Ante `200` muestra «Cuenta verificada». La respuesta es
   `{ account_uuid, status: "ACTIVE", already_verified }`; `already_verified` es
   `true` si el enlace ya se había usado y no hubo cambios. No se abre sesión.

| HTTP | Código | Acción del cliente |
| --- | --- | --- |
| 400 | `INVALID_VERIFICATION_TOKEN` | Indicar que el enlace no es válido. |
| 410 | `VERIFICATION_TOKEN_EXPIRED` | Indicar que el enlace venció. |
| 409 | `ACCOUNT_NOT_VERIFIABLE` | Indicar que la cuenta no admite verificación. |
| 422 | `VALIDATION_ERROR` | Falta el token en el enlace. |

El contrato normativo completo está en [`openapi/identity.v0.yaml`](openapi/identity.v0.yaml).
