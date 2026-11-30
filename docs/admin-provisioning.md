# Aprovisionar el primer administrador

El registro público siempre crea cuentas con el rol `USER`. La primera cuenta administradora
la aprovisiona el responsable del entorno, con acceso al servidor y a las variables de Django.
No hay ningún endpoint que conceda `ADMIN`.

## Procedimiento

1. **La persona administradora se registra** con correo y contraseña desde el formulario
   público (`/#/registro`), como cualquier usuario.
2. **Confirma su correo** con el enlace de verificación. La cuenta debe quedar `ACTIVE`.
3. **El responsable del entorno ejecuta**, con la misma configuración del backend:

   ```powershell
   python src/manage.py provision_admin --email persona.admin@dominio.mx
   ```

   Respuesta esperada: `Cuenta <uuid> aprovisionada con el rol ADMIN.`
4. **La persona cierra sesión y vuelve a entrar.** Verá la sección de administración, que
   incluye el editor de cursos y las cuentas.

## Qué hace y qué no

- **Requisitos:** la cuenta debe existir y estar `ACTIVE`. Si no existe o está `INACTIVE`,
  `PENDING_DELETION` o `ANONYMIZED`, el comando termina con un error y no cambia nada.
- **Roles:** agrega el rol `ADMIN` en `user_role` y conserva `USER`. No crea cuentas ni
  cambia contraseñas.
- **Bitácora:** registra la acción en `admin_audit_log` (`PROVISION_ADMIN`, con los roles
  antes y después). El actor queda vacío porque la ejecuta el responsable del entorno.
- **Repetición:** es segura. Si la cuenta ya es administradora, responde
  `ya tenía el rol ADMIN; sin cambios` y no escribe nada.
- **Correo:** se normaliza; no importan los espacios ni las mayúsculas.

Para retirar el rol se requiere un procedimiento aparte, fuera del alcance de este comando.
