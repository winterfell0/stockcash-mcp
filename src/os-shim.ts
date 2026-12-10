/** node:os shim for Workers — only homedir() is used by src/. */
export function homedir(): string {
  return '/tmp';
}
