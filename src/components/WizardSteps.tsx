import { Check } from 'lucide-react';

const STEPS = [
  { n: 1, label: 'Vídeo' },
  { n: 2, label: 'Momentos' },
  { n: 3, label: 'Listo' },
] as const;

/**
 * Cabecera del asistente de creación: 1 Vídeo → 2 Momentos → 3 Listo.
 * Los pasos anteriores al actual se muestran completados con un check.
 */
export function WizardSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <nav
      aria-label="Pasos para crear tus clips"
      className="flex items-center justify-center gap-2 sm:gap-3"
    >
      {STEPS.map((step, i) => {
        const done = step.n < current;
        const active = step.n === current;
        return (
          <div key={step.n} className="flex items-center gap-2 sm:gap-3">
            {i > 0 && (
              <span
                aria-hidden="true"
                className="hidden sm:block w-10 lg:w-16 h-px bg-white/[0.12]"
              />
            )}
            <span className="flex items-center gap-2">
              <span
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
                  done
                    ? 'bg-emerald-500 text-white'
                    : active
                      ? 'bg-blue-600 text-white'
                      : 'border border-white/[0.25] text-slate-400'
                }`}
              >
                {done ? <Check className="w-4 h-4" /> : step.n}
              </span>
              <span
                className={`text-sm sm:text-base font-semibold whitespace-nowrap ${
                  active ? 'text-white' : done ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {step.n} {step.label}
              </span>
            </span>
          </div>
        );
      })}
    </nav>
  );
}
