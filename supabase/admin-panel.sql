-- ============================================================
-- Funciones extra del panel de administración (OwnerPanel v2)
-- ============================================================
-- OPCIONAL pero necesario para las funciones avanzadas del panel:
--   1. Aprobar o revocar cuentas desde el panel (sin abrir el SQL Editor).
--   2. Extender licencias por días exactos (+30/+90/+365) o hasta una
--      fecha concreta, además de la renovación por meses que ya existe.
--   3. Quitar una licencia por completo (dejar la cuenta «Sin
--      licencia», como si nunca se le hubiera dado).
--   4. Dar otra prueba a una cuenta que ya tuvo una (la prueba normal
--      del panel solo sirve para cuentas que nunca han tenido nada).
--   5. Ver las cuentas recién registradas pendientes de aprobación
--      CON su correo, para aprobarlas desde el panel aunque todavía
--      no tengan ninguna licencia (registro con aprobación).
--
-- Es ADITIVO: no modifica ni reemplaza ninguna función o tabla actual
-- (studio_is_owner, studio_panel_accounts, studio_panel_change y
-- studio_private.licenses quedan como están). Solo crea una tabla
-- pequeña de idempotencia y las funciones nuevas, todas protegidas
-- con studio_is_owner(): si quien llama no es el propietario, fallan.
--
-- El panel detecta si estas funciones existen: si no se ha ejecutado
-- este script, el panel funciona como antes y simplemente no muestra
-- los botones nuevos. Ejecutarlo una sola vez en el SQL Editor. El
-- script es idempotente: si ya ejecutaste una versión anterior,
-- vuelve a ejecutarlo entero para activar las funciones nuevas.
--
-- Corrección importante (error 42702): en las funciones con
-- request_id, los parámetros se cualifican SIEMPRE con el nombre de
-- la función (p. ej. studio_panel_extend.request_id). Sin cualificar,
-- el parámetro request_id chocaba con la columna del mismo nombre de
-- panel_action_requests y Postgres fallaba AL EJECUTARLAS con
-- «column reference "request_id" is ambiguous», aunque el script se
-- creara sin errores (PL/pgSQL no valida el cuerpo al crear la
-- función) y el panel solo mostraba «No se pudo confirmar el cambio».
-- Si te pasaba eso al revocar, extender por días o dar otra prueba,
-- vuelve a ejecutar este archivo entero: las funciones se reemplazan
-- ya corregidas (CREATE OR REPLACE) y no se pierde ningún dato.

