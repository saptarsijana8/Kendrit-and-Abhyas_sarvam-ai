import { randomBytes } from "node:crypto";

/**
 * Join codes: 8 characters from a 32-character alphabet (no 0/O/1/I), so
 * 40 bits of entropy. The database check constraint enforces the same shape.
 */
export const JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const JOIN_CODE_LENGTH = 8;

export function generateJoinCode(): string {
  const bytes = randomBytes(JOIN_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < JOIN_CODE_LENGTH; i += 1) {
    // 32 divides 256 exactly, so modulo introduces no bias.
    const byte = bytes[i] ?? 0;
    code += JOIN_CODE_ALPHABET[byte % JOIN_CODE_ALPHABET.length];
  }
  return code;
}

/**
 * Normalise what a learner typed before comparing it to the stored code:
 * upper-case and drop spaces/dashes. It does NOT truncate — a code that is too
 * long must fail validation rather than silently match its first 8 characters.
 */
export function normaliseJoinCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidJoinCode(input: string): boolean {
  return new RegExp(`^[A-Z0-9]{${JOIN_CODE_LENGTH}}$`).test(input);
}
