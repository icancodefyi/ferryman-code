// Ferryman's mark: the paper icon, the app's own (design/logo, written out by its make-icon.py as the web's icon-512.png). It stands in
// wherever a character stood (the notch's ear, the empty states, the mascot's places), at the same size, crisp at 2x.
import { cn } from "../lib/cn";

export function RelayMark({ size = 24, label, className }: { size?: number | undefined; label?: string | undefined; className?: string | undefined }) {
  return (
    <img
      src="./icon-512.png"
      width={size}
      height={size}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      draggable={false}
      className={cn("shrink-0 select-none rounded-[22%]", className)}
    />
  );
}
