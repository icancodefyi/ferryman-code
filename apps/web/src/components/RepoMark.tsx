// The small mark beside a project: GitHub's for a project on GitHub, a folder's for one that is not.
import { BrandMark } from "@ferryman/ui/icons/brand";
import { FolderGlyph } from "@ferryman/ui/icons/Glyph";

export function RepoMark({ repo, size }: { repo: { readonly github?: unknown }; size: number }) {
  return repo.github ? <BrandMark name="github" size={size} className="shrink-0 opacity-80" /> : <FolderGlyph open={false} className="shrink-0" />;
}
