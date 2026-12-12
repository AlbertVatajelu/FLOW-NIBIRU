// Paginile participantului (/p și /p/...), alese în browser după cale (src/main.tsx).
export function isParticipantPath(path: string): boolean {
  return path === '/p' || path.startsWith('/p/');
}
