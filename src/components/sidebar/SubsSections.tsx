import { Sparkles } from 'lucide-react';
import type { LeftSidebarProps, SubtitlePresetName } from '../LeftSidebar';
import type { HookStyle, SubBgMode, SubMode, TransitionInType } from '../../types/editor';

/** Secciones de subtítulos: plantillas, animación, tipografía y posición. */
export function SubsSections(props: LeftSidebarProps & { applySubPreset: (preset: SubtitlePresetName) => void }) {
  const { settings, onUpdateSetting, onApplySubtitlePreset, applySubPreset } = props;
  return (
    <>
            <section className="p-4 flex flex-col gap-3">
              <h2 className="text-xs font-semibold text-slate-200">Plantillas Virales</h2>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'hormozi', label: 'Hormozi' },
                    { id: 'mrbeast', label: 'MrBeast' },
                    { id: 'capcut', label: 'CapCut' },
                    { id: 'tiktok', label: 'TikTok' },
                    { id: 'glass', label: 'Cristal' },
                    { id: 'minimal', label: 'Minimal' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applySubPreset(preset.id)}
                    className="py-1.5 px-2 rounded-lg text-xs font-medium bg-[#181c25] text-slate-200 hover:bg-[#222836] hover:text-white cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                  <span>Gancho Superior y Transición</span>
                </h2>
                <input
                  type="checkbox"
                  checked={Boolean(settings.hookEnabled)}
                  onChange={(e) => onUpdateSetting('hookEnabled', e.target.checked)}
                  className="w-4 h-4 accent-blue-500 cursor-pointer"
                  aria-label="Activar título gancho superior"
                />
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-slate-400">Transición de entrada</span>
                <select
                  value={settings.transitionIn || 'none'}
                  onChange={(e) =>
                    onUpdateSetting('transitionIn', e.target.value as TransitionInType)
                  }
                  className="bg-[#0b0d12] border border-white/[0.06] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                >
                  <option value="none">Sin transición</option>
                  <option value="zoom-punch">Zoom Punch (TikTok)</option>
                  <option value="slide-up">Deslizar hacia arriba</option>
                  <option value="fade">Fundido suave</option>
                </select>
              </label>

              {settings.hookEnabled && (
                <div className="flex flex-col gap-2.5 pt-2 border-t border-white/[0.06]">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-slate-400">Texto del gancho superior</span>
                    <input
                      type="text"
                      value={settings.hookText || ''}
                      onChange={(e) => onUpdateSetting('hookText', e.target.value)}
                      placeholder="Ej: El secreto que nadie te cuenta"
                      className="w-full bg-[#0b0d12] border border-white/[0.06] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-1 bg-[#0b0d12] p-1 rounded-xl">
                    {(
                      [
                        { id: 'white-box', label: 'Caja Blanca', bg: '#ffffff', txt: '#0f172a' },
                        { id: 'dark-neon', label: 'Oscuro Neón', bg: '#0f172a', txt: '#ffffff' },
                        { id: 'red-hook', label: 'Alerta Roja', bg: '#e11d48', txt: '#ffffff' },
                        { id: 'minimal-clean', label: 'Texto Limpio', bg: '#000000', txt: '#ffffff' },
                      ] as Array<{ id: HookStyle; label: string; bg: string; txt: string }>
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          onApplySubtitlePreset({
                            hookStyle: st.id,
                            hookBgColor: st.bg,
                            hookTextColor: st.txt,
                          })
                        }
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          (settings.hookStyle || 'white-box') === st.id
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-400">Duración</span>
                      <select
                        value={settings.hookDurationSec ?? 3.5}
                        onChange={(e) =>
                          onUpdateSetting('hookDurationSec', Number(e.target.value))
                        }
                        className="bg-[#0b0d12] border border-white/[0.06] rounded-lg px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                      >
                        <option value={3.5}>Primeros 3.5s</option>
                        <option value={5}>Primeros 5s</option>
                        <option value={0}>Todo el clip</option>
                      </select>
                    </label>
                    <div className="flex flex-col gap-1 justify-center">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">Altura</span>
                        <span className="font-mono-tabular text-blue-400">
                          {settings.hookY ?? 14}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={36}
                        value={settings.hookY ?? 14}
                        onChange={(e) => onUpdateSetting('hookY', Number(e.target.value))}
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>

            <section className="p-4 flex flex-col gap-3">
              <h2 className="text-xs font-semibold text-slate-200">Animación y Fondo</h2>
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-slate-400">Modo de palabra</span>
                <select
                  value={settings.subMode}
                  onChange={(e) => onUpdateSetting('subMode', e.target.value as SubMode)}
                  className="bg-[#0b0d12] border border-white/[0.06] rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                >
                  <option value="karaoke">Karaoke (Resalte suave)</option>
                  <option value="bounce">Rebote Elástico (Salto activo)</option>
                  <option value="reveal">Revelado Progresivo (Palabra a palabra)</option>
                  <option value="classic">Bloque Estático (Usa *palabra*)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-slate-400">Estilo de fondo</span>
                <div className="grid grid-cols-2 gap-1 bg-[#0b0d12] p-1 rounded-xl">
                  {(
                    [
                      { id: 'none', label: 'Sin fondo' },
                      { id: 'word-pill', label: 'Píldora activa' },
                      { id: 'line-box', label: 'Caja sólida' },
                      { id: 'glass-card', label: 'Tarjeta cristal' },
                    ] as Array<{ id: SubBgMode; label: string }>
                  ).map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => onUpdateSetting('subBgMode', bg.id)}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        settings.subBgMode === bg.id
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {bg.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer pt-0.5">
                <span>Entrada Pop-In del bloque</span>
                <input
                  type="checkbox"
                  checked={settings.subPop}
                  onChange={(e) => onUpdateSetting('subPop', e.target.checked)}
                  className="w-4 h-4 accent-blue-500 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Todo en mayúsculas</span>
                <input
                  type="checkbox"
                  checked={settings.subUpper}
                  onChange={(e) => onUpdateSetting('subUpper', e.target.checked)}
                  className="w-4 h-4 accent-blue-500 cursor-pointer"
                />
              </label>
            </section>

            <section className="p-4 flex flex-col gap-3.5">
              <h2 className="text-xs font-semibold text-slate-200">Tipografía y Posición</h2>
              <select
                value={settings.subFont}
                onChange={(e) => onUpdateSetting('subFont', e.target.value)}
                className="bg-[#0b0d12] border border-white/[0.06] rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
              >
                <option value="'Montserrat', Impact, sans-serif">Montserrat Black</option>
                <option value="'Anton', Impact, sans-serif">Anton Impact</option>
                <option value="'Poppins', sans-serif">Poppins ExtraBold</option>
                <option value="'Oswald', Impact, sans-serif">Oswald Condensed</option>
                <option value="'Plus Jakarta Sans', sans-serif">Plus Jakarta Sans</option>
              </select>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Tamaño</span>
                  <span className="font-mono-tabular text-blue-400">{settings.subSize}px</span>
                </div>
                <input
                  type="range"
                  min={32}
                  max={110}
                  value={settings.subSize}
                  onChange={(e) => onUpdateSetting('subSize', Number(e.target.value))}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Altura Vertical</span>
                  <div className="flex items-center gap-1">
                    {[
                      { label: 'Arriba', val: 24 },
                      { label: 'Centro', val: 50 },
                      { label: 'Abajo', val: 70 },
                    ].map((pos) => (
                      <button
                        key={pos.label}
                        type="button"
                        onClick={() => onUpdateSetting('subY', pos.val)}
                        className="px-1.5 py-0.5 rounded text-[10px] bg-[#181c25] text-slate-300 hover:bg-[#222836] hover:text-white cursor-pointer"
                      >
                        {pos.label}
                      </button>
                    ))}
                    <span className="font-mono-tabular text-blue-400 ml-1">
                      {settings.subY}%
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={15}
                  max={86}
                  value={settings.subY}
                  onChange={(e) => onUpdateSetting('subY', Number(e.target.value))}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Ancho Máximo</span>
                  <span className="font-mono-tabular text-blue-400">
                    {settings.subMaxWidth}px
                  </span>
                </div>
                <input
                  type="range"
                  min={560}
                  max={960}
                  step={20}
                  value={settings.subMaxWidth}
                  onChange={(e) => onUpdateSetting('subMaxWidth', Number(e.target.value))}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-300">Contorno</span>
                    <span className="font-mono-tabular text-blue-400">{settings.subStroke}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    value={settings.subStroke}
                    onChange={(e) => onUpdateSetting('subStroke', Number(e.target.value))}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-300">Sombra</span>
                    <span className="font-mono-tabular text-blue-400">{settings.subShadow}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={36}
                    value={settings.subShadow}
                    onChange={(e) => onUpdateSetting('subShadow', Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Texto</span>
                  <input
                    type="color"
                    value={settings.subColor}
                    onChange={(e) => onUpdateSetting('subColor', e.target.value)}
                    className="w-full h-8 bg-[#0b0d12] border border-white/[0.06] rounded-lg p-0.5 cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Énfasis</span>
                  <input
                    type="color"
                    value={settings.subHighlight}
                    onChange={(e) => onUpdateSetting('subHighlight', e.target.value)}
                    className="w-full h-8 bg-[#0b0d12] border border-white/[0.06] rounded-lg p-0.5 cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Borde</span>
                  <input
                    type="color"
                    value={settings.subStrokeColor}
                    onChange={(e) => onUpdateSetting('subStrokeColor', e.target.value)}
                    className="w-full h-8 bg-[#0b0d12] border border-white/[0.06] rounded-lg p-0.5 cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Fondo</span>
                  <input
                    type="color"
                    value={settings.subBgColor}
                    onChange={(e) => onUpdateSetting('subBgColor', e.target.value)}
                    className="w-full h-8 bg-[#0b0d12] border border-white/[0.06] rounded-lg p-0.5 cursor-pointer"
                  />
                </label>
              </div>
            </section>
    </>
  );
}
