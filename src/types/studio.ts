export type StoryLanguage = 'en' | 'zh';

export type StageId = 'story' | 'style' | 'keyframes' | 'motion' | 'screening';

export type CaptionMode = 'native' | 'bilingual' | 'en' | 'zh' | 'off';

export type MotionMode = 'cutout-2d' | 'ai-video';

export type ReferenceMode = 'full' | 'style-only';

export type AssetStatus = 'idle' | 'generating' | 'ready' | 'error';

export type ImageQualityTier = 'standard' | 'high';

export type VoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export interface PaletteSwatch {
  name: string;
  hex: string;
  usage: string;
}

export interface StyleProfile {
  paperTexture: 'delicate' | 'rich-acrylic' | 'heavy-impasto';
  edgeStyle: 'crisp-scissor' | 'hand-torn-deckle';
  backdropStyle: 'archival-cream' | 'painted-wash' | 'storybook-mixed';
  characterBible: string;
  palette: PaletteSwatch[];
  styleNotes: string;
}

export interface StoryScene {
  id: string;
  index: number;
  title: string;
  narrationText: string;
  captionEn: string;
  captionZh: string;
  visualPrompt: string;
  motionPrompt: string;
  backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
  referenceMode?: ReferenceMode;
  durationSec: number;
  keyframeImage?: string;
  keyframeStatus: AssetStatus;
  keyframeError?: string;
  videoClipUrl?: string;
  videoInteractionId?: string;
  videoStatus: AssetStatus;
  videoError?: string;
  motionMode: MotionMode;
  narrationAudio?: string;
  narrationDurationSec?: number;
  narrationStatus: AssetStatus;
  narrationError?: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface StoryProject {
  id: string;
  slug: string;
  title: string;
  nativeTitle: string;
  subtitle: string;
  language: StoryLanguage;
  isPilot: boolean;
  coverImage: string;
  sourceText: string;
  targetSceneCount: number;
  useSearchGrounding?: boolean;
  groundingSources?: GroundingSource[];
  voiceName: VoiceName;
  imageQuality: ImageQualityTier;
  videoClipDuration: '5s' | '8s';
  styleProfile: StyleProfile;
  referenceSheetImage?: string;
  referenceSheetStatus: AssetStatus;
  referenceSheetError?: string;
  musicPrompt: string;
  musicAudio?: string;
  musicStatus: AssetStatus;
  musicError?: string;
  musicVolume: number;
  captionMode: CaptionMode;
  scenes: StoryScene[];
  updatedAt: number;
}
