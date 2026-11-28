/** Ordinary credential metadata. Never use a name as authority or a secret. */
export const NAME_MAX_CODE_POINTS = 100;
const controls = /[\p{Cc}\u2028\u2029]/u;
export const nameLength = (value: string) => [...value.trim()].length;
export const normalizeName = (value: string) => value.trim() || null;
export function nameError(value: string): string | null {
  // Inspect raw input before trim/native single-line input sanitization.
  if (controls.test(value)) return "Names can't include line breaks, tabs, or other hidden characters.";
  const length = nameLength(value);
  return length > NAME_MAX_CODE_POINTS ? `Use ${NAME_MAX_CODE_POINTS} characters or fewer. This name has ${length}.` : null;
}
export class InvalidCredentialName extends Error {}
export function credentialName(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new InvalidCredentialName('Use text for the key name.');
  const error = nameError(value);
  if (error) throw new InvalidCredentialName(error);
  return normalizeName(value);
}
