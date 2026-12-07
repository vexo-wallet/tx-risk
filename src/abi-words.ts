/**
 * A call's ABI arguments, read the way the contract reads them: the 32-byte words after its 4-byte selector. Calldata
 * reaching here was read by `readDappTransaction` (0x-hex of whole bytes).
 */

import { ethers } from 'ethers'

const WORD_HEX = 64
/** "0x" + 8 hex characters. */
const SELECTOR_END = 10
const ADDRESS_MASK = (1n << 160n) - 1n

/** The 4-byte selector as `0x` + 8 lowercase hex characters; null when the calldata is shorter. */
export function selectorOf(data: string): string | null {
  return /^0x[0-9a-fA-F]{8}/.test(data) ? data.slice(0, SELECTOR_END).toLowerCase() : null
}

/** The first `count` argument words as numbers; null when the calldata stops short. */
export function argumentWords(data: string, count: number): readonly bigint[] | null {
  const words: bigint[] = []
  for (let i = 0; i < count; i++) {
    const start = SELECTOR_END + i * WORD_HEX
    const hex = data.slice(start, start + WORD_HEX)
    if (!/^[0-9a-fA-F]{64}$/.test(hex)) return null
    words.push(BigInt(`0x${hex}`))
  }
  return words
}

/** An address argument — its low 20 bytes, as a token reading it uses them — checksummed. */
export function wordAddress(word: bigint): string {
  return ethers.getAddress(`0x${(word & ADDRESS_MASK).toString(16).padStart(40, '0')}`)
}
