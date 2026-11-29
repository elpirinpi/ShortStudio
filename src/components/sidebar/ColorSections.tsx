import { RotateCcw, Trash2 } from 'lucide-react';
import type { LeftSidebarProps, ColorPresetName } from '../LeftSidebar';
import type { WatermarkPos } from '../../types/editor';

/** Secciones de color y audio: corrección de color, mezcla y marca de agua. */
export function ColorSections(props: LeftSidebarProps & { applyColorPreset: (preset: ColorPresetName) => void }) {
  const { settings, hasBgm, bgmName, onUpdateSetting, onResetColor, onRemoveBgm, applyColorPreset } = props;
  return (
    <>
            <section className="p-4 flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200">Corrección de Color</h2>
                <button
                  type="button"
                  onClick={onResetColor}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-100 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'original', label: 'Base' },
                    { id: 'cine', label: 'Cine' },
                    { id: 'vibrant', label: 'Vivo' },
                    { id: 'bw', label: 'B&N' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyColorPreset(preset.id)}
                    className="py-1.5 px-1 rounded-lg text-[11px] font-medium bg-[#181c25] text-slate-200 hover:bg-[#222836] cursor-pointer transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Brillo</span>
                  <span className="font-mono-tabular text-blue-400">{settings.bright}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={160}
                  value={settings.bright}
                  onChange={(e) => onUpdateSetting('bright', Number(e.target.value))}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Contraste</span>
                  <span className="font-mono-tabular text-blue-400">{settings.contrast}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={160}
                  value={settings.contrast}
                  onChange={(e) => onUpdateSetting('contrast', Number(e.target.value))}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Saturación</span>
                  <span className="font-mono-tabular text-blue-400">{settings.sat}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={200}
                  value={settings.sat}
                  onChange={(e) => onUpdateSetting('sat', Number(e.target.value))}
                />
              </div>
            </section>

            <section className="p-4 flex flex-col gap-3.5">
              <h2 className="text-xs font-semibold text-slate-200">Mezcla de Audio</h2>
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Audio del Video</span>
                  <span className="font-mono-tabular text-blue-400">{settings.volVideo}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={settings.volVideo}
                  onChange={(e) => onUpdateSetting('volVideo', Number(e.target.value))}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Música de Fondo</span>
                  <span className="font-mono-tabular text-blue-400">{settings.volBgm}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={settings.volBgm}
                  onChange={(e) => onUpdateSetting('volBgm', Number(e.target.value))}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-xs text-slate-400 truncate">
                  {hasBgm ? bgmName : 'Sin música cargada'}
                </span>
                {hasBgm && (
                  <button
                    type="button"
                    onClick={onRemoveBgm}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-rose-300 bg-rose-500/12 hover:bg-rose-500/22 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Quitar</span>
                  </button>
                )}
              </div>
            </section>

            <section className="p-4 flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200">Marca de Agua / Brand Kit</h2>
                <input
                  type="checkbox"
                  checked={Boolean(settings.watermarkEnabled)}
                  onChange={(e) => onUpdateSetting('watermarkEnabled', e.target.checked)}
                  className="w-4 h-4 accent-blue-500 cursor-pointer"
                  aria-label="Activar marca de agua"
                />
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-slate-400">Texto o @usuario de marca</span>
                <input
                  type="text"
                  value={settings.watermarkText ?? '@tu_canal'}
                  onChange={(e) => onUpdateSetting('watermarkText', e.target.value)}
                  placeholder="@tu_marca"
                  className="w-full bg-[#0b0d12] border border-white/[0.06] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-400">Posición</span>
                  <select
                    value={settings.watermarkPos || 'top-right'}
                    onChange={(e) =>
                      onUpdateSetting('watermarkPos', e.target.value as WatermarkPos)
                    }
                    className="bg-[#0b0d12] border border-white/[0.06] rounded-lg px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                  >
                    <option value="top-left">Superior Izquierda</option>
                    <option value="top-right">Superior Derecha</option>
                    <option value="bottom-left">Inferior Izquierda</option>
                    <option value="bottom-right">Inferior Derecha</option>
                  </select>
                </label>

                <div className="flex flex-col gap-1.5 justify-center">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Opacidad</span>
                    <span className="font-mono-tabular text-blue-400">
                      {settings.watermarkOpacity ?? 75}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={settings.watermarkOpacity ?? 75}
                    onChange={(e) => onUpdateSetting('watermarkOpacity', Number(e.target.value))}
                  />
                </div>
              </div>
            </section>
    </>
  );
}
