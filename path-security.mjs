import fs from 'node:fs';
import path from 'node:path';

export function isWithinDirectory(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

/**
 * Resolve an existing path only when both its lexical and canonical target are
 * contained by `root`. The returned canonical path is the only path callers
 * should use for subsequent file operations. Symlinks that escape the root are
 * rejected. `root` must exist; a missing/unavailable root fails closed.
 */
export function resolveExistingWithin(root, candidate) {
  let canonicalRoot;
  try { canonicalRoot = fs.realpathSync(root); }
  catch { return null; }

  const absoluteCandidate = path.resolve(candidate);
  if (!isWithinDirectory(canonicalRoot, absoluteCandidate)) return null;
  try {
    const canonicalCandidate = fs.realpathSync(absoluteCandidate);
    return isWithinDirectory(canonicalRoot, canonicalCandidate) ? canonicalCandidate : null;
  } catch {
    return null;
  }
}
