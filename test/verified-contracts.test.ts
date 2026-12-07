import { describe, expect, it } from 'vitest'
import { ethers } from 'ethers'
import { isInternalContract, isPermit2Contract, VERIFIED_CONTRACTS, VERIFIED_ROLES, verifiedServiceOf } from '../src/verified-contracts.js'
import { EVM_CHAIN_IDS, INTERNAL_CONTRACT, MAINNET_CHAIN_IDS, REGISTRY } from './fixtures/registry.js'

const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3'
const MAINNETS = MAINNET_CHAIN_IDS
const CHAIN_IDS = new Set<number>(EVM_CHAIN_IDS)

describe('VERIFIED_CONTRACTS', () => {
  it('holds checksummed, unique entries on the wallet EVM chains, with short printable names and known roles', () => {
    const keys = new Set<string>()
    for (const c of VERIFIED_CONTRACTS) {
      expect(c.address).toBe(ethers.getAddress(c.address))
      expect(CHAIN_IDS.has(c.chainId)).toBe(true)
      expect(c.service.length).toBeLessThanOrEqual(24)
      expect(c.service).toMatch(/^[\x20-\x7e]+$/)
      expect(VERIFIED_ROLES).toContain(c.role)
      const key = `${c.chainId}:${c.address.toLowerCase()}`
      expect(keys.has(key)).toBe(false)
      keys.add(key)
    }
  })

  it("never lists one of the wallet's own contracts", () => {
    for (const c of VERIFIED_CONTRACTS) expect(isInternalContract(REGISTRY, c.address)).toBe(false)
  })

  it('has Permit2 on every mainnet', () => {
    expect(MAINNETS).toHaveLength(7)
    for (const chainId of MAINNETS) expect(isPermit2Contract(chainId, PERMIT2)).toBe(true)
  })
})

describe('lookups', () => {
  it('matches case-insensitively on (chain, address) only', () => {
    expect(verifiedServiceOf(1, PERMIT2.toLowerCase())).toEqual({ service: 'Uniswap Permit2', role: 'permit2' })
    expect(verifiedServiceOf(null, PERMIT2)).toBeNull()
    expect(verifiedServiceOf(999_999, PERMIT2)).toBeNull()
    expect(verifiedServiceOf(1, null)).toBeNull()
    expect(verifiedServiceOf(1, '0x000000000000000000000000000000000000dEaD')).toBeNull()
  })

  it("knows the wallet's own contracts, on any chain, and never verifies them", () => {
    expect(isInternalContract(REGISTRY, INTERNAL_CONTRACT.toLowerCase())).toBe(true)
    expect(verifiedServiceOf(1, INTERNAL_CONTRACT)).toBeNull()
    expect(isInternalContract(REGISTRY, null)).toBe(false)
    expect(isInternalContract(REGISTRY, PERMIT2)).toBe(false)
    expect(isInternalContract({ ...REGISTRY, internalContracts: [''] }, '')).toBe(false)
  })
})
