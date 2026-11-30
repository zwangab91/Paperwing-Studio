import { Check, ChevronDown, Loader2, RotateCcw, Zap } from 'lucide-react';
import type { StageId, StoryProject } from '../types/studio';

interface PipelineRailProps {
  projects: StoryProject[];
  activeProject: StoryProject;
  activeStage: StageId;
  isAutoRunning?: boolean;
  onSelectProject: (projectId: string) => void;
  onSelectStage: (stage: StageId) => void;
  onResetPilot: (projectId: string) => void;
}

export function PipelineRail({
  projects,
  activeProject,
  activeStage,
  isAutoRunning = false,
  onSelectProject,
  onSelectStage,
  onResetPilot,
}: PipelineRailProps) {
  const totalScenes = activeProject.scenes.length;
  const keyframesReady = activeProject.scenes.filter((s) => Boolean(s.keyframeImage)).length;
  const videosReady = activeProject.scenes.filter((s) => Boolean(s.videoClipUrl)).length;
  const voicesReady = activeProject.scenes.filter((s) => Boolean(s.narrationAudio)).length;
  const castChars = activeProject.characters ?? [];
  const readyCastSheets = castChars.filter((c) => Boolean(c.referenceSheetImage)).length;
  const hasRefSheet =
    castChars.length > 0
      ? readyCastSheets === castChars.length
      : Boolean(activeProject.referenceSheetImage);

  const stages: Array<{
    id: StageId;
    num: string;
    label: string;
    metric: string;
    complete: boolean;
  }> = [
    {
      id: 'story',
      num: '01',
      label: 'Story & Voice',
      metric: voicesReady > 0 ? `${voicesReady}/${totalScenes}v` : `${totalScenes} beats`,
      complete: totalScenes > 0 && voicesReady === totalScenes,
    },
    {
      id: 'style',
      num: '02',
      label: 'Collage Style',
      metric:
        castChars.length > 0
          ? `${readyCastSheets}/${castChars.length} cast`
          : hasRefSheet
            ? 'Sheet ready'
            : 'Editable',
      complete: hasRefSheet,
    },
    {
      id: 'keyframes',
      num: '03',
      label: 'Scene Keyframes',
      metric: `${keyframesReady}/${totalScenes}`,
      complete: totalScenes > 0 && keyframesReady === totalScenes,
    },
    {
      id: 'motion',
      num: '04',
      label: 'AI Animation',
      metric: `${videosReady}/${totalScenes} clips`,
      complete: totalScenes > 0 && videosReady === totalScenes,
    },
    {
      id: 'screening',
      num: '05',
      label: 'Screening & Mix',
      metric: keyframesReady > 0 ? 'Playable' : 'Draft',
      complete: keyframesReady === totalScenes && voicesReady === totalScenes,
    },
  ];

  const allManualComplete = stages.every((s) => s.complete);

  return (
    <aside className="w-full lg:w-[260px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#E4E1DA] bg-[#F2F0EB]/60 p-5 space-y-6">
      {/* Story selector */}
      <div className="space-y-2">
        <label
          htmlFor="active-story-select"
          className="block text-xs font-medium text-[#57534E]"
        >
          Active Story
        </label>
        <div className="relative">
          <select
            id="active-story-select"
            value={activeProject.id}
            onChange={(e) => onSelectProject(e.target.value)}
            className="w-full appearance-none rounded-lg border border-[#E4E1DA] bg-white py-2.5 pl-3 pr-9 text-sm font-medium text-[#18181B] focus:border-[#18181B] focus:outline-none cursor-pointer"
          >
            <optgroup label="Pilot Benchmark Stories">
              {projects
                .filter((p) => p.isPilot)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nativeTitle === p.title ? p.title : `${p.nativeTitle} (${p.title})`}
                  </option>
                ))}
            </optgroup>
            {projects.some((p) => !p.isPilot) && (
              <optgroup label="Custom Stories">
                {projects
                  .filter((p) => !p.isPilot)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nativeTitle}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]" />
        </div>
        <p className="text-xs text-[#57534E] tabular-nums">
          {activeProject.language === 'zh' ? 'Mandarin Chinese' : 'English'} · 16:9 Collage
        </p>
      </div>

      {/* Pipeline navigation */}
      <nav className="space-y-1" aria-label="Pipeline stages">
        {/* 1-Click Auto Produce tab */}
        <div className="pb-2 mb-2 border-b border-[#E4E1DA]">
          <button
            type="button"
            onClick={() => onSelectStage('auto')}
            className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#D63A2A] ${
              activeStage === 'auto'
                ? 'bg-white text-[#18181B] border border-[#E4E1DA]'
                : 'text-[#57534E] hover:bg-white/60 hover:text-[#18181B] border border-transparent'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {isAutoRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D63A2A] shrink-0" />
              ) : (
                <Zap
                  className={`h-3.5 w-3.5 shrink-0 ${
                    activeStage === 'auto' ? 'text-[#D63A2A]' : 'text-[#57534E]'
                  }`}
                />
              )}
              <span className="text-sm font-medium truncate">Auto Produce</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  isAutoRunning ? 'text-[#D63A2A] font-medium' : 'text-[#57534E]'
                }`}
              >
                {isAutoRunning ? 'Running' : '1-Click'}
              </span>
              {!isAutoRunning && allManualComplete && (
                <Check className="h-3.5 w-3.5 text-[#2B7A4B]" aria-label="Completed" />
              )}
            </div>
          </button>
        </div>

        {stages.map((stage) => {
          const isActive = activeStage === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => onSelectStage(stage.id)}
              className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#D63A2A] ${
                isActive
                  ? 'bg-white text-[#18181B] border border-[#E4E1DA]'
                  : 'text-[#57534E] hover:bg-white/60 hover:text-[#18181B] border border-transparent'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`font-mono text-xs tabular-nums ${
                    isActive ? 'text-[#D63A2A] font-medium' : 'text-[#57534E]'
                  }`}
                >
                  {stage.num}
                </span>
                <span className="text-sm font-medium truncate">{stage.label}</span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono text-[11px] text-[#57534E] tabular-nums">
                  {stage.metric}
                </span>
                {stage.complete && (
                  <Check className="h-3.5 w-3.5 text-[#2B7A4B]" aria-label="Completed" />
                )}
              </div>
            </button>
          );
        })}
      </nav>

      {/* Painted tissue palette summary */}
      <div className="space-y-2.5 pt-4 border-t border-[#E4E1DA]">
        <div className="text-xs font-medium text-[#57534E]">Paper Swatch Palette</div>
        <div className="grid grid-cols-5 gap-1.5">
          {activeProject.styleProfile.palette.slice(0, 5).map((swatch) => (
            <div
              key={swatch.name}
              title={`${swatch.name} (${swatch.hex}) — ${swatch.usage}`}
              className="h-6 rounded border border-black/10"
              style={{ backgroundColor: swatch.hex }}
            />
          ))}
        </div>
        {activeProject.isPilot && (
          <button
            type="button"
            onClick={() => onResetPilot(activeProject.id)}
            className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#57534E] hover:text-[#18181B] transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset pilot template
          </button>
        )}
      </div>
    </aside>
  );
}
