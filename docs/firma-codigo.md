# Firma de código (code signing) de ShortStudio en Windows

Firmar el `.exe` con un **certificado de code signing** hace que Windows muestre
tu nombre como editor de confianza y **elimina el aviso de SmartScreen** ("Editor
desconocido"). También reduce los falsos positivos de antivirus.

> ⚠️ Un certificado **autofirmado NO sirve** para esto: Windows seguirá avisando.
> Necesitas un certificado emitido por una Autoridad de Certificación (CA) de
> confianza o Azure Trusted Signing.

## Opciones de certificado

1. **OV / EV Code Signing Certificate** (DigiCert, Sectigo, GlobalSign, SSL.com…).
   - OV (~80-200 USD/año): la reputación de SmartScreen se gana con descargas.
   - EV (~200-400 USD/año): reputación inmediata, pero suele requerir token USB.
   - Te entregan un archivo `.pfx` (o un token). Con `.pfx` es lo más sencillo.
2. **Azure Trusted Signing** (Microsoft, ~10 USD/mes): firma en la nube; requiere
   validación de identidad y una integración distinta (`azure/trusted-signing-action`).

Esta guía cubre el flujo con **`.pfx`** (el más común).

## 1. Añadir los secretos en GitHub

El workflow ya está preparado para leerlos. En
`Settings → Secrets and variables → Actions → New repository secret` crea:

| Secreto                | Contenido                          |
| ---------------------- | ---------------------------------- |
| `WIN_CSC_LINK`         | el **contenido base64** del `.pfx` |
| `WIN_CSC_KEY_PASSWORD` | la **contraseña** del `.pfx`       |

Para generar el base64 en PowerShell (Windows):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\ruta\certificado.pfx')) | Set-Clipboard
```

Pega el resultado en `WIN_CSC_LINK`. El `.pfx` y la contraseña **nunca** deben
subirse al repositorio.

## 2. Publicar una versión firmada

Con los secretos definidos, basta con crear y subir un tag, igual que siempre:

```bash
git tag -a v1.2.2 -m "ShortStudio v1.2.2"
git push origin v1.2.2
```

El job `build-windows` firmará `Setup`, `Portable` y `Admin` automáticamente
(electron-builder usa `WIN_CSC_LINK` + `WIN_CSC_KEY_PASSWORD`). Si los secretos
no están definidos, el build sigue funcionando **sin firmar** (con un aviso en
los logs).

## 3. Firma en compilación local (opcional)

Antes de ejecutar `COMPILAR-EXE-WINDOWS.bat`, define en esa misma terminal:

```powershell
$env:CSC_LINK = 'C:\ruta\certificado.pfx'        # ruta al .pfx (no base64)
$env:CSC_KEY_PASSWORD = 'tu-contraseña'
.\COMPILAR-EXE-WINDOWS.bat
```

electron-builder firmará los `.exe` de `release\`.

## Notas

- Aunque el `.exe` esté firmado con OV, SmartScreen puede tardar en "confiar";
  con EV la confianza es inmediata.
- La firma **no** sustituye las validaciones de licencia de la app; solo avala
  que el binario lo publica su autor.
- Si usas Azure Trusted Signing, avísame y adapto el workflow a
  `azure/trusted-signing-action`.
