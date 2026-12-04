# ShortStudio (KellyClipAi Studio)

Editor profesional de video vertical **9:16** para YouTube Shorts, TikTok y Reels.
Incluye IA **local** (Whisper + detección facial), subtítulos dinámicos tipo karaoke,
encuadre inteligente, zonas seguras, mezcla de audio y exportación exacta a
**30 fps constantes (H.264 + AAC)** en 1080×1920.

Funciona en **Windows como aplicación de escritorio (.exe con Electron)** y también
como **app web** servida por un backend local (Express). Todo el procesamiento pesado
ocurre en tu equipo: **sin servidores externos y sin APIs de pago**.

**Desarrollado por:** Kelly Benjamin De La Cruz · Repositorio: [`elpirinpi/ShortStudio`](https://github.com/elpirinpi/ShortStudio)

---

## Tabla de contenido

1. [Características principales](#características-principales)
2. [Stack tecnológico](#stack-tecnológico)
3. [Requisitos](#requisitos)
4. [Instalación y desarrollo](#instalación-y-desarrollo)
5. [Scripts disponibles](#scripts-disponibles)
6. [Configuración (.env y Supabase)](#configuración-env-y-supabase)
7. [Tests y calidad de código](#tests-y-calidad-de-código)
8. [Compilar el `.exe` de Windows](#compilar-el-exe-de-windows)
9. [Estructura del proyecto](#estructura-del-proyecto)
10. [Seguridad](#seguridad)
11. [Contribuir](#contribuir)

---

## Características principales

- 🎬 **Editor vertical 9:16** con encuadre inteligente y zonas seguras para cada red.
- 🗣️ **Transcripción con IA local** (Whisper) y, opcionalmente, con Groq (si configuras una clave).
- ✨ **Subtítulos karaoke** con estilos y presets, más exportación SRT / ASS.
- 🧠 **Detección facial** (MediaPipe) para recortar y seguir al sujeto.
- ✂️ **Generación automática de clips** y edición **manual** por tramos.
- 🎚️ **Limpieza y mezcla de audio** (normalización, corte de silencios) no destructiva.
- 🚀 **Exportación por lotes** a 1080×1920 · 30 fps (FFmpeg / mp4-muxer).
- 🔗 **Importación desde URL** (YouTube, etc.) con `yt-dlp` y conector local.
- ☁️ **Sincronización opcional** de proyectos, subtítulos y calendario con Supabase.
- 🖥️ **App de escritorio** (Electron) con actualizaciones automáticas vía GitHub Releases.
- 🔐 **Sistema de licencias** y panel **ShortStudio Admin** independiente.

---

## Stack tecnológico

| Capa          | Tecnología                                                                 |
| ------------- | -------------------------------------------------------------------------- |
| Interfaz      | React 19 · Vite 8 · Tailwind CSS 4 · Zustand · `lucide-react`              |
| Escritorio    | Electron · electron-builder (NSIS + Portable)                              |
| Backend local | Express 4 · `tsx` / `esbuild` · `pino` (logs)                              |
| IA local      | `@huggingface/transformers` (Whisper) · `@mediapipe/tasks-vision` (rostro) |
| Video/Audio   | `mp4-muxer` · FFmpeg / ffprobe · `yt-dlp`                                  |
| Nube          | Supabase (Auth + Postgres con RLS)                                         |
| Calidad       | TypeScript (`strict`) · ESLint · Prettier · Vitest                         |

---

## Requisitos

- **Node.js 20+** (recomendado 22, igual que el CI) y npm.
- **Windows 10/11** para la app de escritorio (el modo web funciona en cualquier SO).
- _(Opcional)_ Cuenta/proyecto de **Supabase** para inicio de sesión y sincronización.

> FFmpeg, ffprobe y `yt-dlp` se descargan y verifican automáticamente la primera vez
> que se necesitan, con comprobación de integridad por hash SHA-256.

---

## Instalación y desarrollo

```bash
# 1. Clonar e instalar dependencias
git clone https://github.com/elpirinpi/ShortStudio.git
cd ShortStudio
npm install

# 2. Crear el archivo de entorno a partir del ejemplo
#    Windows (PowerShell):
Copy-Item .env.example .env
#    macOS / Linux:
cp .env.example .env

# 3. Editar .env con tus credenciales de Supabase (ver más abajo)

# 4. Arrancar en modo desarrollo (Express + Vite en middleware)
npm run dev
#    Abre http://127.0.0.1:3000
```

Para probar la **versión de escritorio** localmente, lo más sencillo es ejecutar
`COMPILAR-EXE-WINDOWS.bat` (ver [Compilar el .exe](#compilar-el-exe-de-windows)).

---

## Scripts disponibles

| Script                 | Qué hace                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `npm run dev`          | Arranca el servidor Express con Vite en modo desarrollo (`http://127.0.0.1:3000`). |
| `npm run build`        | Compila la interfaz web a `dist/` con Vite.                                        |
| `npm run build:server` | Empaqueta el servidor a `electron/dist-server/server.mjs` con esbuild.             |
| `npm start`            | Ejecuta el servidor (`node server.ts`) en modo producción.                         |
| `npm run lint`         | Ejecuta **ESLint** y luego **`tsc --noEmit`** (type-check estricto).               |
| `npm test`             | Ejecuta la suite de **Vitest**.                                                    |
| `npm run format`       | Formatea el código con **Prettier**.                                               |
| `npm run format:check` | Verifica el formato sin escribir cambios (apto para CI).                           |
| `npm run clean`        | Limpia artefactos de build (`dist`, `server.js`, `release`…).                      |

Comandos del paquete de escritorio (`electron/`):

| Script                               | Qué hace                                                        |
| ------------------------------------ | --------------------------------------------------------------- |
| `npm --prefix electron start`        | Inicia la app Electron apuntando al build presente.             |
| `npm --prefix electron run dist:win` | Genera los `.exe` (instalador + portable) con electron-builder. |

---

## Configuración (.env y Supabase)

Copia `.env.example` a `.env` y completa, como mínimo, la configuración pública de
Supabase (obligatoria para el inicio de sesión y la sincronización en la nube):

```env
VITE_SUPABASE_URL="https://TU-PROYECTO.supabase.co"
VITE_SUPABASE_PUBLISHABLE_KEY="TU_PUBLISHABLE_O_ANON_KEY"
```

> ⚠️ Usa **siempre** la llave pública (`publishable`/`anon`). **Nunca** pongas la
> `service_role`/`secret` en el cliente: la app rechaza esas llaves por seguridad.

1. _(Opcional)_ Para sincronizar proyectos, subtítulos y calendario entre PCs,
   ejecuta el contenido de **`supabase/schema.sql`** en el **SQL Editor** de Supabase.
2. Para el panel de administración y la gestión de licencias, ejecuta además
   **`supabase/admin-panel.sql`** (ver [`docs/licencias.md`](docs/licencias.md)).

El resto de variables (puerto, host, token, nivel de log, hashes de binarios) son
**opcionales** y están documentadas dentro de `.env.example`.

---

## Tests y calidad de código

- **Pruebas unitarias** de la lógica pura (tiempos de clip, SRT, constructor ASS,
  limpieza de audio, perfil de audio, licencias…):

  ```bash
  npm test
  ```

- **Lint + tipos** (ESLint con reglas de React Hooks y `tsc --noEmit` en modo estricto):

  ```bash
  npm run lint
  ```

- **Formato** con Prettier:

  ```bash
  npm run format        # escribe cambios
  npm run format:check  # solo verifica
  ```

El CI de GitHub Actions (`.github/workflows/build-windows-exe.yml`) ejecuta
`lint`, `test` y el build del editor, del servidor y del panel admin en cada PR.

---

## Compilar el `.exe` de Windows

### Opción A — Local, con un clic

1. Instala **Node.js 20+**.
2. Haz doble clic en **`COMPILAR-EXE-WINDOWS.bat`**.
3. Al terminar, los ejecutables quedan en la carpeta **`release\`**.

### Opción B — GitHub Actions (recomendado para publicar)

El workflow **`Build Windows EXE (ShortStudio + Admin)`**:

- En **cada PR / push a `main|master`** corre `lint` + `test` + `build` (verificación).
- Al **publicar un tag `vX.Y.Z`** (o lanzarlo manualmente con `workflow_dispatch`)
  compila en Windows y **publica un Release** con:
  - `KellyClipAi-Studio-Setup-X.Y.Z.exe` (instalador)
  - `KellyClipAi-Studio-Portable-X.Y.Z.exe` (portátil)
  - `ShortStudio-Admin-X.Y.Z.exe` (panel de administración independiente)

Configura `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (o `VITE_SUPABASE_ANON_KEY`)
en **Settings → Secrets and variables → Actions** para que el `.exe` incluya Supabase.

> 🔏 **Firma de código (recomendada):** para quitar el aviso de SmartScreen, añade los secretos
> `WIN_CSC_LINK` y `WIN_CSC_KEY_PASSWORD`. Ver [`docs/firma-codigo.md`](docs/firma-codigo.md).

---

## Estructura del proyecto

```
PROGRAMA SHORT/
├── src/                     # App React (interfaz del editor)
│   ├── components/          # Vistas y paneles (Create, Editor, Results, Settings…)
│   │   ├── editor/          # Lógica del editor de clips
│   │   ├── owner/           # Panel del propietario
│   │   └── sidebar/         # Secciones de la barra lateral
│   ├── hooks/               # Hooks de React (sesión, actualizaciones)
│   ├── stores/              # Estado global con Zustand
│   ├── utils/               # IA local, exportación, FFmpeg, subtítulos, DB…
│   ├── workers/             # Web Worker de Whisper
│   ├── lib/                 # Cliente Supabase
│   └── types/               # Tipos TypeScript del editor
├── server/                  # Servidor local Express
│   ├── routes/              # Endpoints: import-url, transcode, mediaJobs, groq…
│   ├── middleware/          # Autenticación por token y rate limiting
│   └── lib/                 # Runtime de binarios, errores, logger, procesos…
├── server.ts                # Arranque del servidor (dev + producción)
├── electron/                # Envoltorio de escritorio (main.cjs, preload.cjs)
├── admin/                   # ShortStudio Admin (panel de licencias, app aparte)
├── supabase/                # schema.sql y admin-panel.sql
├── tests/                   # Pruebas unitarias (Vitest)
├── docs/                    # Documentación (licencias, transcripción)
├── public/                  # Recursos estáticos
└── .github/workflows/       # CI: build de Windows + CodeQL
```

---

## Seguridad

- El servidor local escucha **solo en `127.0.0.1`** por defecto.
- La API local exige un **token** (cabecera `x-shortstudio-token` o cookie HttpOnly),
  comparado en tiempo constante, con **rate limiting** por ventana deslizante.
- Los binarios descargados (ffmpeg/ffprobe/yt-dlp/deno) se verifican por **SHA-256**.
- **Nunca** subas tu archivo `.env` al repositorio: ya está en `.gitignore`.
  Usa únicamente la llave pública de Supabase en el cliente.

---

## Contribuir

1. Crea una rama: `git checkout -b feat/mi-mejora`.
2. Sigue el estilo del proyecto (TypeScript estricto y comentarios claros; el código
   existente está en español, mantén ese criterio cuando aplique).
3. Antes de abrir el PR, ejecuta:
   ```bash
   npm run lint
   npm test
   npm run format
   ```
4. Abre el Pull Request describiendo el cambio. El CI debe pasar en verde.

---

**Autor:** Kelly Benjamin De La Cruz
