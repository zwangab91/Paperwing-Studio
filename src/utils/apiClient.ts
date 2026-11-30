import type {
  GroundingSource,
  ImageQualityTier,
  PaletteSwatch,
  ReferenceMode,
  SceneMusicMood,
  StoryLanguage,
  StoryScene,
  StyleProfile,
  VideoDurationMode,
  VoiceName,
} from '../types/studio';

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || `Request failed with status ${response.status}`);
  }
  return payload as T;
}

export interface ExtractedCastCharacter {
  id: string;
  name: string;
  role: string;
  description: string;
}

export interface StoryboardApiResponse {
  characters?: ExtractedCastCharacter[];
  characterBible: string;
  styleNotes: string;
  musicPrompt: string;
  musicCuePrompts?: {
    heroicWarm: string;
    somberTense: string;
    joyfulFinale: string;
  };
  palette: PaletteSwatch[];
  groundingNotes?: string;
  groundingSources?: GroundingSource[];
  promptBeforeGrounding?: string;
  promptAfterGrounding?: string;
  scenes: Array<{
    title: string;
    narrationText: string;
    translationText: string;
    visualPrompt: string;
    motionPrompt: string;
    backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
    musicMood?: SceneMusicMood;
    characterIds?: string[];
    referenceMode?: ReferenceMode;
    durationSec: number;
  }>;
}

export function requestStoryboard(
  params: {
    title: string;
    nativeTitle: string;
    language: StoryLanguage;
    sourceText: string;
    useSearchGrounding?: boolean;
  },
  signal?: AbortSignal
) {
  return postJson<StoryboardApiResponse>('/api/pipeline/storyboard', params, signal);
}

export function requestExtractCast(
  params: {
    storyTitle: string;
    characterBible: string;
    scenes: Array<{
      id: string;
      title: string;
      narrationText: string;
      visualPrompt: string;
    }>;
  },
  signal?: AbortSignal
) {
  return postJson<{
    characters: ExtractedCastCharacter[];
    sceneTags: Record<string, string[]>;
  }>('/api/pipeline/extract-cast', params, signal);
}

export interface SplitBeatApiResponse {
  beats: Array<{
    title: string;
    narrationText: string;
    translationText: string;
    visualPrompt: string;
    motionPrompt: string;
    backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
    musicMood?: SceneMusicMood;
    characterIds?: string[];
    referenceMode?: ReferenceMode;
    durationSec: number;
  }>;
}

export function requestSplitBeat(
  params: {
    storyTitle: string;
    language: StoryLanguage;
    characterBible: string;
    characters?: ExtractedCastCharacter[];
    targetParts?: number;
    scene: {
      title: string;
      narrationText: string;
      translationText: string;
      visualPrompt: string;
      motionPrompt: string;
      backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
      musicMood?: SceneMusicMood;
      characterIds?: string[];
    };
  },
  signal?: AbortSignal
) {
  return postJson<SplitBeatApiResponse>('/api/pipeline/split-beat', params, signal);
}

export function requestStyleSheet(
  params: {
    title: string;
    styleProfile: StyleProfile;
    imageQuality: ImageQualityTier;
    character?: ExtractedCastCharacter;
    styleAnchorImage?: string;
  },
  signal?: AbortSignal
) {
  return postJson<{ imageDataUrl: string; modelUsed: string }>(
    '/api/pipeline/style-sheet',
    params,
    signal
  );
}

export function requestSceneKeyframe(
  params: {
    storyTitle: string;
    sceneTitle: string;
    visualPrompt: string;
    backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
    styleProfile: StyleProfile;
    imageQuality: ImageQualityTier;
    useCastMode?: boolean;
    characterReferences?: Array<{
      id: string;
      name: string;
      description: string;
      image?: string;
    }>;
    referenceSheetImage?: string;
    previousKeyframeImage?: string;
    referenceMode?: ReferenceMode;
  },
  signal?: AbortSignal
) {
  return postJson<{
    imageDataUrl: string;
    modelUsed: string;
    resolvedReferenceMode: 'full' | 'style-only';
  }>('/api/pipeline/keyframe', params, signal);
}

export function requestSceneVideo(
  params: {
    keyframeImage: string;
    motionPrompt: string;
    visualPrompt?: string;
    narrationText?: string;
    translationText?: string;
    language?: StoryLanguage;
    styleProfile: StyleProfile;
    characterReferences?: Array<{
      id: string;
      name: string;
      description: string;
      image?: string;
    }>;
    durationSec: number;
  },
  signal?: AbortSignal
) {
  return postJson<{
    videoDataUrl: string;
    mimeType: string;
    interactionId?: string;
    durationSec: number;
  }>('/api/pipeline/animate', params, signal);
}

