# Administración de licencias de ShortStudio

No habilitar el registro público. Crear el usuario en Authentication → Users. Copiar su UUID desde el panel. Las siguientes llamadas son exclusivamente para el SQL Editor del propietario; nunca distribuir credenciales administrativas en Electron. Los comandos con `:uid` usan un parámetro: en el editor sustituirlo por el UUID entre comillas simples.

- Prueba de dos horas desde el primer acceso: `select studio_private.give_trial(:uid, interval '2 hours');`
- Prueba de tres días que debe activarse antes de siete días: `select studio_private.give_trial(:uid, interval '3 days', now() + interval '7 days');`
- Prueba inmediata hasta un instante concreto: `select studio_private.give_trial(:uid, timestamptz '2027-01-31 18:00:00-05' - now(), null, true);` (elige una fecha futura).
- Comprar, convertir o renovar: `select studio_private.renew(:uid, 2);` (1, 2, 3 o 6 meses naturales). Una renovación conserva los días activos; una licencia vencida se cuenta desde ahora. Renovar no levanta una suspensión.
- Suspender/reactivar: `select studio_private.set_suspended(:uid, true);` / `select studio_private.set_suspended(:uid, false);`.
- Revisar: `select user_id,kind,started_at,expires_at,suspended from studio_private.licenses;`

La prueba solo se activa al comprobar la licencia con la sesión de ese usuario. Cambiar de PC no reinicia el plazo. Las reglas de nube comprueban titular y vigencia en cada operación. La administración no concede acceso automáticamente a cuentas históricas. Antes de publicar el cliente, asignar manualmente licencia a los usuarios autorizados; verificar en dos máquinas y preparar un destino real de invitaciones antes de enviar correos. Las versiones antiguas no incorporan el bloqueo local. No protege los archivos exportados ni sustituye las cuentas separadas del sistema operativo.
