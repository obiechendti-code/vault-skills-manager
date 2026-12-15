// Build a user-facing message for a failed `git clone` spawnSync result.
export function gitCloneError(result) {
  if (result && result.error && result.error.code === 'ENOENT') {
    return 'git is not installed or not on PATH. Install Git and retry (vsk doctor checks this).';
  }
  const stderr = result && result.stderr ? result.stderr.toString().trim() : '';
  if (stderr) return stderr;
  if (result && result.error && result.error.message) return result.error.message;
  return 'Git clone failed';
}
