import type {
  GroundingSource,
  ImageQualityTier,
  PaletteSwatch,
  ReferenceMode,
  StoryLanguage,
  StyleProfile,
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

export interface StoryboardApiResponse {
  characterBible: string;
  styleNotes: string;
  musicPrompt: string;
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
    referenceMode?: ReferenceMode;
    durationSec: number;
  }>;
}

export function requestStoryboard(params: {
  title: string;
  nativeTitle: string;
  language: StoryLanguage;
  sourceText: string;
  targetSceneCount: number;
  useSearchGrounding?: boolean;
}) {
  return postJson<StoryboardApiResponse>('/api/pipeline/storyboard', params);
}

export function requestStyleSheet(params: {
  title: string;
  styleProfile: StyleProfile;
  imageQuality: ImageQualityTier;
}) {
  return postJson<{ imageDataUrl: string; modelUsed: string }>('/api/pipeline/style-sheet', params);
}

export function requestSceneKeyframe(
  params: {
    storyTitle: string;
    sceneTitle: string;
    visualPrompt: string;
    backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
    styleProfile: StyleProfile;
    imageQuality: ImageQualityTier;
    referenceSheetImage?: string;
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
    styleProfile: StyleProfile;
    duration: '5s' | '8s';
  },
  signal?: AbortSignal
) {
  return postJson<{ videoDataUrl: string; mimeType: string; interactionId?: string }>(
    '/api/pipeline/animate',
    params,
    signal
  );
}

export function requestSceneNarration(
  params: {
    text: string;
    language: StoryLanguage;
    voiceName: VoiceName;
  },
  signal?: AbortSignal
) {
  return postJson<{ audioDataUrl: string }>('/api/pipeline/narration', params, signal);
}

export function requestAcousticMusic(params: { musicPrompt: string }) {
  return postJson<{ audioDataUrl: string; notes: string }>('/api/pipeline/music', params);
}

export function measureAudioDuration(dataUrl: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 6;
      resolve(Math.max(3, Math.ceil(dur * 10) / 10));
    };
    audio.onerror = () => resolve(6);
    audio.src = dataUrl;
  });
}
