/**
 * Where a project is: on this computer, or in a Linux that Windows has in WSL. The app always uses
 * the path that Windows has, such as `\\wsl.localhost\Ubuntu\home\me\project`.
 */
const IN_WSL = /^[\\/]{2}(?:wsl\.localhost|wsl\$)[\\/]([^\\/]+)(.*)$/i;

/** The Linux that a folder is in, or `null` if it is on this computer. */
export function systemOf(path: string | null | undefined): string | null {
  return path?.match(IN_WSL)?.[1] ?? null;
}

/** The topmost folder of a Linux. */
export function rootOf(system: string): string {
  return `\\\\wsl.localhost\\${system}\\`;
}

/** What a folder is called where it is, which is also what people know it by. */
export function ownPath(path: string): string {
  const inside = path.match(IN_WSL)?.[2];
  return inside === undefined ? path : inside.replace(/\\/g, "/") || "/";
}
