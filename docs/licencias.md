# Administración de licencias de ShortStudio

El registro está abierto pero con aprobación (ver la sección siguiente): el usuario crea su cuenta y queda pendiente hasta que el propietario la aprueba. También se puede seguir creando el usuario a mano en Authentication → Users y aprobarlo después. Las siguientes llamadas son exclusivamente para el SQL Editor del propietario; nunca distribuir credenciales administrativas en Electron. Los comandos con `:uid` usan un parámetro: en el editor sustituirlo por el UUID entre comillas simples.

## Registro de usuarios con aprobación

1. En la pantalla de acceso, el usuario pulsa «Crear cuenta» y se registra con su correo y su contraseña. La contraseña queda cifrada en Supabase Auth: nadie puede verla, ni siquiera el propietario (solo podría restablecerla, nunca leerla).
2. Si el proyecto Supabase exige confirmación por correo, primero debe pulsar el enlace que le llega; si no, su sesión se abre al momento. En ambos casos su perfil nace con `approved = false` (trigger sobre `auth.users` que rellena `public.profiles`).
3. Sin aprobación, la app no le deja entrar: ve la pantalla de «Cuenta pendiente de aprobación» (y, según el orden de comprobaciones, la de bloqueo por licencia con el WhatsApp de contacto). Aprobar la cuenta NO le da licencia: después hay que darle una prueba o una licencia desde el panel, como a cualquier cuenta.
4. El propietario la aprueba desde el panel Admin, sección «Cuentas pendientes de aprobación» (correo y fecha de registro, botón «Aprobar cuenta»), o en el detalle de la cuenta si ya aparece en la lista. Esa sección usa la función `studio_panel_pending_accounts()` del script `supabase/admin-panel.sql` (devuelve id, correo y fecha de alta de los perfiles con `approved = false`, protegida con `studio_is_owner()`); sin ese script actualizado, el panel funciona como antes y la aprobación puede hacerse con el UPDATE documentado en `schema.sql`.
5. Al aprobarla, el usuario ya puede iniciar sesión con su correo y contraseña de siempre.

- Prueba de dos horas desde el primer acceso: `select studio_private.give_trial(:uid, interval '2 hours');`
- Prueba de tres días que debe activarse antes de siete días: `select studio_private.give_trial(:uid, interval '3 days', now() + interval '7 days');`
- Prueba inmediata hasta un instante concreto: `select studio_private.give_trial(:uid, timestamptz '2027-01-31 18:00:00-05' - now(), null, true);` (elige una fecha futura).
- Comprar, convertir o renovar: `select studio_private.renew(:uid, 2);` (1, 2, 3 o 6 meses naturales). Una renovación conserva los días activos; una licencia vencida se cuenta desde ahora. Renovar no levanta una suspensión.
- Suspender/reactivar: `select studio_private.set_suspended(:uid, true);` / `select studio_private.set_suspended(:uid, false);`.
- Revisar: `select user_id,kind,started_at,expires_at,suspended from studio_private.licenses;`

La prueba solo se activa al comprobar la licencia con la sesión de ese usuario. Cambiar de PC no reinicia el plazo. Las reglas de nube comprueban titular y vigencia en cada operación. La administración no concede acceso automáticamente a cuentas históricas. Antes de publicar el cliente, asignar manualmente licencia a los usuarios autorizados; verificar en dos máquinas y preparar un destino real de invitaciones antes de enviar correos. Las versiones antiguas no incorporan el bloqueo local. No protege los archivos exportados ni sustituye las cuentas separadas del sistema operativo.

## Panel de administración (ShortStudio Admin)

El panel del propietario muestra un resumen con estadísticas (totales, activas, en prueba, por vencer en 7 días, vencidas, suspendidas y pendientes), permite buscar por correo, filtrar por estado, ordenar la tabla por correo, estado o vencimiento, ver el detalle de cada cuenta, exportar la lista a CSV y gestionar cada licencia: iniciar pruebas (2 horas, 1, 3 o 7 días, o duración personalizada), renovar por meses (1, 2, 3 o 6), suspender o reactivar el acceso y quitar la licencia por completo. La opción de prueba está siempre disponible, también para cuentas que ya tuvieron una. Las licencias que vencen en 7 días o menos se marcan «por vencer» y un aviso en la parte superior lleva directo a ese filtro.

Varias funciones del panel necesitan un script adicional, una sola vez, en el SQL Editor: `supabase/admin-panel.sql`. Es aditivo (no cambia ninguna función actual) y crea, protegidas por `studio_is_owner()`, las funciones para aprobar o revocar cuentas desde el panel, listar las cuentas pendientes de aprobación con su correo (`studio_panel_pending_accounts`), extender licencias por días exactos (+30, +90, +365) o hasta una fecha concreta, quitar una licencia por completo (la cuenta vuelve a «Sin licencia», como si nunca se le hubiera dado; es distinto de suspender, que conserva la licencia) y dar otra prueba a una cuenta que ya tuvo una (la prueba nueva sustituye a la licencia actual y cuenta desde el primer acceso). Sin ese script, el panel funciona como antes y simplemente no muestra esos botones. El script es idempotente: si ya ejecutaste una versión anterior, vuelve a ejecutarlo entero para activar las funciones nuevas. La versión actual corrige además un fallo que hacía que revocar una licencia, extenderla por días y dar otra prueba devolvieran «No se pudo confirmar el cambio» aunque el script se hubiera creado sin errores (en los logs de Postgres se veía `column reference "request_id" is ambiguous`): si te pasaba, vuelve a ejecutar el archivo entero y esas acciones ya funcionan, sin perder ningún dato.

## Pantalla de bloqueo del editor

Cuando la comprobación de licencia no deja entrar al editor (cuenta sin licencia, licencia vencida o cuenta suspendida), el usuario ve una pantalla con un mensaje amable según su caso y el botón «Contactar por WhatsApp», que abre https://wa.me/18493987411 (WhatsApp 849-398-7411) para pedir o renovar su licencia.