export function requestSceneNarration(
  params: {
    text: string;
    language: StoryLanguage;
    voiceName: VoiceName;
    mood?: SceneMusicMood;
    pronunciationGuide?: string;
  },
  signal?: AbortSignal
) {
  return postJson<{ audioDataUrl: string }>('/api/pipeline/narration', params, signal);
}

export function requestOneTakeNarrationSession(
  params: {
    scenes: Array<{
      id: string;
      title: string;
      narrationText: string;
      musicMood?: SceneMusicMood;
      pronunciationNotes?: string;
    }>;
    language: StoryLanguage;
    voiceName: VoiceName;
    pronunciationGuide?: string;
  },
  signal?: AbortSignal
) {
  return postJson<{
    chaptersCount: number;
    masterTracks?: Array<{
      id: string;
      audioDataUrl: string;
      durationSec: number;
    }>;
    segments: Array<{
      sceneId: string;
      audioDataUrl: string;
      durationSec: number;
      pauseAfterSec?: number;
      masterTrackId?: string;
      masterStartSec?: number;
      masterEndSec?: number;
      source: 'one-take' | 'pickup-fallback';
    }>;
  }>('/api/pipeline/narration-session', params, signal);
}

export function requestAcousticMusic(
  params: { musicPrompt: string; mood?: SceneMusicMood },
  signal?: AbortSignal
) {
  return postJson<{ audioDataUrl: string; notes: string }>('/api/pipeline/music', params, signal);
}

export function estimateSpeechSeconds(text: string, language: StoryLanguage): number {
  const trimmed = text.trim();
  if (!trimmed) return 5;
  if (language === 'zh') {
    const cjkChars = trimmed.replace(/\s+/g, '').length;
    return Math.max(3, Math.ceil(cjkChars / 3.1 + 0.6));
  }
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  return Math.max(3, Math.ceil(words / 2.15 + 0.6));
}

export function computeTargetVideoDurationSec(
  scene: Pick<StoryScene, 'durationSec' | 'narrationDurationSec' | 'narrationText'>,
  mode: VideoDurationMode,
  language: StoryLanguage
): number {
  if (mode && mode !== 'auto') {
    const parsed = parseInt(mode.replace(/[^0-9]/g, ''), 10);
    if (Number.isFinite(parsed)) {
      return Math.max(3, Math.min(15, parsed));
    }
  }
  if (scene.narrationDurationSec && scene.narrationDurationSec > 0) {
    // Strictly single-shot 3s–15s Omni Flash clip with 0.25s pre-roll + live outgoing dissolve tail
    return Math.max(3, Math.min(15, Math.ceil(scene.narrationDurationSec + 1.0)));
  }
  const estimated = estimateSpeechSeconds(scene.narrationText, language);
  return Math.max(3, Math.min(15, Math.max(scene.durationSec || 6, estimated)));
}

export async function measureAudioDuration(dataUrl: string): Promise<number> {
  // Trim trailing WAV silence so quiet padding doesn't artificially inflate clip duration
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const res = await fetch(dataUrl);
      const buf = await res.arrayBuffer();
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(buf.slice(0));
        const channel = decoded.getChannelData(0);
        const sampleRate = decoded.sampleRate || 24000;
        const threshold = 0.008; // ~ -42 dB silence floor
        let lastAudibleIdx = channel.length - 1;
        while (lastAudibleIdx > 0 && Math.abs(channel[lastAudibleIdx]) < threshold) {
          lastAudibleIdx--;
        }
        const trimmedSec = Math.min(decoded.duration, lastAudibleIdx / sampleRate + 0.25);
        return Math.max(2.5, Math.ceil(trimmedSec * 10) / 10);
      } finally {
        await ctx.close().catch(() => {});
      }
    }
  } catch {
    // Fallback to HTMLAudioElement metadata below
  }

  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 6;
      resolve(Math.max(2.5, Math.ceil(dur * 10) / 10));
    };
    audio.onerror = () => resolve(6);
    audio.src = dataUrl;
  });
}

export function measureVideoDuration(dataUrl: string): Promise<number | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : null;
      resolve(dur);
    };
    video.onerror = () => resolve(null);
    video.src = dataUrl;
  });
}
