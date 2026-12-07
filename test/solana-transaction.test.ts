import { describe, expect, it } from 'vitest';
import { parseSolanaTransaction } from '../src/solana-transaction.js';

// ── Fixture builder ──────────────────────────────────────────────────

function key(fill: number): Uint8Array {
  return new Uint8Array(32).fill(fill);
}

function compactU16(n: number): number[] {
  const out: number[] = [];
  let rem = n;
  for (;;) {
    const b = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) { out.push(b); return out; }
    out.push(b | 0x80);
  }
}

interface TxSpec {
  readonly version: 'legacy' | 0;
  readonly numRequired: number;
  readonly keys: readonly Uint8Array[];
  readonly numInstructions: number;
}

/** [compact numSigs][zeroed slots][message]; each instruction is program 0, one account, 2 data bytes. */
function buildTx(spec: TxSpec): Uint8Array {
  const message: number[] = [];
  if (spec.version === 0) message.push(0x80);
  message.push(spec.numRequired, 0, 1);
  message.push(...compactU16(spec.keys.length));
  for (const k of spec.keys) message.push(...k);
  message.push(...new Array<number>(32).fill(9)); // blockhash
  message.push(...compactU16(spec.numInstructions));
  for (let i = 0; i < spec.numInstructions; i++) message.push(0, ...compactU16(1), 1, ...compactU16(2), 0xaa, 0xbb);
  if (spec.version === 0) message.push(...compactU16(0)); // no address table lookups
  const sigs = new Array<number>(spec.numRequired * 64).fill(0);
  return new Uint8Array([...compactU16(spec.numRequired), ...sigs, ...message]);
}

const WALLET = key(7);
const DAPP = key(3);
const PROGRAM = key(1);

describe('parseSolanaTransaction', () => {
  it('parses a legacy transaction', () => {
    const r = parseSolanaTransaction(buildTx({ version: 'legacy', numRequired: 1, keys: [WALLET, PROGRAM], numInstructions: 2 }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.version).toBe('legacy');
    expect(r.value.numRequiredSignatures).toBe(1);
    expect(r.value.signatures).toHaveLength(1);
    expect(r.value.staticAccountKeys).toHaveLength(2);
    expect(r.value.numInstructions).toBe(2);
    expect(r.value.message[0]).toBe(1);
  });

  it('parses a v0 transaction and keeps the version prefix in the signed message', () => {
    const r = parseSolanaTransaction(buildTx({ version: 0, numRequired: 2, keys: [DAPP, WALLET, PROGRAM], numInstructions: 1 }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.version).toBe(0);
    expect(r.value.message[0]).toBe(0x80);
    expect(r.value.numRequiredSignatures).toBe(2);
  });

  it('rejects malformed input', () => {
    expect(parseSolanaTransaction(new Uint8Array()).ok).toBe(false);
    expect(parseSolanaTransaction(new Uint8Array([0])).ok).toBe(false);
    const truncated = buildTx({ version: 'legacy', numRequired: 1, keys: [WALLET, PROGRAM], numInstructions: 1 }).slice(0, 90);
    expect(parseSolanaTransaction(truncated).ok).toBe(false);
    // one signature slot, but the header requires two
    const mismatch = buildTx({ version: 'legacy', numRequired: 2, keys: [DAPP, WALLET], numInstructions: 1 });
    const oneSlot = new Uint8Array([1, ...mismatch.slice(1, 65), ...mismatch.slice(129)]);
    const r = parseSolanaTransaction(oneSlot);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.reason).toContain('do not match');
    // unsupported version
    const v1 = buildTx({ version: 0, numRequired: 1, keys: [WALLET], numInstructions: 0 });
    v1[65] = 0x81;
    expect(parseSolanaTransaction(v1).ok).toBe(false);
  });
});
