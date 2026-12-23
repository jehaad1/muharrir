/**
 * Read one workspace's tarball metadata from npm's JSON output.
 * npm 10/11 return an array; npm 12 returns a map keyed by workspace name.
 * @example readPackInfo(output, "@muharrir/core").filename
 * @since 1.0.0
 */
export function readPackInfo(output, packageName) {
  const value = JSON.parse(output);
  const entries = Array.isArray(value)
    ? value
    : value !== null && typeof value === "object"
      ? Object.values(value)
      : [];
  const info = entries.find((entry) => entry !== null && entry?.name === packageName);
  if (
    !info ||
    typeof info.filename !== "string" ||
    !Array.isArray(info.files) ||
    !info.files.every((file) => file !== null && typeof file?.path === "string") ||
    typeof info.size !== "number" ||
    typeof info.unpackedSize !== "number"
  )
    throw new Error(`Invalid npm pack metadata for ${packageName}`);
  return info;
}