-- Idempotencia de la extensión por días: cada request_id se aplica
-- como máximo una vez, igual que hace studio_panel_change.
CREATE TABLE IF NOT EXISTS studio_private.panel_action_requests (
  request_id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Datos extra de cada cuenta para el panel: aprobación y fecha de alta
-- (de public.profiles). Devuelve una fila por perfil.
CREATE OR REPLACE FUNCTION public.studio_panel_accounts_extra()
RETURNS TABLE (account_id UUID, approved BOOLEAN, created_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.studio_is_owner() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY
    SELECT p.id, p.approved, p.created_at
    FROM public.profiles p;
END;
$$;

-- Cuentas pendientes de aprobación CON correo: las que se registraron
-- solas (approved = false en public.profiles). La señal de extras
-- (studio_panel_accounts_extra) no devuelve el correo y la lista base
-- de licencias puede no incluir a quien aún no tiene licencia, así
-- que el panel usa esta función para mostrarlas y poder aprobarlas
-- con studio_panel_set_approved.
CREATE OR REPLACE FUNCTION public.studio_panel_pending_accounts()
RETURNS TABLE (account_id UUID, email TEXT, created_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.studio_is_owner() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY
    SELECT p.id, p.email, p.created_at
    FROM public.profiles p
    WHERE p.approved = false
    ORDER BY p.created_at ASC;
END;
$$;

-- Aprueba (approved_value = true) o revoca (false) una cuenta.
-- Es la misma operación que el UPDATE manual documentado en
-- schema.sql, pero sin salir del panel.
CREATE OR REPLACE FUNCTION public.studio_panel_set_approved(
  target UUID,
  approved_value BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.studio_is_owner() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  -- Parámetros cualificados con el nombre de la función, como en el
  -- resto del archivo: aquí no chocaban con ninguna columna, pero se
  -- mantiene el mismo estilo a prueba de ambigüedades.
  UPDATE public.profiles
  SET approved = studio_panel_set_approved.approved_value
  WHERE id = studio_panel_set_approved.target;
END;
$$;

-- Extiende la licencia un número exacto de días, con la misma
-- semántica documentada para renovar: si la licencia sigue activa se
-- suma al vencimiento actual; si ya venció (o no existe), se cuenta
-- desde ahora. Convierte la licencia en pagada (kind = 'paid') y NO
-- levanta una suspensión.
CREATE OR REPLACE FUNCTION public.studio_panel_extend(
  request_id UUID,
  target UUID,
  days INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = studio_private, public
AS $$
BEGIN
  IF NOT public.studio_is_owner() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF studio_panel_extend.days IS NULL OR studio_panel_extend.days < 1
    OR studio_panel_extend.days > 3650 THEN
    RAISE EXCEPTION 'invalid days';
  END IF;

  -- Idempotencia sin ambigüedad: se comprueba antes con el parámetro
  -- cualificado (ver la nota del encabezado sobre el error 42702) y el
  -- INSERT va sin ON CONFLICT. Si algo falla después, la transacción
  -- de la llamada deshace también este registro.
  IF EXISTS (
    SELECT 1
    FROM studio_private.panel_action_requests r
    WHERE r.request_id = studio_panel_extend.request_id
  ) THEN
    RETURN; -- esta petición ya se aplicó (reintento del panel)
  END IF;
  INSERT INTO studio_private.panel_action_requests (request_id)
  VALUES (studio_panel_extend.request_id);

  UPDATE studio_private.licenses
  SET kind = 'paid',
      started_at = COALESCE(started_at, NOW()),
      expires_at = GREATEST(COALESCE(expires_at, NOW()), NOW())
        + make_interval(days => studio_panel_extend.days)
  WHERE user_id = studio_panel_extend.target;

  IF NOT FOUND THEN
    INSERT INTO studio_private.licenses (user_id, kind, started_at, expires_at, suspended)
    VALUES (studio_panel_extend.target, 'paid', NOW(), NOW() + make_interval(days => studio_panel_extend.days), FALSE);
  END IF;
END;
$$;

-- Quita la licencia por completo: borra la fila de la licencia y la
-- cuenta vuelve al estado «Sin licencia» (none), como si nunca se le
-- hubiera dado. Es distinto de suspender (la suspensión conserva la
-- licencia y su vencimiento). Sirve para deshacer una licencia dada
-- por error. Idempotente por request_id, como las demás acciones.
CREATE OR REPLACE FUNCTION public.studio_panel_revoke_license(
  request_id UUID,
  target UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = studio_private, public
AS $$
BEGIN
  IF NOT public.studio_is_owner() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Mismo patrón de idempotencia sin ambigüedad que en
  -- studio_panel_extend (parámetro cualificado, sin ON CONFLICT).
  IF EXISTS (
    SELECT 1
    FROM studio_private.panel_action_requests r
    WHERE r.request_id = studio_panel_revoke_license.request_id
  ) THEN
    RETURN; -- esta petición ya se aplicó (reintento del panel)
  END IF;
  INSERT INTO studio_private.panel_action_requests (request_id)
  VALUES (studio_panel_revoke_license.request_id);

  DELETE FROM studio_private.licenses
  WHERE user_id = studio_panel_revoke_license.target;
END;
$$;

-- Da una prueba nueva a una cuenta que ya tiene o tuvo licencia o
-- prueba. Primero borra la licencia actual (sea cual sea su estado)
-- y después concede la prueba con la misma función documentada de
-- siempre (studio_private.give_trial), así la prueba nueva empieza a
-- contar desde el primer acceso, igual que la primera. Idempotente
-- por request_id.
CREATE OR REPLACE FUNCTION public.studio_panel_grant_trial(
  request_id UUID,
  target UUID,
  minutes INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = studio_private, public
AS $$
BEGIN
  IF NOT public.studio_is_owner() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF studio_panel_grant_trial.minutes IS NULL
    OR studio_panel_grant_trial.minutes < 1
    OR studio_panel_grant_trial.minutes > 525600 THEN
    RAISE EXCEPTION 'invalid minutes';
  END IF;

  -- Mismo patrón de idempotencia sin ambigüedad que en
  -- studio_panel_extend (parámetro cualificado, sin ON CONFLICT).
  IF EXISTS (
    SELECT 1
    FROM studio_private.panel_action_requests r
    WHERE r.request_id = studio_panel_grant_trial.request_id
  ) THEN
    RETURN; -- esta petición ya se aplicó (reintento del panel)
  END IF;
  INSERT INTO studio_private.panel_action_requests (request_id)
  VALUES (studio_panel_grant_trial.request_id);

  DELETE FROM studio_private.licenses
  WHERE user_id = studio_panel_grant_trial.target;
  PERFORM studio_private.give_trial(
    studio_panel_grant_trial.target,
    make_interval(mins => studio_panel_grant_trial.minutes));
END;
$$;

-- Solo usuarios con sesión pueden intentar llamarlas (y dentro ya se
-- exige ser el propietario). Sin esto, Postgres concede la ejecución
-- a todo el mundo por defecto.
REVOKE EXECUTE ON FUNCTION public.studio_panel_accounts_extra() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_panel_accounts_extra() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.studio_panel_pending_accounts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_panel_pending_accounts() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.studio_panel_set_approved(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_panel_set_approved(UUID, BOOLEAN) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.studio_panel_extend(UUID, UUID, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_panel_extend(UUID, UUID, INTEGER) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.studio_panel_revoke_license(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_panel_revoke_license(UUID, UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.studio_panel_grant_trial(UUID, UUID, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_panel_grant_trial(UUID, UUID, INTEGER) TO authenticated;
