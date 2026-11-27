import {
  Download,
  Loader2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CaptionMode, StoryProject } from '../types/studio';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  drawStoryFrame,
  exportStoryFilmWebm,
  getEffectiveSceneDuration,
  loadImageElement,
  loadVideoElement,
} from '../utils/cinemaEngine';

interface StageScreeningRoomProps {
  project: StoryProject;
  onUpdateProject: (updater: (prev: StoryProject) => StoryProject) => void;
  onJumpToStage: (stage: 'keyframes' | 'motion') => void;
}

const CAPTION_OPTIONS: Array<{ id: CaptionMode; label: string }> = [
  { id: 'bilingual', label: 'Bilingual' },
  { id: 'native', label: 'Native' },
  { id: 'en', label: 'English' },
  { id: 'zh', label: '中文' },
  { id: 'off', label: 'Off' },
];

function formatTimecode(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function StageScreeningRoom({
  project,
  onUpdateProject,
  onJumpToStage,
}: StageScreeningRoomProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const narrationAudioRef = useRef<HTMLAudioElement | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaCacheRef = useRef<Map<string, HTMLImageElement | HTMLVideoElement>>(new Map());
  const exportAbortRef = useRef<AbortController | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [exportPercent, setExportPercent] = useState(0);
  const [exportLabel, setExportLabel] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [mediaVersion, setMediaVersion] = useState(0);

  // Build scene timeline offsets
  const timeline = useMemo(() => {
    let cursor = 0;
    const segments = project.scenes.map((scene) => {
      const duration = getEffectiveSceneDuration(scene);
      const start = cursor;
      cursor += duration;
      return { scene, start, end: cursor, duration };
    });
    return { segments, totalDuration: Math.max(1, cursor) };
  }, [project.scenes]);

  // Active segment lookup
  const activeSegmentIndex = useMemo(() => {
    const idx = timeline.segments.findIndex(
      (seg) => currentTime >= seg.start && currentTime < seg.end
    );
    if (idx !== -1) return idx;
    return Math.max(0, timeline.segments.length - 1);
  }, [timeline.segments, currentTime]);

  const activeSegment = timeline.segments[activeSegmentIndex];

  // Preload visual media elements into cache whenever scenes change
  useEffect(() => {
    let cancelled = false;
    const loadAll = async () => {
      for (const scene of project.scenes) {
        const key =
          scene.motionMode === 'ai-video' && scene.videoClipUrl
            ? `video:${scene.id}:${scene.videoClipUrl.slice(0, 64)}`
            : scene.keyframeImage
              ? `img:${scene.id}:${scene.keyframeImage.slice(0, 64)}`
              : '';
        if (!key || mediaCacheRef.current.has(key)) continue;

        try {
          if (scene.motionMode === 'ai-video' && scene.videoClipUrl) {
            const vid = await loadVideoElement(scene.videoClipUrl);
            if (!cancelled) {
              mediaCacheRef.current.set(key, vid);
              setMediaVersion((v) => v + 1);
            }
          } else if (scene.keyframeImage) {
            const img = await loadImageElement(scene.keyframeImage);
            if (!cancelled) {
              mediaCacheRef.current.set(key, img);
              setMediaVersion((v) => v + 1);
            }
          }
        } catch {
          // Fallback handled gracefully by drawStoryFrame
        }
      }
    };
    loadAll();
    return () => {
      cancelled = true;
    };
  }, [project.scenes]);

  // Helper to fetch cached visual element for active scene
  const getVisualForScene = (sceneId: string) => {
    const scene = project.scenes.find((s) => s.id === sceneId);
    if (!scene) return null;
    if (scene.motionMode === 'ai-video' && scene.videoClipUrl) {
      const k = `video:${scene.id}:${scene.videoClipUrl.slice(0, 64)}`;
      return mediaCacheRef.current.get(k) || null;
    }
    if (scene.keyframeImage) {
      const k = `img:${scene.id}:${scene.keyframeImage.slice(0, 64)}`;
      return mediaCacheRef.current.get(k) || null;
    }
    return null;
  };

  // Draw current frame to canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activeSegment) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sceneProgress = Math.max(
      0,
      Math.min(1, (currentTime - activeSegment.start) / activeSegment.duration)
    );
    const visual = getVisualForScene(activeSegment.scene.id);

    drawStoryFrame({
      ctx,
      scene: activeSegment.scene,
      sceneProgress,
      mediaElement: visual,
      captionMode: project.captionMode,
      language: project.language,
      storyTitle: project.title,
    });
  }, [
    currentTime,
    activeSegment,
    project.captionMode,
    project.language,
    project.title,
    mediaVersion,
  ]);

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTimestamp = performance.now();

    const step = (now: number) => {
      const deltaSec = (now - lastTimestamp) / 1000;
      lastTimestamp = now;
      setCurrentTime((prev) => {
        const next = prev + deltaSec;
        if (next >= timeline.totalDuration) {
          setIsPlaying(false);
          return timeline.totalDuration;
        }
        return next;
      });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, timeline.totalDuration]);

  // Reset playback state cleanly when switching to a different story
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    narrationAudioRef.current?.pause();
    musicAudioRef.current?.pause();
  }, [project.id]);

  // Synchronize AI video playback + Narration + Acoustic Music
  useEffect(() => {
    // Pause all non-active cached videos
    mediaCacheRef.current.forEach((el) => {
      if (el instanceof HTMLVideoElement) {
        el.pause();
      }
    });

    const activeVisual = activeSegment ? getVisualForScene(activeSegment.scene.id) : null;
    if (activeVisual instanceof HTMLVideoElement) {
      const sceneOffset = Math.max(0, currentTime - (activeSegment?.start || 0));
      if (Math.abs(activeVisual.currentTime - sceneOffset) > 0.4) {
        activeVisual.currentTime = sceneOffset % (activeVisual.duration || 5);
      }
      if (isPlaying) {
        activeVisual.play().catch(() => {});
      }
    }

    // Narration audio sync per scene
    const narEl = narrationAudioRef.current;
    if (narEl) {
      const sceneAudio = activeSegment?.scene.narrationAudio;
      if (isPlaying && sceneAudio) {
        if (narEl.src !== sceneAudio) {
          narEl.src = sceneAudio;
        }
        narEl.muted = isMuted;
        narEl.currentTime = Math.max(0, currentTime - (activeSegment?.start || 0));
        narEl.play().catch(() => {});
      } else {
        narEl.pause();
      }
    }

    // Background acoustic soundtrack sync with automatic ducking
    const musEl = musicAudioRef.current;
    if (musEl) {
      if (isPlaying && project.musicAudio) {
        if (musEl.src !== project.musicAudio) {
          musEl.src = project.musicAudio;
        }
        musEl.loop = true;
        musEl.muted = isMuted;
        const hasVoice = Boolean(activeSegment?.scene.narrationAudio);
        musEl.volume = Math.max(
          0.03,
          Math.min(0.85, hasVoice ? project.musicVolume * 0.45 : project.musicVolume)
        );
        musEl.play().catch(() => {});
      } else {
        musEl.pause();
      }
    }
  }, [
    isPlaying,
    activeSegmentIndex,
    activeSegment?.scene.narrationAudio,
    isMuted,
    project.musicAudio,
    project.musicVolume,
  ]);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      narrationAudioRef.current?.pause();
      musicAudioRef.current?.pause();
      exportAbortRef.current?.abort();
    };
  }, []);

  const handleTogglePlay = () => {
    if (currentTime >= timeline.totalDuration - 0.1) {
      setCurrentTime(0);
    }
    setIsPlaying((p) => !p);
  };

  const jumpToScene = (index: number) => {
    const seg = timeline.segments[index];
    if (!seg) return;
    setCurrentTime(seg.start);
  };

  const handleExportFilm = async () => {
    setIsPlaying(false);
    setExportError(null);
    setIsExporting(true);
    setExportPercent(0);
    setExportLabel('Preparing cinema export...');

    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const blob = await exportStoryFilmWebm({
        project,
        onProgress: (pct, label) => {
          setExportPercent(pct);
          setExportLabel(label);
        },
        signal: controller.signal,
      });

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${project.slug}-paperwing-collage.webm`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      if (!controller.signal.aborted) {
        setExportError(err instanceof Error ? err.message : 'Failed to export film.');
      }
    } finally {
      setIsExporting(false);
      exportAbortRef.current = null;
    }
  };

  const illustratedCount = project.scenes.filter((s) => Boolean(s.keyframeImage)).length;
  const voicedCount = project.scenes.filter((s) => Boolean(s.narrationAudio)).length;
  const aiClipCount = project.scenes.filter(
    (s) => s.motionMode === 'ai-video' && Boolean(s.videoClipUrl)
  ).length;

  return (
    <div className="space-y-8">
      <audio ref={narrationAudioRef} className="hidden" />
      <audio ref={musicAudioRef} className="hidden" />

      {/* Stage Header */}
      <div className="flex flex-col gap-4 border-b border-[#E4E1DA] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-xs text-[#57534E] tabular-nums">
            Stage 05 · {illustratedCount}/{project.scenes.length} art · {aiClipCount} AI clips ·{' '}
            {voicedCount} voiceovers · {formatTimecode(timeline.totalDuration)} runtime
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#18181B]">
            Screening Room & Film Export
          </h1>
          <p className="text-sm text-[#57534E]">
            Preview your assembled tissue-paper story film with synchronized narration, ducked acoustic music, and toggleable bilingual captions.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {isExporting ? (
            <button
              type="button"
              onClick={() => exportAbortRef.current?.abort()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D63A2A] bg-white px-4 py-2 text-sm font-medium text-[#D63A2A] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="h-4 w-4" />
              Cancel Export
            </button>
          ) : (
            <button
              type="button"
              onClick={handleExportFilm}
              className="inline-flex items-center gap-2 rounded-lg bg-[#D63A2A] px-5 py-2 text-sm font-medium text-white hover:bg-[#B92E20] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Export Story Film (.webm)
            </button>
          )}
        </div>
      </div>

      {/* Export progress bar */}
      {isExporting && (
        <div className="rounded-2xl border border-[#E4E1DA] bg-white p-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-2 font-medium text-[#18181B]">
              <Loader2 className="h-4 w-4 animate-spin text-[#D63A2A]" />
              {exportLabel}
            </span>
            <span className="font-mono text-[#57534E] tabular-nums">{exportPercent}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#F2F0EB]">
            <div
              className="h-full bg-[#D63A2A] transition-all duration-150"
              style={{ width: `${exportPercent}%` }}
            />
          </div>
        </div>
      )}

      {exportError && (
        <div className="rounded-lg border border-[#D63A2A]/30 bg-[#D63A2A]/5 px-4 py-3 text-xs text-[#D63A2A]">
          {exportError}
        </div>
      )}

      {/* Cinema Canvas & Transport Deck */}
      <section className="overflow-hidden rounded-2xl border border-[#E4E1DA] bg-white">
        <div className="relative aspect-video w-full bg-[#FAF8F3]">
          <canvas
            ref={canvasRef}
            width={CANVAS_WIDTH}
            height={CANVAS_HEIGHT}
            className="h-full w-full block"
          />
        </div>

        {/* Transport & Caption Toolbar */}
        <div className="border-t border-[#E4E1DA] p-5 space-y-4">
          {/* Timeline scrubber */}
          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={timeline.totalDuration}
              step={0.05}
              value={Math.min(currentTime, timeline.totalDuration)}
              onChange={(e) => setCurrentTime(Number(e.target.value))}
              aria-label="Story timeline scrubber"
              className="w-full accent-[#D63A2A] cursor-pointer"
            />
            <div className="flex items-center justify-between font-mono text-xs text-[#57534E] tabular-nums">
              <span>{formatTimecode(currentTime)}</span>
              <span>
                Scene 0{activeSegment?.scene.index || 1} — {activeSegment?.scene.title}
              </span>
              <span>{formatTimecode(timeline.totalDuration)}</span>
            </div>
          </div>

          {/* Controls row */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => jumpToScene(Math.max(0, activeSegmentIndex - 1))}
                className="rounded-lg border border-[#E4E1DA] p-2 text-[#18181B] hover:bg-[#F2F0EB] cursor-pointer"
                aria-label="Previous scene"
              >
                <SkipBack className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-2 rounded-lg bg-[#18181B] px-5 py-2 text-xs font-medium text-white hover:bg-[#D63A2A] transition-colors cursor-pointer"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {isPlaying ? 'Pause' : 'Play Story'}
              </button>

              <button
                type="button"
                onClick={() =>
                  jumpToScene(Math.min(timeline.segments.length - 1, activeSegmentIndex + 1))
                }
                className="rounded-lg border border-[#E4E1DA] p-2 text-[#18181B] hover:bg-[#F2F0EB] cursor-pointer"
                aria-label="Next scene"
              >
                <SkipForward className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                className="rounded-lg border border-[#E4E1DA] p-2 text-[#18181B] hover:bg-[#F2F0EB] cursor-pointer"
                aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              >
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>

            {/* Caption Mode Selector + Export */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-medium text-[#57534E]">Captions</span>
                <div className="inline-flex rounded-lg bg-[#F2F0EB] p-1">
                  {CAPTION_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onUpdateProject((prev) => ({
                          ...prev,
                          captionMode: opt.id,
                          updatedAt: Date.now(),
                        }))
                      }
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        project.captionMode === opt.id
                          ? 'bg-white text-[#18181B] shadow-xs'
                          : 'text-[#57534E] hover:text-[#18181B]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {isExporting ? (
                <button
                  type="button"
                  onClick={() => exportAbortRef.current?.abort()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D63A2A] bg-white px-3.5 py-2 text-xs font-medium text-[#D63A2A] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5" />
                  Cancel Export ({exportPercent}%)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleExportFilm}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D63A2A] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#B92E20] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Film (.webm)
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Scene Reel Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#18181B]">Scene Reel</h2>
          {(illustratedCount < project.scenes.length || voicedCount < project.scenes.length) && (
            <div className="flex items-center gap-3 text-xs text-[#57534E]">
              {illustratedCount < project.scenes.length && (
                <button
                  type="button"
                  onClick={() => onJumpToStage('keyframes')}
                  className="underline hover:text-[#18181B] cursor-pointer"
                >
                  Generate remaining {project.scenes.length - illustratedCount} illustrations
                </button>
              )}
              {voicedCount < project.scenes.length && (
                <button
                  type="button"
                  onClick={() => onJumpToStage('motion')}
                  className="underline hover:text-[#18181B] cursor-pointer"
                >
                  Record missing voiceovers
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {timeline.segments.map((seg, idx) => {
            const isCurrent = idx === activeSegmentIndex;
            const modeLabel =
              seg.scene.motionMode === 'ai-video' && seg.scene.videoClipUrl
                ? 'AI Video'
                : '2D Cutout';
            return (
              <button
                key={seg.scene.id}
                type="button"
                onClick={() => jumpToScene(idx)}
                className={`overflow-hidden rounded-xl border bg-white text-left transition-colors cursor-pointer ${
                  isCurrent ? 'border-[#D63A2A]' : 'border-[#E4E1DA] hover:border-[#18181B]/30'
                }`}
              >
                <div className="aspect-video w-full overflow-hidden border-b border-[#E4E1DA] bg-[#F2F0EB] flex items-center justify-center">
                  {seg.scene.keyframeImage ? (
                    <img
                      src={seg.scene.keyframeImage}
                      alt={seg.scene.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="font-mono text-xs text-[#57534E]">Plate 0{seg.scene.index}</span>
                  )}
                </div>
                <div className="p-3 space-y-0.5">
                  <p className="font-mono text-[11px] text-[#57534E] tabular-nums">
                    0{seg.scene.index} · {modeLabel} · {seg.duration}s
                  </p>
                  <p className="text-xs font-medium text-[#18181B] truncate">{seg.scene.title}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
