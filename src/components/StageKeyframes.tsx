import { ArrowRight, Check, Expand, Image as ImageIcon, Loader2, RefreshCw, Square, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ImageQualityTier, ReferenceMode, StoryProject, StoryScene } from '../types/studio';
import { requestSceneKeyframe, requestStyleSheet } from '../utils/apiClient';

interface StageKeyframesProps {
  project: StoryProject;
  onUpdateProject: (updater: (prev: StoryProject) => StoryProject) => void;
  onGoToStory: () => void;
  onGoToStyle: () => void;
  onNextStage: () => void;
}

export function StageKeyframes({
  project,
  onUpdateProject,
  onGoToStory,
  onGoToStyle,
  onNextStage,
}: StageKeyframesProps) {
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchNote, setBatchNote] = useState<string | null>(null);
  const [lightboxScene, setLightboxScene] = useState<StoryScene | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const readyCount = project.scenes.filter((s) => Boolean(s.keyframeImage)).length;
  const voicesReady = project.scenes.filter((s) => Boolean(s.narrationAudio)).length;
  // Never fall back to a pre-grounded pilot cover image once Search Grounding has rewritten the Character Bible
  const canUsePilotCoverFallback = Boolean(
    project.isPilot && !project.groundingTrace && project.coverImage
  );
  const effectiveReference =
    project.referenceSheetImage || (canUsePilotCoverFallback ? project.coverImage : undefined);

  const updateScene = (sceneId: string, patch: Partial<StoryScene>) => {
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)),
      updatedAt: Date.now(),
    }));
  };

  const findPreviousFullKeyframe = (sceneId: string): string | undefined => {
    const idx = project.scenes.findIndex((s) => s.id === sceneId);
    if (idx <= 0) return undefined;
    for (let i = idx - 1; i >= 0; i--) {
      const prevScene = project.scenes[i];
      if (
        prevScene.keyframeImage &&
        prevScene.referenceMode !== 'style-only' &&
        prevScene.lastResolvedReferenceMode !== 'style-only'
      ) {
        return prevScene.keyframeImage;
      }
    }
    return undefined;
  };

  const generateSingleKeyframe = async (
    scene: StoryScene,
    signal?: AbortSignal,
    overrides?: {
      referenceSheetImage?: string;
      previousKeyframeImage?: string;
    }
  ): Promise<{ imageDataUrl: string; resolvedReferenceMode: 'full' | 'style-only' } | null> => {
    const activeReferenceMode: ReferenceMode =
      scene.referenceMode === 'style-only' || scene.referenceMode === 'full'
        ? scene.referenceMode
        : 'auto';
    const refImage = overrides?.referenceSheetImage ?? effectiveReference;
    const prevKf =
      activeReferenceMode === 'style-only'
        ? undefined
        : overrides?.previousKeyframeImage ?? findPreviousFullKeyframe(scene.id);

    updateScene(scene.id, { keyframeStatus: 'generating', keyframeError: undefined });
    try {
      const result = await requestSceneKeyframe(
        {
          storyTitle: project.title,
          sceneTitle: scene.title,
          visualPrompt: scene.visualPrompt,
          backgroundTone: scene.backgroundTone,
          styleProfile: project.styleProfile,
          imageQuality: project.imageQuality,
          referenceSheetImage: activeReferenceMode === 'style-only' ? undefined : refImage,
          previousKeyframeImage: prevKf,
          referenceMode: activeReferenceMode,
        },
        signal
      );

      updateScene(scene.id, {
        keyframeImage: result.imageDataUrl,
        lastResolvedReferenceMode: result.resolvedReferenceMode,
        keyframeStatus: 'ready',
        keyframeError: undefined,
      });
      return {
        imageDataUrl: result.imageDataUrl,
        resolvedReferenceMode: result.resolvedReferenceMode,
      };
    } catch (err) {
      if (signal?.aborted) {
        updateScene(scene.id, { keyframeStatus: scene.keyframeImage ? 'ready' : 'idle' });
        return null;
      }
      const msg = err instanceof Error ? err.message : 'Failed to illustrate scene.';
      updateScene(scene.id, { keyframeStatus: 'error', keyframeError: msg });
      return null;
    }
  };

  const handleBatchGenerate = async (onlyMissing: boolean) => {
    const targets = onlyMissing
      ? project.scenes.filter((s) => !s.keyframeImage)
      : project.scenes;
    if (targets.length === 0) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setIsBatchRunning(true);

    try {
      // Auto-generate the Stage 2 Character Reference Sheet first if missing so all scenes share a locked visual identity
      let activeRefSheet = effectiveReference;
      if (!activeRefSheet) {
        setBatchNote('Locking Stage 2 Character Reference Sheet before drawing scenes...');
        onUpdateProject((prev) => ({
          ...prev,
          referenceSheetStatus: 'generating',
          referenceSheetError: undefined,
        }));
        try {
          const sheetResult = await requestStyleSheet(
            {
              title: project.title,
              styleProfile: project.styleProfile,
              imageQuality: project.imageQuality,
            },
            controller.signal
          );
          if (controller.signal.aborted) return;
          activeRefSheet = sheetResult.imageDataUrl;
          onUpdateProject((prev) => ({
            ...prev,
            referenceSheetImage: sheetResult.imageDataUrl,
            referenceSheetStatus: 'ready',
            referenceSheetError: undefined,
            updatedAt: Date.now(),
          }));
        } catch (err) {
          if (controller.signal.aborted) return;
          onUpdateProject((prev) => ({
            ...prev,
            referenceSheetStatus: 'error',
            referenceSheetError:
              err instanceof Error ? err.message : 'Failed to generate reference sheet.',
          }));
        } finally {
          setBatchNote(null);
        }
      }

      // Track the most recent 'full' scene keyframe sequentially across the batch for tight visual continuity
      let lastFullKeyframe: string | undefined;
      if (onlyMissing && targets.length > 0) {
        lastFullKeyframe = findPreviousFullKeyframe(targets[0].id);
      }

      for (const scene of project.scenes) {
        if (controller.signal.aborted) break;
        const shouldGenerate = !onlyMissing || !scene.keyframeImage;
        if (!shouldGenerate) {
          if (
            scene.keyframeImage &&
            scene.referenceMode !== 'style-only' &&
            scene.lastResolvedReferenceMode !== 'style-only'
          ) {
            lastFullKeyframe = scene.keyframeImage;
          }
          continue;
        }
        const res = await generateSingleKeyframe(scene, controller.signal, {
          referenceSheetImage: activeRefSheet,
          previousKeyframeImage: lastFullKeyframe,
        });
        if (res && res.resolvedReferenceMode === 'full') {
          lastFullKeyframe = res.imageDataUrl;
        }
      }
    } finally {
      setBatchNote(null);
      setIsBatchRunning(false);
      abortRef.current = null;
    }
  };

  const handleCancelBatch = () => {
    abortRef.current?.abort();
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-[#E4E1DA] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-xs text-[#57534E] tabular-nums">
            Stage 03 · {readyCount}/{project.scenes.length} plates illustrated · {voicesReady}/
            {project.scenes.length} voiceovers locked
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#18181B]">
            Scene Collage Keyframes
          </h1>
          <p className="text-sm text-[#57534E]">
            Generate consistent 16:9 Eric Carle tissue-paper illustrations for each locked &le;15s story beat.
            {voicesReady < project.scenes.length && (
              <>
                {' '}
                <button
                  type="button"
                  onClick={onGoToStory}
                  className="underline text-[#18181B] hover:text-[#D63A2A] cursor-pointer"
                >
                  Record remaining voiceovers in Stage 1 first
                </button>{' '}
                to lock beat lengths before illustrating.
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="inline-flex items-center gap-2 rounded-lg border border-[#E4E1DA] bg-white px-4 py-2 text-sm font-medium text-[#18181B] hover:bg-[#F2F0EB] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Next: AI Animation
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Continuity Bar & Batch Actions */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E4E1DA] bg-white px-5 py-4">
        <div className="flex items-center gap-4 min-w-0">
          {effectiveReference ? (
            <img
              src={effectiveReference}
              alt="Active collage style anchor"
              referrerPolicy="no-referrer"
              className="h-12 w-20 rounded-md border border-[#E4E1DA] object-cover shrink-0"
            />
          ) : (
            <div className="flex h-12 w-20 items-center justify-center rounded-md border border-dashed border-[#E4E1DA] bg-[#FAFAF8] text-[#57534E] shrink-0">
              <ImageIcon className="h-4 w-4" />
            </div>
          )}

          <div className="space-y-0.5 min-w-0">
            <p className="text-sm font-medium text-[#18181B]">
              {batchNote
                ? batchNote
                : project.referenceSheetImage
                  ? 'Anchored to Stage 2 Character Sheet + Previous Scene Continuity'
                  : canUsePilotCoverFallback
                    ? 'Anchored to Pilot Collage Reference Artwork'
                    : 'Character Sheet Will Auto-Generate Before Drawing'}
            </p>
            <p className="text-xs text-[#57534E]">
              {project.referenceSheetImage ? (
                'Each character scene locks onto the Stage 2 Character Sheet and the previous scene frame to preserve exact face, age, clothing, and companions.'
              ) : (
                <>
                  Batch generation automatically creates a Stage 2 character sheet first, or{' '}
                  <button
                    type="button"
                    onClick={onGoToStyle}
                    className="underline hover:text-[#18181B] cursor-pointer"
                  >
                    customize it in Stage 2
                  </button>{' '}
                  beforehand.
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-[#F2F0EB] p-1">
            {([
              { id: 'standard', label: 'Flash Lite' },
              { id: 'high', label: 'Nano Banana 2.1' },
            ] as Array<{ id: ImageQualityTier; label: string }>).map((tier) => (
              <button
                key={tier.id}
                type="button"
                onClick={() =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    imageQuality: tier.id,
                    updatedAt: Date.now(),
                  }))
                }
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  project.imageQuality === tier.id
                    ? 'bg-white text-[#18181B] shadow-xs'
                    : 'text-[#57534E]'
                }`}
              >
                {tier.label}
              </button>
            ))}
          </div>

          {isBatchRunning ? (
            <button
              type="button"
              onClick={handleCancelBatch}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D63A2A] bg-white px-4 py-2 text-xs font-medium text-[#D63A2A] hover:bg-[#D63A2A]/5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Batch
            </button>
          ) : (
            <>
              {readyCount < project.scenes.length && (
                <button
                  type="button"
                  onClick={() => handleBatchGenerate(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D63A2A] px-4 py-2 text-xs font-medium text-white hover:bg-[#B92E20] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Generate Missing ({project.scenes.length - readyCount})
                </button>
              )}
              <button
                type="button"
                onClick={() => handleBatchGenerate(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E1DA] bg-white px-3.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F2F0EB] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Regenerate All
              </button>
            </>
          )}
        </div>
      </section>

      {/* Scene Keyframe Cards */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {project.scenes.map((scene) => {
          const isWorking = scene.keyframeStatus === 'generating';
          return (
            <article
              key={scene.id}
              className="overflow-hidden rounded-2xl border border-[#E4E1DA] bg-white flex flex-col"
            >
              {/* 16:9 Artwork Frame */}
              <div className="relative aspect-video w-full border-b border-[#E4E1DA] paper-matte flex items-center justify-center overflow-hidden">
                {scene.keyframeImage ? (
                  <>
                    <img
                      src={scene.keyframeImage}
                      alt={`Scene ${scene.index}: ${scene.title}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setLightboxScene(scene)}
                      className="absolute right-3 top-3 rounded-lg bg-black/60 p-2 text-white transition-opacity hover:bg-black/80 cursor-pointer"
                      aria-label={`Inspect scene ${scene.index} fullscreen`}
                    >
                      <Expand className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  <div className="px-8 text-center space-y-1.5">
                    <p className="font-mono text-xs text-[#57534E] tabular-nums">
                      Plate 0{scene.index} · 16:9
                    </p>
                    <p className="font-display text-lg font-medium text-[#18181B]">
                      {scene.title}
                    </p>
                    <p className="text-xs text-[#57534E]">
                      Ready to paint tissue-paper collage illustration
                    </p>
                  </div>
                )}

                {isWorking && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-white/85 backdrop-blur-xs">
                    <Loader2 className="h-6 w-6 animate-spin text-[#D63A2A]" />
                    <p className="text-xs font-medium text-[#18181B]">
                      Cutting and layering painted tissue paper...
                    </p>
                  </div>
                )}
              </div>

              {/* Card Body */}
              <div className="flex flex-1 flex-col justify-between p-5 space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-xs text-[#D63A2A] tabular-nums">
                        0{scene.index}
                      </span>
                      <h3 className="font-display text-base font-semibold text-[#18181B] truncate">
                        {scene.title}
                      </h3>
                    </div>

                    {scene.keyframeImage && !isWorking && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#2B7A4B] shrink-0">
                        <Check className="h-3.5 w-3.5" />
                        Ready
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[#57534E] line-clamp-2">{scene.narrationText}</p>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[#57534E]">
                      Collage Visual Prompt
                    </label>
                    <textarea
                      rows={3}
                      value={scene.visualPrompt}
                      onChange={(e) => updateScene(scene.id, { visualPrompt: e.target.value })}
                      className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-xs leading-relaxed text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#57534E]">
                        Reference Mode
                      </span>
                      <div className="inline-flex rounded-lg bg-[#F2F0EB] p-0.5">
                        {(
                          [
                            { id: 'auto', label: 'Auto' },
                            { id: 'full', label: 'Style & Characters' },
                            { id: 'style-only', label: 'Paper Texture Only' },
                          ] as Array<{ id: ReferenceMode; label: string }>
                        ).map((opt) => {
                          const currentMode: ReferenceMode =
                            scene.referenceMode === 'style-only' || scene.referenceMode === 'full'
                              ? scene.referenceMode
                              : 'auto';
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={isWorking || isBatchRunning}
                              onClick={() => updateScene(scene.id, { referenceMode: opt.id })}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                                currentMode === opt.id
                                  ? 'bg-white text-[#18181B] shadow-xs'
                                  : 'text-[#57534E] hover:text-[#18181B]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <p className="text-[11px] text-[#57534E]">
                      {scene.referenceMode === 'style-only'
                        ? 'Omits the character reference sheet and bible—keeps painted tissue texture and hex palette only.'
                        : scene.referenceMode === 'full'
                          ? 'Forces the character reference sheet and bible as a visual design lookup for this scene.'
                          : scene.lastResolvedReferenceMode === 'style-only'
                            ? 'Auto used Paper Texture Only (reference-sheet character not in this scene).'
                            : scene.lastResolvedReferenceMode === 'full'
                              ? 'Auto used Style & Characters (matched reference-sheet character in prompt).'
                              : 'Automatically inspects this prompt against the reference sheet before drawing.'}
                    </p>
                  </div>

                  {scene.keyframeError && (
                    <p className="text-xs text-[#D63A2A]">{scene.keyframeError}</p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#E4E1DA]">
                  <span className="font-mono text-[11px] text-[#57534E] tabular-nums">
                    {scene.backgroundTone === 'moonlit-indigo'
                      ? 'Moonlit Indigo'
                      : scene.backgroundTone === 'warm-dusk'
                        ? 'Warm Dusk'
                        : 'Archival Cream'}
                    {scene.narrationDurationSec
                      ? ` · ${scene.narrationDurationSec.toFixed(1)}s voice`
                      : ` · ${scene.durationSec}s target`}
                  </span>

                  <button
                    type="button"
                    disabled={isWorking || isBatchRunning}
                    onClick={() => generateSingleKeyframe(scene)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#18181B] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#D63A2A] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isWorking ? 'animate-spin' : ''}`} />
                    {scene.keyframeImage ? 'Regenerate Plate' : 'Generate Plate'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* Fullscreen Lightbox */}
      {lightboxScene && lightboxScene.keyframeImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-xs"
          onClick={() => setLightboxScene(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="max-w-5xl w-full space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-white">
              <div>
                <p className="font-mono text-xs text-white/70 tabular-nums">
                  Scene 0{lightboxScene.index}
                </p>
                <h3 className="font-display text-xl font-semibold">{lightboxScene.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setLightboxScene(null)}
                className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="overflow-hidden rounded-xl border border-white/15 bg-white">
              <img
                src={lightboxScene.keyframeImage}
                alt={lightboxScene.title}
                referrerPolicy="no-referrer"
                className="w-full h-auto max-h-[78vh] object-contain"
              />
            </div>
            <p className="text-sm text-white/85">{lightboxScene.narrationText}</p>
          </div>
        </div>
      )}
    </div>
  );
}
