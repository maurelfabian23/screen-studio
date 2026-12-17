---
name: release-changelog
description: >-
  Use this skill whenever creating or updating a GitHub Release for Screen Studio to always publish
  a clear, structured Spanish list of changes, improvements, and bug fixes for every new version.
---

# Screen Studio — Publicación de Lista de Cambios (Changelog) en Releases

Todo release publicado en GitHub **debe** incluir una lista clara y completa de cambios y correcciones en español para que los usuarios sepan exactamente qué trae la nueva versión.

## 1. Recopilar todos los cambios desde el último tag
Antes de redactar las notas, inspeccionar los commits desde la versión anterior:
```powershell
$prevTag = (git tag --sort=-v:refname)[1]
git log "$prevTag..HEAD" --oneline
```

## 2. Plantilla obligatoria para las notas del Release
Usar siempre esta estructura en español (omitiendo solo las subsecciones vacías):

```markdown
## Screen Studio v<version> para Windows (64-bit)

Instalador oficial para **Windows 10 / Windows 11 (x64)**.

### Descarga
Descarga y ejecuta **Screen-Studio-Setup-<version>-Windows-x64.exe** abajo en la sección **Assets**.

> **Nota:** Si Windows SmartScreen muestra un aviso (el instalador no está firmado con certificado comercial), pulsa **Más información → Ejecutar de todas formas**.

### Novedades
- **<Nombre corto>**: descripción clara orientada al usuario.

### Mejoras
- **<Nombre corto>**: qué mejora y qué beneficio aporta.

### Correcciones
- **<Nombre corto>**: qué problema ocurría y cómo quedó resuelto.
```

## 3. Reglas de redacción
- Escribir pensando en el usuario final (claro, directo y en español), sin volcar hashes de commit crudos como única explicación.
- Incluir **todos** los fixes, mejoras de rendimiento, cambios de interfaz y ajustes de empaquetado relevantes incluidos desde el release anterior.
- Verificar que el nombre del `.exe` mencionado en la sección **Descarga** coincide exactamente con el archivo adjunto en **Assets**.
