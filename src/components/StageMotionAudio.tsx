import {
  ArrowRight,
  Check,
  Film,
  Loader2,
  Mic,
  Music,
  RefreshCw,
  Square,
  Volume2,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { MotionMode, StoryProject, StoryScene, VoiceName } from '../types/studio';
import {
  measureAudioDuration,
  requestAcousticMusic,
  requestSceneNarration,
  requestSceneVideo,
} from '../utils/apiClient';

interface StageMotionAudioProps {
  project: StoryProject;
  onUpdateProject: (updater: (prev: StoryProject) => StoryProject) => void;
  onNextStage: () => void;
}

const VOICE_OPTIONS: Array<{ id: VoiceName; label: string }> = [
  { id: 'Kore', label: 'Kore — Warm Storyteller' },
  { id: 'Zephyr', label: 'Zephyr — Bright & Gentle' },
  { id: 'Puck', label: 'Puck — Playful Fable' },
  { id: 'Charon', label: 'Charon — Deep Folkloric' },
  { id: 'Fenrir', label: 'Fenrir — Rich Narrator' },
];

export function StageMotionAudio({
  project,
  onUpdateProject,
  onNextStage,
}: StageMotionAudioProps) {
  const [isBatchVoices, setIsBatchVoices] = useState(false);
  const [isBatchVideos, setIsBatchVideos] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const voicesReady = project.scenes.filter((s) => Boolean(s.narrationAudio)).length;
  const videosReady = project.scenes.filter((s) => Boolean(s.videoClipUrl)).length;
  const keyframesReady = project.scenes.filter((s) => Boolean(s.keyframeImage)).length;

  const updateScene = (sceneId: string, patch: Partial<StoryScene>) => {
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)),
      updatedAt: Date.now(),
    }));
  };

  const generateVoiceForScene = async (scene: StoryScene, signal?: AbortSignal) => {
    updateScene(scene.id, { narrationStatus: 'generating', narrationError: undefined });
    try {
      const result = await requestSceneNarration(
        {
          text: scene.narrationText,
          language: project.language,
          voiceName: project.voiceName,
        },
        signal
      );
      const duration = await measureAudioDuration(result.audioDataUrl);
      updateScene(scene.id, {
        narrationAudio: result.audioDataUrl,
        narrationDurationSec: duration,
        recordedNarrationText: scene.narrationText,
        narrationStatus: 'ready',
        narrationError: undefined,
      });
    } catch (err) {
      if (signal?.aborted) {
        updateScene(scene.id, { narrationStatus: scene.narrationAudio ? 'ready' : 'idle' });
        return;
      }
      updateScene(scene.id, {
        narrationStatus: 'error',
        narrationError: err instanceof Error ? err.message : 'Failed to generate narration.',
      });
    }
  };

  const renderVideoForScene = async (scene: StoryScene, signal?: AbortSignal) => {
    if (!scene.keyframeImage) {
      updateScene(scene.id, {
        videoStatus: 'error',
        videoError: 'Generate the scene keyframe in Stage 3 first.',
      });
      return;
    }

    updateScene(scene.id, { videoStatus: 'generating', videoError: undefined });
    try {
      const result = await requestSceneVideo(
        {
          keyframeImage: scene.keyframeImage,
          motionPrompt: scene.motionPrompt,
          styleProfile: project.styleProfile,
          duration: project.videoClipDuration,
        },
        signal
      );
      updateScene(scene.id, {
        videoClipUrl: result.videoDataUrl,
        videoInteractionId: result.interactionId,
        motionMode: 'ai-video',
        videoStatus: 'ready',
        videoError: undefined,
      });
    } catch (err) {
      if (signal?.aborted) {
        updateScene(scene.id, { videoStatus: scene.videoClipUrl ? 'ready' : 'idle' });
        return;
      }
      updateScene(scene.id, {
        videoStatus: 'error',
        videoError: err instanceof Error ? err.message : 'Failed to render AI video clip.',
      });
    }
  };

  const handleBatchVoices = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setIsBatchVoices(true);
    try {
      for (const scene of project.scenes) {
        if (controller.signal.aborted) break;
        if (!scene.narrationText.trim()) continue;
        await generateVoiceForScene(scene, controller.signal);
      }
    } finally {
      setIsBatchVoices(false);
      abortRef.current = null;
    }
  };

  const handleBatchVideos = async () => {
    const targets = project.scenes.filter((s) => Boolean(s.keyframeImage) && !s.videoClipUrl);
    if (targets.length === 0) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setIsBatchVideos(true);
    try {
      for (const scene of targets) {
        if (controller.signal.aborted) break;
        await renderVideoForScene(scene, controller.signal);
      }
    } finally {
      setIsBatchVideos(false);
      abortRef.current = null;
    }
  };

  const handleGenerateMusic = async () => {
    onUpdateProject((prev) => ({
      ...prev,
      musicStatus: 'generating',
      musicError: undefined,
    }));
    try {
      const result = await requestAcousticMusic({ musicPrompt: project.musicPrompt });
      onUpdateProject((prev) => ({
        ...prev,
        musicAudio: result.audioDataUrl,
        musicStatus: 'ready',
        musicError: undefined,
        updatedAt: Date.now(),
      }));
    } catch (err) {
      onUpdateProject((prev) => ({
        ...prev,
        musicStatus: 'error',
        musicError: err instanceof Error ? err.message : 'Failed to compose acoustic score.',
      }));
    }
  };

  const anyBatchRunning = isBatchVoices || isBatchVideos;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-[#E4E1DA] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-xs text-[#57534E] tabular-nums">
            Stage 04 · {videosReady}/{project.scenes.length} AI clips · {voicesReady}/
            {project.scenes.length} voiceovers
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#18181B]">
            Video Animation & Audio Production
          </h1>
          <p className="text-sm text-[#57534E]">
            Keep instant 2D cutout motion or upgrade any scene to AI stop-motion video, record native-language narration, and compose a gentle acoustic soundtrack.
          </p>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="inline-flex items-center gap-2 rounded-lg bg-[#D63A2A] px-4 py-2 text-sm font-medium text-white hover:bg-[#B92E20] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Open Screening Room
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Studio Batch Controls */}
      <section className="rounded-2xl border border-[#E4E1DA] bg-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="voice-persona" className="text-xs font-medium text-[#57534E]">
              Narrator Voice
            </label>
            <select
              id="voice-persona"
              value={project.voiceName}
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  voiceName: e.target.value as VoiceName,
                  updatedAt: Date.now(),
                }))
              }
              className="rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-1.5 text-xs font-medium text-[#18181B]"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-[#57534E]">AI Clip Length</span>
            <div className="inline-flex rounded-lg bg-[#F2F0EB] p-0.5">
              {(['5s', '8s'] as const).map((dur) => (
                <button
                  key={dur}
                  type="button"
                  onClick={() =>
                    onUpdateProject((prev) => ({
                      ...prev,
                      videoClipDuration: dur,
                      updatedAt: Date.now(),
                    }))
                  }
                  className={`rounded-md px-2.5 py-1 font-mono text-xs tabular-nums cursor-pointer ${
                    project.videoClipDuration === dur
                      ? 'bg-white text-[#18181B] shadow-xs'
                      : 'text-[#57534E]'
                  }`}
                >
                  {dur}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {anyBatchRunning ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D63A2A] bg-white px-4 py-2 text-xs font-medium text-[#D63A2A] cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Queue
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleBatchVoices}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E1DA] bg-white px-3.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F2F0EB] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Mic className="h-3.5 w-3.5" />
                Generate All Voiceovers
              </button>
              <button
                type="button"
                disabled={keyframesReady === 0}
                onClick={handleBatchVideos}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#18181B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#D63A2A] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Film className="h-3.5 w-3.5" />
                Render Missing AI Videos
              </button>
            </>
          )}
        </div>
      </section>

      {/* Per-Scene Motion & Narration Rows */}
      <section className="space-y-4">
        {project.scenes.map((scene) => {
          const isRenderingVideo = scene.videoStatus === 'generating';
          const isRenderingVoice = scene.narrationStatus === 'generating';

          return (
            <article
              key={scene.id}
              className="grid grid-cols-1 gap-6 rounded-2xl border border-[#E4E1DA] bg-white p-5 lg:grid-cols-12"
            >
              {/* Left 5 cols: Preview (AI video or keyframe) */}
              <div className="lg:col-span-5 space-y-3">
                <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[#E4E1DA] paper-matte flex items-center justify-center">
                  {scene.motionMode === 'ai-video' && scene.videoClipUrl ? (
                    <video
                      src={scene.videoClipUrl}
                      controls
                      loop
                      playsInline
                      className="h-full w-full object-cover"
                    />
                  ) : scene.keyframeImage ? (
                    <img
                      src={scene.keyframeImage}
                      alt={scene.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <p className="px-6 text-center text-xs text-[#57534E]">
                      Generate keyframe in Stage 3 to enable AI video animation.
                    </p>
                  )}

                  {isRenderingVideo && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/85 backdrop-blur-xs px-4 text-center">
                      <Loader2 className="h-6 w-6 animate-spin text-[#D63A2A]" />
                      <p className="text-xs font-medium text-[#18181B]">
                        Rendering AI cutout animation ({project.videoClipDuration})...
                      </p>
                      <p className="text-[11px] text-[#57534E]">
                        Video generation typically takes 40–90 seconds per scene.
                      </p>
                    </div>
                  )}
                </div>

                {/* Hybrid Motion Switch */}
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg bg-[#F2F0EB] p-0.5">
                    {([
                      { id: 'cutout-2d', label: '2D Cutout Motion' },
                      { id: 'ai-video', label: 'AI Video Clip' },
                    ] as Array<{ id: MotionMode; label: string }>).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        disabled={mode.id === 'ai-video' && !scene.videoClipUrl}
                        onClick={() => updateScene(scene.id, { motionMode: mode.id })}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer ${
                          scene.motionMode === mode.id
                            ? 'bg-white text-[#18181B] shadow-xs'
                            : 'text-[#57534E]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={isRenderingVideo || !scene.keyframeImage || anyBatchRunning}
                    onClick={() => renderVideoForScene(scene)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#18181B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#D63A2A] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Film className="h-3.5 w-3.5" />
                    {scene.videoClipUrl ? 'Re-render AI Clip' : 'Render AI Video'}
                  </button>
                </div>

                {scene.videoError && <p className="text-xs text-[#D63A2A]">{scene.videoError}</p>}
              </div>

              {/* Right 7 cols: Motion Prompt + Narration TTS */}
              <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-xs text-[#D63A2A] tabular-nums">
                        0{scene.index}
                      </span>
                      <h3 className="font-display text-lg font-semibold text-[#18181B] truncate">
                        {scene.title}
                      </h3>
                    </div>
                    <span className="font-mono text-xs text-[#57534E] tabular-nums shrink-0">
                      {scene.narrationDurationSec
                        ? `${scene.narrationDurationSec.toFixed(1)}s audio`
                        : `${scene.durationSec}s target`}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[#57534E]">
                      Cutout Motion Prompt (for Omni Flash AI Video)
                    </label>
                    <input
                      type="text"
                      value={scene.motionPrompt}
                      onChange={(e) => updateScene(scene.id, { motionPrompt: e.target.value })}
                      className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-xs text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[11px] font-medium text-[#57534E]">
                        Voiceover & Caption Script ({project.language === 'zh' ? 'Mandarin Chinese' : 'English'})
                      </label>
                      {scene.narrationAudio &&
                        scene.recordedNarrationText !== undefined &&
                        scene.recordedNarrationText !== scene.narrationText && (
                          <span className="text-[11px] font-medium text-[#D63A2A]">
                            Script edited — re-record voice to match
                          </span>
                        )}
                    </div>
                    <textarea
                      rows={2}
                      value={scene.narrationText}
                      onChange={(e) => updateScene(scene.id, { narrationText: e.target.value })}
                      className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-sm text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Audio track controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E4E1DA]">
                  <div className="flex-1 min-w-[200px]">
                    {scene.narrationAudio ? (
                      <audio controls src={scene.narrationAudio} className="h-9 w-full" />
                    ) : (
                      <span className="text-xs text-[#57534E]">
                        No voiceover recorded yet for this beat.
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isRenderingVoice || !scene.narrationText.trim() || anyBatchRunning}
                    onClick={() => generateVoiceForScene(scene)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E1DA] bg-white px-3.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F2F0EB] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isRenderingVoice ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D63A2A]" />
                    ) : (
                      <Mic className="h-3.5 w-3.5" />
                    )}
                    {scene.narrationAudio ? 'Re-record Voice' : 'Generate Voiceover'}
                  </button>
                </div>

                {scene.narrationError && (
                  <p className="text-xs text-[#D63A2A]">{scene.narrationError}</p>
                )}
              </div>
            </article>
          );
        })}
      </section>

      {/* Acoustic Storybook Soundtrack (Lyria) */}
      <section className="rounded-2xl border border-[#E4E1DA] bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-semibold text-[#18181B]">
              Acoustic Storybook Soundtrack
            </h2>
            <p className="text-xs text-[#57534E]">
              Compose a gentle 30-second loopable acoustic chamber track via Lyria. Automatically ducks beneath narration during Screening and Export.
            </p>
          </div>
          {project.musicAudio && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#2B7A4B]">
              <Check className="h-3.5 w-3.5" />
              Score ready
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="music-prompt" className="block text-xs font-medium text-[#57534E]">
            Instrumentation & Mood Prompt
          </label>
          <textarea
            id="music-prompt"
            rows={2}
            value={project.musicPrompt}
            onChange={(e) =>
              onUpdateProject((prev) => ({
                ...prev,
                musicPrompt: e.target.value,
                updatedAt: Date.now(),
              }))
            }
            className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-sm text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#E4E1DA]">
          <div className="flex flex-wrap items-center gap-5 flex-1">
            {project.musicAudio ? (
              <audio controls loop src={project.musicAudio} className="h-9 w-full max-w-sm" />
            ) : (
              <span className="inline-flex items-center gap-2 text-xs text-[#57534E]">
                <Music className="h-4 w-4" />
                No soundtrack composed yet
              </span>
            )}

            <label className="flex items-center gap-2.5 text-xs text-[#57534E]">
              <Volume2 className="h-4 w-4" />
              <span>Music level</span>
              <input
                type="range"
                min={0.05}
                max={0.65}
                step={0.05}
                value={project.musicVolume}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    musicVolume: Number(e.target.value),
                    updatedAt: Date.now(),
                  }))
                }
                className="w-24 accent-[#D63A2A] cursor-pointer"
              />
              <span className="font-mono tabular-nums w-8">
                {Math.round(project.musicVolume * 100)}%
              </span>
            </label>
          </div>

          <button
            type="button"
            disabled={project.musicStatus === 'generating' || !project.musicPrompt.trim()}
            onClick={handleGenerateMusic}
            className="inline-flex items-center gap-2 rounded-lg bg-[#D63A2A] px-4 py-2 text-xs font-medium text-white hover:bg-[#B92E20] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {project.musicStatus === 'generating' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {project.musicStatus === 'generating'
              ? 'Composing Score...'
              : project.musicAudio
                ? 'Re-compose Soundtrack'
                : 'Compose Acoustic Soundtrack'}
          </button>
        </div>

        {project.musicError && (
          <div className="rounded-lg border border-[#D63A2A]/30 bg-[#D63A2A]/5 px-4 py-3 text-xs text-[#D63A2A]">
            {project.musicError}
          </div>
        )}
      </section>
    </div>
  );
}
