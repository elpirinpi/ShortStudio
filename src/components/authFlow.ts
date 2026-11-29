// Flujo de registro con aprobación: qué mostrar tras crear la cuenta.
//
// Supabase Auth responde a signUp de dos formas:
// - Con sesión activa (la confirmación por correo está desactivada en
//   el proyecto): el usuario ya está dentro y la app le mostrará la
//   pantalla de «Cuenta pendiente de aprobación» que ya existe, porque
//   su perfil nace con approved = false.
// - Sin sesión (hay que confirmar el correo): primero debe pulsar el
//   enlace que le llega por correo; la aprobación viene después.

/** Qué pasó tras registrarse: sesión inmediata o confirmación por correo. */
export type SignupOutcome = 'session' | 'confirm-email';

export function signupOutcomeFromResult(hasSession: boolean): SignupOutcome {
  return hasSession ? 'session' : 'confirm-email';
}

export function signupSuccessMessage(outcome: SignupOutcome): string {
  if (outcome === 'session') {
    return 'Cuenta creada. Tu acceso queda pendiente de aprobación: cuando la administración apruebe tu cuenta, podrás entrar con tu correo y contraseña.';
  }
  return 'Cuenta creada. Revisa tu correo electrónico y pulsa el enlace de confirmación. Después tu acceso quedará pendiente de aprobación: cuando la administración apruebe tu cuenta, podrás iniciar sesión con tu correo y contraseña.';
}
