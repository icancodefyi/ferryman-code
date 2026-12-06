// Ferryman: write a file so a crash leaves the old one or the new one, never half of one: the text goes to a temporary file,
// is flushed to disk, then renamed over the old file, and the folder is flushed too. Used by the decisions store.
import { closeSync, fsyncSync, mkdirSync, openSync, renameSync, writeSync } from "node:fs";
import { join } from "node:path";

export function writeAtomic(file: string, text: string): void {
  mkdirSync(join(file, ".."), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fd = openSync(temp, "w");
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temp, file);
  const dir = openSync(join(file, ".."), "r");
  try {
    fsyncSync(dir);
  } catch {
    // Some systems refuse to sync a folder; the rename itself is already atomic.
  } finally {
    closeSync(dir);
  }
}
