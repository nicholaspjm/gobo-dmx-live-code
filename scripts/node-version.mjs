/** The oldest Node that the build tools here run on. */
export const NODE_NEEDED = '22.12';

/** Whether `version`, as process.versions.node gives it, is older than that. */
export function nodeTooOld(version) {
  const [major, minor] = version.split('.').map(Number);
  const [needMajor, needMinor] = NODE_NEEDED.split('.').map(Number);
  return major < needMajor || (major === needMajor && minor < needMinor);
}
