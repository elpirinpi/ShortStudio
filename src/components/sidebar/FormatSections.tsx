import { LoaderCircle, RotateCcw, ScanFace } from 'lucide-react';
import type { LeftSidebarProps } from '../LeftSidebar';
import type { FitMode, TargetRatio } from '../../types/editor';

/** Secciones de encuadre: formato, seguimiento de rostro y recorte/velocidad. */
export function FormatSections(props: LeftSidebarProps) {
  const { settings, duration, hasMediaOrDemo, trackingFaces, faceTrackProgress, faceTrackStatus, onUpdateSetting, onTrimStartChange, onTrimEndChange, onResetFraming, onRunFaceTracking, onClearFaceTracking } = props;
  return (
    <>
            <section className="p-4 flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200">Formato y Encuadre</h2>
                <button
                  type="button"
                  onClick={onResetFraming}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-100 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restablecer</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1 bg-[#0b0d12] p-1 rounded-xl">
                {(
                  [
                    { id: '9:16', label: '9:16 Short' },
                    { id: '1:1', label: '1:1 Cuadrado' },
                    { id: '16:9', label: '16:9 Horiz.' },
                  ] as Array<{ id: TargetRatio; label: string }>
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onUpdateSetting('ratio', r.id)}
                    className={`py-1.5 px-1.5 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      settings.ratio === r.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-1 bg-[#0b0d12] p-1 rounded-xl">
                {(
                  [
                    { id: 'cover', label: 'Llenar' },
                    { id: 'blur', label: 'Fondo Blur' },
                    { id: 'fit', label: 'Cine' },
                  ] as Array<{ id: FitMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onUpdateSetting('fitMode', mode.id)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      settings.fitMode === mode.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Zoom</span>
                  <span className="font-mono-tabular text-blue-400">{settings.zoom}%</span>
                </div>
                <input
                  type="range"
                  min={100}
                  max={300}
                  value={settings.zoom}
                  onChange={(e) => onUpdateSetting('zoom', Number(e.target.value))}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Posición X</span>
                  <span className="font-mono-tabular text-blue-400">{settings.panX}%</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={settings.panX}
                  onChange={(e) => onUpdateSetting('panX', Number(e.target.value))}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Posición Y</span>
                  <span className="font-mono-tabular text-blue-400">{settings.panY}%</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={settings.panY}
                  onChange={(e) => onUpdateSetting('panY', Number(e.target.value))}
                />
              </div>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer pt-1">
                <span>Esquinas redondeadas (Blur)</span>
                <input
                  type="checkbox"
                  checked={settings.rounded}
                  onChange={(e) => onUpdateSetting('rounded', e.target.checked)}
                  className="w-4 h-4 accent-blue-500 cursor-pointer"
                />
              </label>
            </section>

            <section className="p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200">Seguimiento de Rostro (IA)</h2>
                {settings.faceKeyframes.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearFaceTracking}
                    className="text-[11px] text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    Limpiar
                  </button>
                )}
              </div>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Centrar rostro automáticamente</span>
                <input
                  type="checkbox"
                  checked={settings.faceTracking}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    onUpdateSetting('faceTracking', checked);
                    if (checked && settings.faceKeyframes.length === 0 && hasMediaOrDemo && !trackingFaces) {
                      onRunFaceTracking();
                    }
                  }}
                  className="w-4 h-4 accent-blue-500 cursor-pointer"
                />
              </label>

              <button
                type="button"
                disabled={!hasMediaOrDemo || trackingFaces}
                onClick={onRunFaceTracking}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {trackingFaces ? (
                  <LoaderCircle className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ScanFace className="w-3.5 h-3.5" />
                )}
                <span>
                  {trackingFaces
                    ? `Rastreando ${faceTrackProgress}%`
                    : settings.faceKeyframes.length > 0
                    ? 'Re-analizar Rostro en Clip'
                    : 'Detectar y Seguir Rostro'}
                </span>
              </button>

              {trackingFaces && (
                <div className="space-y-1.5">
                  <div className="h-1.5 bg-[#0b0d12] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-500 transition-[width] duration-150"
                      style={{ width: `${faceTrackProgress}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 truncate">{faceTrackStatus}</p>
                </div>
              )}

              {settings.faceKeyframes.length > 0 && !trackingFaces && (
                <p className="text-[11px] font-mono-tabular text-slate-400">
                  {settings.faceKeyframes.length} puntos clave ·{' '}
                  {settings.faceEngineUsed || 'Detector local'}
                </p>
              )}

              <div className="flex flex-col gap-1.5 pt-0.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Suavizado de cámara</span>
                  <span className="font-mono-tabular text-blue-400">
                    {settings.faceSmoothing}%
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={95}
                  value={settings.faceSmoothing}
                  onChange={(e) => onUpdateSetting('faceSmoothing', Number(e.target.value))}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Altura del rostro</span>
                  <span className="font-mono-tabular text-blue-400">
                    {settings.faceHeadroom}%
                  </span>
                </div>
                <input
                  type="range"
                  min={22}
                  max={56}
                  value={settings.faceHeadroom}
                  onChange={(e) => onUpdateSetting('faceHeadroom', Number(e.target.value))}
                />
              </div>
            </section>

            <section className="p-4 flex flex-col gap-3.5">
              <h2 className="text-xs font-semibold text-slate-200">Recorte y Velocidad</h2>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-400">Inicio (seg)</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, settings.trimEnd - 0.3)}
                    step={0.1}
                    value={Number(settings.trimStart.toFixed(1))}
                    onChange={(e) => onTrimStartChange(parseFloat(e.target.value) || 0)}
                    className="w-full bg-[#0b0d12] border border-white/[0.06] rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-blue-500/70"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-400">Fin (seg)</span>
                  <input
                    type="number"
                    min={settings.trimStart + 0.3}
                    max={duration}
                    step={0.1}
                    value={Number(settings.trimEnd.toFixed(1))}
                    onChange={(e) => onTrimEndChange(parseFloat(e.target.value) || duration)}
                    className="w-full bg-[#0b0d12] border border-white/[0.06] rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-blue-500/70"
                  />
                </label>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Velocidad</span>
                  <span className="font-mono-tabular text-blue-400">
                    {settings.speed.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={settings.speed}
                  onChange={(e) => onUpdateSetting('speed', parseFloat(e.target.value))}
                />
              </div>
            </section>

    </>
  );
}
