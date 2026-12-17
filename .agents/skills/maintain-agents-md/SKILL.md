---
name: maintain-agents-md
description: >-
  Use this skill after any meaningful code, architecture, UI, build, or release change in Screen Studio
  to ensure AGENTS.md at the repository root always stays accurate and up to date.
---

# Screen Studio — Mantenimiento de AGENTS.md

Mantén `AGENTS.md` en la raíz del repositorio siempre sincronizado con el estado real del proyecto.

## Cuándo actualizar `AGENTS.md`
Actualiza `AGENTS.md` siempre que ocurra cualquiera de estos cambios:
1. Se agregue, elimine o renombre un archivo relevante en `src/`, `electron/`, `scripts/` o `.agents/skills/`.
2. Cambie la arquitectura, los canales IPC (`preload.cjs` / `main.cjs`), los tipos principales (`studio.ts`) o el pipeline de grabación/exportación.
3. Cambien comandos de compilación, empaquetado, icono, instalación o despliegue en `package.json`.
4. Se publique una nueva versión/release (agregar una línea concisa en la sección **Historial reciente de versiones**).
5. Se descubra una nueva regla crítica o trampa conocida del entorno (como `signExecutable` vs `signAndEditExecutable` o reutilización del stream de cámara).

## Procedimiento
1. Leer `AGENTS.md` y compararlo contra los archivos modificados (`git diff --name-only`).
2. Actualizar únicamente las secciones afectadas manteniendo el documento conciso, claro y en español.
3. Verificar que todas las rutas, comandos y nombres de skills mencionados en `AGENTS.md` existan realmente en el repositorio.
4. Incluir los cambios de `AGENTS.md` en el mismo commit (o en el commit del release) para que nunca quede desfasado.
