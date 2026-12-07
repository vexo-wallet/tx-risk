/**
 * Parsing a serialized Solana transaction as a dApp hands it over (Wallet Standard / window.solana):
 *
 *   [compact-u16 numSignatures][64 bytes × numSignatures][message]
 *
 * Message layout (legacy, and v0 after a leading `0x80 | version` byte):
 *
 *   [numRequiredSignatures][numReadonlySigned][numReadonlyUnsigned]
 *   [compact-u16 numKeys][32 bytes × numKeys][32-byte blockhash]
 *   [compact-u16 numInstructions]…
 */
import { Err, Ok, type Result } from './result.js';

const SIGNATURE_BYTES = 64;
const PUBKEY_BYTES = 32;
const BLOCKHASH_BYTES = 32;

export interface ParsedSolanaTransaction {
  readonly version: 'legacy' | 0;
  readonly numRequiredSignatures: number;
  /** One 64-byte slot per required signature, in order. */
  readonly signatures: readonly Uint8Array[];
  /** Byte offset of the first signature slot (after the compact-u16 count). */
  readonly signaturesOffset: number;
  /** The bytes a signer signs: the whole message, version prefix included. */
  readonly message: Uint8Array;
  readonly staticAccountKeys: readonly Uint8Array[];
  readonly numInstructions: number;
}

export type SolanaTxParseError = { readonly kind: 'malformed'; readonly reason: string };

// ── Byte helpers ─────────────────────────────────────────────────────

/** Solana's compact-u16: 7 bits per byte, low bits first, up to 3 bytes. */
export function readCompactU16(bytes: Uint8Array, offset: number): Result<{ value: number; next: number }, SolanaTxParseError> {
  let value = 0;
  for (let i = 0; i < 3; i++) {
    const b = bytes[offset + i];
    if (b === undefined) return Err({ kind: 'malformed', reason: 'truncated compact-u16' });
    value |= (b & 0x7f) << (7 * i);
    if ((b & 0x80) === 0) return Ok({ value, next: offset + i + 1 });
  }
  return Err({ kind: 'malformed', reason: 'compact-u16 longer than 3 bytes' });
}

// ── Parsing ──────────────────────────────────────────────────────────

export function parseSolanaTransaction(bytes: Uint8Array): Result<ParsedSolanaTransaction, SolanaTxParseError> {
  const count = readCompactU16(bytes, 0);
  if (!count.ok) return count;
  const numSignatures = count.value.value;
  const signaturesOffset = count.value.next;
  const messageOffset = signaturesOffset + numSignatures * SIGNATURE_BYTES;
  if (numSignatures === 0) return Err({ kind: 'malformed', reason: 'no signature slots' });
  if (bytes.length < messageOffset + 3) return Err({ kind: 'malformed', reason: 'truncated signatures' });

  const signatures: Uint8Array[] = [];
  for (let i = 0; i < numSignatures; i++) {
    const start = signaturesOffset + i * SIGNATURE_BYTES;
    signatures.push(bytes.slice(start, start + SIGNATURE_BYTES));
  }
  const message = bytes.slice(messageOffset);

  let cursor = 0;
  let version: 'legacy' | 0 = 'legacy';
  const first = message[0] ?? 0;
  if ((first & 0x80) !== 0) {
    const v = first & 0x7f;
    if (v !== 0) return Err({ kind: 'malformed', reason: `unsupported message version ${v}` });
    version = 0;
    cursor = 1;
  }
  const numRequiredSignatures = message[cursor];
  const numReadonlySigned = message[cursor + 1];
  const numReadonlyUnsigned = message[cursor + 2];
  if (numRequiredSignatures === undefined || numReadonlySigned === undefined || numReadonlyUnsigned === undefined) {
    return Err({ kind: 'malformed', reason: 'truncated header' });
  }
  if (numRequiredSignatures === 0) return Err({ kind: 'malformed', reason: 'no required signatures' });
  if (numRequiredSignatures !== numSignatures) {
    return Err({ kind: 'malformed', reason: `signature slots (${numSignatures}) do not match required signatures (${numRequiredSignatures})` });
  }
  cursor += 3;

  const keyCount = readCompactU16(message, cursor);
  if (!keyCount.ok) return keyCount;
  const numKeys = keyCount.value.value;
  cursor = keyCount.value.next;
  if (numKeys < numRequiredSignatures) return Err({ kind: 'malformed', reason: 'fewer keys than required signers' });
  if (message.length < cursor + numKeys * PUBKEY_BYTES + BLOCKHASH_BYTES) {
    return Err({ kind: 'malformed', reason: 'truncated account keys' });
  }
  const staticAccountKeys: Uint8Array[] = [];
  for (let i = 0; i < numKeys; i++) {
    const start = cursor + i * PUBKEY_BYTES;
    staticAccountKeys.push(message.slice(start, start + PUBKEY_BYTES));
  }
  cursor += numKeys * PUBKEY_BYTES + BLOCKHASH_BYTES;

  const instructionCount = readCompactU16(message, cursor);
  if (!instructionCount.ok) return instructionCount;

  return Ok({
    version,
    numRequiredSignatures,
    signatures,
    signaturesOffset,
    message,
    staticAccountKeys,
    numInstructions: instructionCount.value.value,
  });
}
