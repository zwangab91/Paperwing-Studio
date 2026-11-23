import { ArrowRight, Download, Loader2, RefreshCw } from 'lucide-react';
import type { ImageQualityTier, StoryProject, StyleProfile } from '../types/studio';
import { requestStyleSheet } from '../utils/apiClient';

interface StageStyleBibleProps {
  project: StoryProject;
  onUpdateProject: (updater: (prev: StoryProject) => StoryProject) => void;
  onNextStage: () => void;
}

export function StageStyleBible({ project, onUpdateProject, onNextStage }: StageStyleBibleProps) {
  const isGenerating = project.referenceSheetStatus === 'generating';

  const updateStyle = (patch: Partial<StyleProfile>) => {
    onUpdateProject((prev) => ({
      ...prev,
      styleProfile: { ...prev.styleProfile, ...patch },
      updatedAt: Date.now(),
    }));
  };

  const updateSwatch = (index: number, field: 'name' | 'hex' | 'usage', value: string) => {
    const nextPalette = project.styleProfile.palette.map((item, i) =>
      i === index ? { ...item, [field]: value } : item
    );
    updateStyle({ palette: nextPalette });
  };

  const handleGenerateReferenceSheet = async () => {
    onUpdateProject((prev) => ({
      ...prev,
      referenceSheetStatus: 'generating',
      referenceSheetError: undefined,
    }));

    try {
      const result = await requestStyleSheet({
        title: project.title,
        styleProfile: project.styleProfile,
        imageQuality: project.imageQuality,
      });

      onUpdateProject((prev) => ({
        ...prev,
        referenceSheetImage: result.imageDataUrl,
        referenceSheetStatus: 'ready',
        referenceSheetError: undefined,
        updatedAt: Date.now(),
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate reference sheet.';
      onUpdateProject((prev) => ({
        ...prev,
        referenceSheetStatus: 'error',
        referenceSheetError: msg,
      }));
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-[#E4E1DA] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-xs text-[#57534E] tabular-nums">Stage 02</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#18181B]">
            Paper Collage Style Bible
          </h1>
          <p className="text-sm text-[#57534E]">
            Define hand-painted tissue-paper materiality and generate a master Character & Swatch Reference Sheet used to lock continuity across every scene.
          </p>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="inline-flex items-center gap-2 rounded-lg border border-[#E4E1DA] bg-white px-4 py-2 text-sm font-medium text-[#18181B] hover:bg-[#F2F0EB] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Next: Scene Keyframes
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Master Reference Sheet Plate */}
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-4">
          <div className="overflow-hidden rounded-2xl border border-[#E4E1DA] bg-white">
            <div className="aspect-video w-full paper-matte flex items-center justify-center relative">
              {project.referenceSheetImage ? (
                <img
                  src={project.referenceSheetImage}
                  alt={`${project.title} hand-painted tissue-paper character reference sheet`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="max-w-md px-8 text-center space-y-2">
                  <p className="font-display text-xl font-medium text-[#18181B]">
                    Master Character & Paper Swatch Plate
                  </p>
                  <p className="text-sm text-[#57534E]">
                    Generate a 16:9 visual development sheet displaying the protagonist cutouts and five painted acrylic tissue-paper swatches. Stage 3 passes this plate directly to the image model for cross-scene consistency.
                  </p>
                </div>
              )}

              {isGenerating && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/85 backdrop-blur-xs">
                  <Loader2 className="h-6 w-6 animate-spin text-[#D63A2A]" />
                  <p className="text-sm font-medium text-[#18181B]">
                    Painting tissue-paper character & swatch sheet...
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E4E1DA] px-5 py-4">
              <div className="flex items-center gap-3 text-xs text-[#57534E]">
                <span>Model:</span>
                <div className="inline-flex rounded-lg bg-[#F2F0EB] p-0.5">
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
              </div>

              <div className="flex items-center gap-2.5">
                {project.referenceSheetImage && (
                  <a
                    href={project.referenceSheetImage}
                    download={`${project.slug}-style-sheet.png`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E1DA] bg-white px-3 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F2F0EB]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Save Plate
                  </a>
                )}
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={handleGenerateReferenceSheet}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#D63A2A] px-4 py-2 text-xs font-medium text-white hover:bg-[#B92E20] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
                  {project.referenceSheetImage ? 'Regenerate Sheet' : 'Generate Reference Sheet'}
                </button>
              </div>
            </div>
          </div>

          {project.referenceSheetError && (
            <div className="rounded-lg border border-[#D63A2A]/30 bg-[#D63A2A]/5 px-4 py-3 text-xs text-[#D63A2A]">
              {project.referenceSheetError}
            </div>
          )}
        </div>

        {/* Materiality & Character DNA Controls */}
        <div className="lg:col-span-5 rounded-2xl border border-[#E4E1DA] bg-white p-6 space-y-5">
          <h2 className="font-display text-lg font-semibold text-[#18181B]">
            Eric Carle Collage Craft
          </h2>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#57534E]">Painted Paper Texture</span>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F2F0EB] p-1">
              {([
                { id: 'delicate', label: 'Delicate Wash' },
                { id: 'rich-acrylic', label: 'Rich Acrylic' },
                { id: 'heavy-impasto', label: 'Heavy Sponge' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateStyle({ paperTexture: opt.id })}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    project.styleProfile.paperTexture === opt.id
                      ? 'bg-white text-[#18181B] shadow-xs'
                      : 'text-[#57534E]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#57534E]">Cutout Edge Style</span>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#F2F0EB] p-1">
                {([
                  { id: 'crisp-scissor', label: 'Scissor-Cut' },
                  { id: 'hand-torn-deckle', label: 'Hand-Torn' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateStyle({ edgeStyle: opt.id })}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      project.styleProfile.edgeStyle === opt.id
                        ? 'bg-white text-[#18181B] shadow-xs'
                        : 'text-[#57534E]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#57534E]">Backdrop Board</span>
              <select
                value={project.styleProfile.backdropStyle}
                onChange={(e) =>
                  updateStyle({ backdropStyle: e.target.value as StyleProfile['backdropStyle'] })
                }
                className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-xs text-[#18181B]"
              >
                <option value="archival-cream">Archival Cream-White</option>
                <option value="painted-wash">Full Painted Sky Wash</option>
                <option value="storybook-mixed">Mixed Daylight & Night</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="character-bible" className="block text-xs font-medium text-[#57534E]">
              Character Cutout Construction Guide
            </label>
            <textarea
              id="character-bible"
              rows={4}
              value={project.styleProfile.characterBible}
              onChange={(e) => updateStyle({ characterBible: e.target.value })}
              className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-xs leading-relaxed text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="style-notes" className="block text-xs font-medium text-[#57534E]">
              Art Direction Notes
            </label>
            <textarea
              id="style-notes"
              rows={2}
              value={project.styleProfile.styleNotes}
              onChange={(e) => updateStyle({ styleNotes: e.target.value })}
              className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-xs leading-relaxed text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Painted Paper Color Swatches */}
      <section className="rounded-2xl border border-[#E4E1DA] bg-white p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#18181B]">
            Painted Tissue-Paper Swatches
          </h2>
          <p className="text-xs text-[#57534E]">
            These five pigment roles are compiled directly into every scene prompt to preserve book-wide visual harmony.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {project.styleProfile.palette.map((swatch, idx) => (
            <div key={idx} className="space-y-2 border-t border-[#E4E1DA] pt-3">
              <div className="flex items-center gap-2.5">
                <input
                  type="color"
                  value={swatch.hex}
                  onChange={(e) => updateSwatch(idx, 'hex', e.target.value)}
                  aria-label={`Color for ${swatch.name}`}
                  className="h-7 w-7 shrink-0 cursor-pointer rounded border border-[#E4E1DA] bg-transparent p-0.5"
                />
                <input
                  type="text"
                  value={swatch.name}
                  onChange={(e) => updateSwatch(idx, 'name', e.target.value)}
                  className="w-full bg-transparent text-xs font-semibold text-[#18181B] focus:outline-none"
                />
              </div>
              <input
                type="text"
                value={swatch.usage}
                onChange={(e) => updateSwatch(idx, 'usage', e.target.value)}
                className="w-full rounded border border-transparent bg-[#FAFAF8] px-2 py-1 text-[11px] text-[#57534E] focus:border-[#E4E1DA] focus:bg-white focus:outline-none"
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
