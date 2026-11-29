# Cargar las fuentes legales aprobadas

El editor de cursos solo acepta reactivos ligados a una fuente legal **publicada** del curso
(regla RN-02). Las fuentes se cargan con un comando de gestión, a partir de un archivo JSON
que prepara el equipo de contenido.

## Datos que debe proporcionar el equipo

Usa la plantilla [`templates/fuentes-legales.json`](templates/fuentes-legales.json): una
fila por artículo. Cada reactivo del editor usa una fuente, así que conviene cargar al menos
los artículos que cubren los niveles y el examen de cada curso.

| Campo | Obligatorio | Contenido |
| --- | --- | --- |
| `legalCode` | Sí | `LFDA`, `LFPDPPP` o `LFEA`, el curso que usará la fuente. |
| `article` | Sí | Artículo y, si aplica, fracción; hasta 80 caracteres. Único por código. |
| `didacticSummary` | Sí | Resumen didáctico aprobado que verá el estudiante. |
| `officialExcerpt` | No | Extracto textual del artículo; hasta 1000 caracteres. |
| `officialUrl` | Sí | URL `http(s)` de la publicación oficial consultada. |
| `retrievedAt` | Sí | Fecha de consulta de esa publicación (`AAAA-MM-DD`), no futura. |
| `effectiveFrom` | Sí | Fecha desde la que rige esa redacción (`AAAA-MM-DD`). |
| `effectiveTo` | No | Fecha en que dejó de regir, si aplica; no anterior a `effectiveFrom`. |
| `revision` | No | `1` por defecto. Súbela para publicar una corrección. |
| `publicId` | No | Se deriva del código y el artículo. Solo hace falta para enlazar una fuente creada antes con otro UUID. |

El comando calcula el `checksum` sobre el contenido de la fila, así que no hace falta
proporcionarlo. Los textos de la plantilla entre `<` y `>` se rechazan hasta que se
sustituyen por los datos reales.

## Procedimiento

1. Aprovisiona antes una cuenta administradora ([`admin-provisioning.md`](admin-provisioning.md)).
   La carga queda registrada a su nombre en `import_batch`.
2. Valida el archivo sin escribir:

   ```powershell
   python src/manage.py load_legal_sources fuentes.json --uploaded-by persona.admin@dominio.mx --dry-run
   ```

3. Si no hay errores, cárgalo:

   ```powershell
   python src/manage.py load_legal_sources fuentes.json --uploaded-by persona.admin@dominio.mx
   ```

   Muestra cuántas fuentes son nuevas, cuántas no cambiaron y el UUID de cada fuente nueva.
4. En el editor de cursos, elige el curso: sus fuentes aparecen en «Fuente legal». En la
   importación CSV o JSON, usa ese UUID como `sourcePublicId`.

## Reglas

- **Validación completa:** si alguna fila falla, el comando lista todas con su número,
  código, artículo y campo, y **no escribe nada**.
- **Repetición:** volver a cargar el mismo archivo no duplica fuentes; responde
  «Sin cambios».
- **Inmutabilidad:** una fuente publicada no se edita. Para corregirla, repite la fila con
  `"revision": 2` (o la siguiente); la revisión anterior pasa a `SUPERSEDED` en la misma
  transacción. Si cambias el contenido sin subir la revisión, el comando lo rechaza.
- **Cargas simultáneas:** se ejecutan una tras otra y cada carga con cambios queda en
  `import_batch` como `LEGAL_SOURCE` `APPLIED`.
