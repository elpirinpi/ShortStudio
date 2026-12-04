import { EditorSettings, LeftTab } from '../types/editor';
import { FormatSections } from './sidebar/FormatSections';
import { AudioSections } from './sidebar/AudioSections';
import { FinishSections } from './sidebar/FinishSections';
import { SubsSections } from './sidebar/SubsSections';
import { ColorSections } from './sidebar/ColorSections';

export type SubtitlePresetName = 'hormozi' | 'mrbeast' | 'capcut' | 'tiktok' | 'glass' | 'minimal';
export type ColorPresetName = 'original' | 'cine' | 'vibrant' | 'bw';

export interface LeftSidebarProps {
  activeTab: LeftTab;
  onTabChange: (tab: LeftTab) => void;
  settings: EditorSettings;
  duration: number;
  hasMediaOrDemo: boolean;
  hasBgm: boolean;
  bgmName: string;
  trackingFaces: boolean;
  faceTrackProgress: number;
  faceTrackStatus: string;
  analyzingAudio?: boolean;
  onUpdateSetting: <K extends keyof EditorSettings>(key: K, value: EditorSettings[K]) => void;
  onApplySubtitlePreset: (patch: Partial<EditorSettings>) => void;
  onTrimStartChange: (val: number) => void;
  onTrimEndChange: (val: number) => void;
  onDetectSilences?: () => void;
  onRunAudioCleanup?: () => void;
  cleanupAnalyzing?: boolean;
  onDetectFillers?: () => void;
  onToggleFillerMark?: (index: number, enabled: boolean) => void;
  onResetFraming: () => void;
  onResetColor: () => void;
  onRemoveBgm: () => void;
  onRunFaceTracking: () => void;
  onClearFaceTracking: () => void;
}

export function LeftSidebar(props: LeftSidebarProps) {
  const { activeTab, onTabChange, onApplySubtitlePreset, onUpdateSetting, onResetColor } = props;
  const applySubPreset = (preset: SubtitlePresetName) => {
    if (preset === 'hormozi') {
      onApplySubtitlePreset({
        subMode: 'karaoke',
        subBgMode: 'none',
        subPop: true,
        subUpper: true,
        subFont: "'Montserrat', Impact, sans-serif",
        subSize: 68,
        subStroke: 13,
        subShadow: 18,
        subMaxWidth: 860,
        subColor: '#ffffff',
        subHighlight: '#facc15',
        subStrokeColor: '#000000',
      });
    } else if (preset === 'mrbeast') {
      onApplySubtitlePreset({
        subMode: 'bounce',
        subBgMode: 'none',
        subPop: true,
        subUpper: true,
        subFont: "'Anton', Impact, sans-serif",
        subSize: 78,
        subStroke: 16,
        subShadow: 22,
        subMaxWidth: 840,
        subColor: '#ffffff',
        subHighlight: '#22d3ee',
        subStrokeColor: '#000000',
      });
    } else if (preset === 'capcut') {
      onApplySubtitlePreset({
        subMode: 'reveal',
        subBgMode: 'word-pill',
        subPop: true,
        subUpper: true,
        subFont: "'Montserrat', Impact, sans-serif",
        subSize: 64,
        subStroke: 10,
        subShadow: 14,
        subMaxWidth: 840,
        subColor: '#ffffff',
        subHighlight: '#f43f5e',
        subStrokeColor: '#000000',
      });
    } else if (preset === 'tiktok') {
      onApplySubtitlePreset({
        subMode: 'classic',
        subBgMode: 'line-box',
        subPop: false,
        subUpper: false,
        subFont: "'Poppins', sans-serif",
        subSize: 50,
        subStroke: 0,
        subShadow: 0,
        subMaxWidth: 820,
        subColor: '#0f172a',
        subHighlight: '#e11d48',
        subBgColor: '#ffffff',
      });
    } else if (preset === 'glass') {
      onApplySubtitlePreset({
        subMode: 'karaoke',
        subBgMode: 'glass-card',
        subPop: true,
        subUpper: false,
        subFont: "'Plus Jakarta Sans', sans-serif",
        subSize: 52,
        subStroke: 0,
        subShadow: 6,
        subMaxWidth: 860,
        subColor: '#f8fafc',
        subHighlight: '#38bdf8',
        subBgColor: '#0f172a',
      });
    } else {
      onApplySubtitlePreset({
        subMode: 'classic',
        subBgMode: 'none',
        subPop: false,
        subUpper: false,
        subFont: "'Poppins', sans-serif",
        subSize: 48,
        subStroke: 6,
        subShadow: 12,
        subMaxWidth: 880,
        subColor: '#f8fafc',
        subHighlight: '#facc15',
        subStrokeColor: '#0f172a',
      });
    }
  };

  const applyColorPreset = (preset: ColorPresetName) => {
    if (preset === 'original') {
      onResetColor();
    } else if (preset === 'cine') {
      onUpdateSetting('bright', 96);
      onUpdateSetting('contrast', 118);
      onUpdateSetting('sat', 90);
    } else if (preset === 'vibrant') {
      onUpdateSetting('bright', 105);
      onUpdateSetting('contrast', 112);
      onUpdateSetting('sat', 135);
    } else {
      onUpdateSetting('bright', 102);
      onUpdateSetting('contrast', 128);
      onUpdateSetting('sat', 0);
    }
  };

  return (
    <aside className="w-[316px] shrink-0 bg-[#12151c] border-r border-white/[0.06] flex flex-col min-h-0">
      <div className="p-2 border-b border-white/[0.06] bg-[#0e1118]">
        <div className="flex gap-1 bg-[#0b0d12] p-1 rounded-xl">
          {(
            [
              { id: 'format', label: 'Encuadre' },
              { id: 'subs', label: 'Subtítulos' },
              { id: 'color', label: 'Color & Audio' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`flex-1 py-2 px-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
        {activeTab === 'format' && (
          <>
            <FormatSections {...props} />
            <AudioSections {...props} />
            <FinishSections {...props} />
          </>
        )}

        {activeTab === 'subs' && <SubsSections {...props} applySubPreset={applySubPreset} />}

        {activeTab === 'color' && <ColorSections {...props} applyColorPreset={applyColorPreset} />}
      </div>
    </aside>
  );
}
