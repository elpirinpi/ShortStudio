-- Esquema de sincronización en la nube para KellyClipAi Studio (ShortStudio)
-- Ejecuta este script una sola vez en el SQL Editor de tu proyecto Supabase.

CREATE TABLE IF NOT EXISTS public.shortstudio_projects (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS public.shortstudio_scheduled_posts (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  data JSONB NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS public.shortstudio_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shortstudio_projects_updated
  ON public.shortstudio_projects (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_shortstudio_posts_scheduled
  ON public.shortstudio_scheduled_posts (user_id, scheduled_at ASC);

ALTER TABLE public.shortstudio_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shortstudio_scheduled_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shortstudio_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "shortstudio_projects_owner" ON public.shortstudio_projects;
CREATE POLICY "shortstudio_projects_owner"
  ON public.shortstudio_projects
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "shortstudio_posts_owner" ON public.shortstudio_scheduled_posts;
CREATE POLICY "shortstudio_posts_owner"
  ON public.shortstudio_scheduled_posts
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "shortstudio_settings_owner" ON public.shortstudio_settings;
CREATE POLICY "shortstudio_settings_owner"
  ON public.shortstudio_settings
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ============================================================
-- Acceso controlado: perfiles con aprobación manual de cuentas
-- ============================================================
-- El registro público está desactivado en la app: las cuentas las crea
-- la administración desde el panel de Supabase (Authentication → Users).
-- Cada usuario tiene un perfil con el campo "approved". Mientras
-- approved = false, la app bloquea el acceso tras iniciar sesión.
--
-- Para aprobar una cuenta, ejecuta en el SQL Editor:
--   UPDATE public.profiles SET approved = true WHERE email = 'correo@ejemplo.com';
-- (o edita la fila directamente en Table Editor → profiles).

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  approved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Cada usuario solo puede LEER su propio perfil. No hay políticas de
-- INSERT/UPDATE/DELETE para el cliente: nadie puede aprobarse a sí
-- mismo ni modificar su perfil desde la app.
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles
  FOR SELECT
  USING (auth.uid() = id);

-- Crea el perfil (approved = false) automáticamente cuando la
-- administración registra un usuario nuevo en Supabase Auth.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, approved)
  VALUES (NEW.id, NEW.email, FALSE)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Perfiles para los usuarios que ya existían antes de aplicar este
-- script (quedan pendientes de aprobación hasta que se aprueben arriba).
INSERT INTO public.profiles (id, email, approved)
SELECT id, email, FALSE FROM auth.users
ON CONFLICT (id) DO NOTHING;
