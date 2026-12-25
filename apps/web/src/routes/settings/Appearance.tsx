import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ferryman/ui/components/select";
import { CAST, DEFAULT_COMPANION, SKIN_TONES, setCompanion, useCompanion } from "@ferryman/ui/mascot/cast";
import { Mascot } from "@ferryman/ui/mascot/Mascot";
import { cn } from "@ferryman/ui/lib/cn";
import type { Settings } from "@ferryman/session-protocol";
import { MONO_FONTS } from "../../state/appearance.ts";
import { useRuntimeSelector } from "../../state/runtime.tsx";
import { CONTROL, Segmented, SettingRow, SettingsCard, useSaveSettings } from "./rows.tsx";
import { ThemeSettingsCard } from "./Themes.tsx";
import { WallpaperSettingsCard } from "./Wallpaper.tsx";

type MonoFont = NonNullable<Settings["mono_font"]>;

/** Settings > Appearance: theme, text, code font and density for this runtime's clients; the wallpaper and the companion for this device. */
export function AppearanceSettings() {
  const settings = useRuntimeSelector((v) => v.settings);
  const save = useSaveSettings();
  const mono = settings?.mono_font ?? "sf_mono";
  return (
    <>
      <ThemeSettingsCard />
      <WallpaperSettingsCard />
      <SettingsCard title="Interface">
        <SettingRow label="Text size">
          <Segmented
            label="Text size"
            value={settings?.text_size ?? "default"}
            options={[
              { value: "small", label: "Small" },
              { value: "default", label: "Default" },
              { value: "large", label: "Large" },
              { value: "larger", label: "Larger" },
            ]}
            onChange={(text_size) => void save({ text_size })}
          />
        </SettingRow>
        <SettingRow label="Code font" description={<span style={{ fontFamily: "var(--font-jetbrains)" }}>const answer = few_words(); // 0O 1lI</span>}>
          <Select value={mono} onValueChange={(v) => void save({ mono_font: v as MonoFont })}>
            <SelectTrigger aria-label="Code font" className={CONTROL}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(MONO_FONTS) as MonoFont[]).map((id) => (
                <SelectItem key={id} value={id}>
                  {MONO_FONTS[id].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
        <SettingRow label="Density">
          <Segmented
            label="Density"
            value={settings?.density ?? "comfortable"}
            options={[
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
            onChange={(density) => void save({ density })}
          />
        </SettingRow>
      </SettingsCard>
      <CompanionCard />
    </>
  );
}

/** Who stands on the message box, in the empty states and by the working line, and the ferryman's skin tone. Kept on this device (cast.ts). */
function CompanionCard() {
  const { character, tone } = useCompanion();
  const current = CAST.find((c) => c.id === character) ?? CAST[0]!;
  return (
    <SettingsCard title="Companion" description={`${current.name}: ${current.line}`}>
      <div role="radiogroup" aria-label="Companion" className="flex flex-wrap gap-2 px-5 py-4">
        {CAST.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={c.id === character}
            aria-label={c.name}
            title={c.name}
            onClick={() => setCompanion({ character: c.id })}
            className={cn(
              "px-play-hover grid size-20 place-items-center rounded-lg border border-transparent outline-none transition-colors duration-75 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              c.id === character && "border-foreground/40 bg-accent/60",
            )}
          >
            <Mascot character={c.id} pose="idle" scale={2} animate={c.id === character} />
          </button>
        ))}
      </div>
      {current.skin ? (
        <SettingRow label="Skin tone">
          <div role="radiogroup" aria-label="Skin tone" className="flex items-center gap-1">
            {SKIN_TONES.map((t, i) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={t === tone}
                aria-label={`Skin tone ${i + 1} of ${SKIN_TONES.length}`}
                onClick={() => setCompanion({ tone: t })}
                className={cn(
                  "grid size-8 place-items-center rounded-lg border border-transparent outline-none transition-colors duration-75 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                  t === tone && "border-foreground/40",
                )}
              >
                {/* The tone's own skin token on a notched pixel tile (pixel.css .px-skin-*). */}
                <span aria-hidden className={cn("px-notch block size-5", t !== DEFAULT_COMPANION.tone && `px-skin-${t}`)} style={{ background: "hsl(var(--id-skin))" }} />
              </button>
            ))}
          </div>
        </SettingRow>
      ) : null}
    </SettingsCard>
  );
}
