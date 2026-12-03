# Publicar una versión de curso

En el editor de cursos, el administrador elige un curso con fuentes legales publicadas,
prepara los reactivos y revisa su vista previa. Puede descargar el borrador como JSON o
publicarlo directamente. El editor conserva el borrador durante la sesión de la página.

La importación CSV o JSON usa los mismos campos. En JSON, el archivo es una lista de objetos
como el siguiente. Sustituye el UUID de ejemplo por una fuente publicada del curso.

```json
{
  "level": 1,
  "levelTitle": "Introducción",
  "type": "MULTIPLE_CHOICE",
  "prompt": "Pregunta de ejemplo",
  "options": ["Opción A", "Opción B"],
  "answer": 1,
  "correctFeedback": "Explicación de la respuesta correcta",
  "incorrectFeedback": "Explicación para revisar la respuesta",
  "sourcePublicId": "00000000-0000-4000-8000-000000000000",
  "difficulty": "BASIC"
}
```

El CSV usa esos campos como encabezados. Codifica `options` y `answer` como valores JSON
en sus celdas y aplica las comillas convencionales de CSV.

| Tipo | `options` | `answer` |
| --- | --- | --- |
| `MULTIPLE_CHOICE` | 2 a 8 textos distintos | Posición correcta, desde 1 |
| `TRUE_FALSE` | `[]` | `true` o `false` |
| `FILL_BLANK` | Texto con el espacio por completar | Lista de 1 a 10 variantes válidas |
| `MATCHING` | Objeto `{"left":["A","B"],"right":["X","Y"]}` | Posición derecha de cada elemento izquierdo, desde 1 |

Numera los niveles consecutivamente desde 1 y conserva su título en sus diez filas. Usa
`level: 0` y un título vacío para los reactivos exclusivos del examen. El archivo requiere
entre 40 y 200 reactivos, con al menos veinte exclusivos del examen. Las dificultades son
`BASIC`, `INTERMEDIATE` y `ADVANCED`.

La API devuelve los errores de fila con su campo y bloquea la publicación del lote.
El editor permite descargar esos errores. Cada publicación exitosa crea una versión de
curso nueva y enlaza el glosario de su versión publicada anterior cuando existe.

Si una escritura documental se interrumpe, la versión permanece invisible hasta completar
PostgreSQL. Repite con la misma llave y el mismo archivo para reutilizar los documentos
ya escritos. Los candidatos abandonados se detectan con la reconciliación de documentos.

## Glosarios de los cursos iniciales

Cada curso incluye un glosario didáctico en `docs/content/<código>/glosario.json`.
El endpoint del glosario comprueba primero el manifiesto publicado del curso y usa los términos
incluidos en el despliegue si el manifiesto tiene la lista de revisiones de glosario vacía.
Así las versiones ya publicadas reciben los términos sin volver a publicar el curso.
Los manifiestos que enlazan revisiones propias siguen leyendo y verificando esas revisiones.
