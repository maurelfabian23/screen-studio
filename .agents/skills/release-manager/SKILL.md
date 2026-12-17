---
name: release-manager
description: >-
  Use this skill whenever publishing a fix, feature, or update of Screen Studio: bumping version,
  building the Windows NSIS installer, reinstalling locally, committing/tagging/pushing to GitHub,
  and uploading the GitHub Release asset.
---

# Screen Studio — Gestión de Versiones y Releases

Cada vez que se complete un fix, mejora o nueva funcionalidad que deba entregarse como nueva versión, ejecuta este procedimiento completo.

## 1. Incrementar versión (SemVer)
- Actualizar `"version"` en `package.json`:
  - **Patch (`x.y.Z`)**: correcciones de errores, ajustes visuales o de rendimiento.
  - **Minor (`x.Y.0`)**: nuevas funciones compatibles (ej. nuevos controles o modos).
  - **Major (`X.0.0`)**: cambios arquitectónicos o incompatibles.
- Verificar que `package.json` mantiene `"icon": "assets/icon.ico"` y `"signExecutable": false` bajo `build.win`.

## 2. Actualizar documentación y changelog
- Activar la skill **`maintain-agents-md`** si cambiaron funciones, arquitectura o historial de versiones.
- Activar la skill **`release-changelog`** para preparar las notas estructuradas de la versión.

## 3. Compilar el instalador de Windows
```powershell
npm run dist:win
```
- Confirmar que se genera `release\Screen-Studio-Setup-<version>-Windows-x64.exe` con código de salida `0`.
- Confirmar en el log de `electron-builder` que **NO** aparece `executable resource editing and code signing skipped` (el icono de 3 puntos debe quedar incrustado en `Screen Studio.exe`).

## 4. Reinstalar localmente (cuando el usuario pida probar o reinstalar)
```powershell
Get-Process -Name "Screen Studio" -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process -FilePath "release\Screen-Studio-Setup-<version>-Windows-x64.exe" -ArgumentList "/S /D=C:\Users\Admin\AppData\Local\Programs\ScreenStudio" -Wait
```
- Verificar la fecha de modificación de `C:\Users\Admin\AppData\Local\Programs\ScreenStudio\resources\app.asar`.

## 5. Subir cambios, tag y publicar GitHub Release
1. Confirmar cambios limpios (`git status`) y hacer commit + tag + push:
   ```powershell
   git add -A
   git commit -m "<tipo>: <descripción concisa> (v<version>)"
   git tag v<version>
   git push origin main --tags
   ```
2. Crear primero el release en GitHub (separado de la subida del archivo para evitar fallos por cortes de red):
   ```powershell
   gh release create v<version> --title "Screen Studio v<version> (Windows x64)" --notes $notes --latest
   ```
3. Subir el instalador al release:
   ```powershell
   gh release upload v<version> "release\Screen-Studio-Setup-<version>-Windows-x64.exe" --clobber
   ```
4. Verificar que el asset quedó publicado y no es borrador:
   ```powershell
   gh release view v<version> --json url,tagName,isDraft,assets
   ```
5. Compartir el enlace directo del release al usuario.
