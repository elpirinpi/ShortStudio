-- ============================================================
-- Funciones extra del panel de administración (OwnerPanel v2)
-- ============================================================
-- OPCIONAL pero necesario para dos funciones nuevas del panel:
--   1. Aprobar o revocar cuentas desde el panel (sin abrir el SQL Editor).
--   2. Extender licencias por días exactos (+30/+90/+365) o hasta una
--      fecha concreta, además de la renovación por meses que ya existe.
--
-- Es ADITIVO: no modifica ni reemplaza ninguna función o tabla actual
-- (studio_is_owner, studio_panel_accounts, studio_panel_change y
-- studio_private.licenses quedan como están). Solo crea una tabla
-- pequeña de idempotencia y tres funciones nuevas, todas protegidas
-- con studio_is_owner(): si quien llama no es el propietario, fallan.
--
-- El panel detecta si estas funciones existen: si no se ha ejecutado
-- este script, el panel funciona como antes y simplemente no muestra
-- los botones nuevos. Ejecutarlo una sola vez en el SQL Editor.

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
  UPDATE public.profiles SET approved = approved_value WHERE id = target;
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
  IF days IS NULL OR days < 1 OR days > 3650 THEN
    RAISE EXCEPTION 'invalid days';
  END IF;

  INSERT INTO studio_private.panel_action_requests (request_id)
  VALUES (request_id)
  ON CONFLICT (request_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN; -- esta petición ya se aplicó (reintento del panel)
  END IF;

  UPDATE studio_private.licenses
  SET kind = 'paid',
      started_at = COALESCE(started_at, NOW()),
      expires_at = GREATEST(COALESCE(expires_at, NOW()), NOW())
        + make_interval(days => days)
  WHERE user_id = target;

  IF NOT FOUND THEN
    INSERT INTO studio_private.licenses (user_id, kind, started_at, expires_at, suspended)
    VALUES (target, 'paid', NOW(), NOW() + make_interval(days => days), FALSE);
  END IF;
END;
$$;

-- Solo usuarios con sesión pueden intentar llamarlas (y dentro ya se
-- exige ser el propietario). Sin esto, Postgres concede la ejecución
-- a todo el mundo por defecto.
REVOKE EXECUTE ON FUNCTION public.studio_panel_accounts_extra() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_panel_accounts_extra() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.studio_panel_set_approved(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_panel_set_approved(UUID, BOOLEAN) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.studio_panel_extend(UUID, UUID, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_panel_extend(UUID, UUID, INTEGER) TO authenticated;
