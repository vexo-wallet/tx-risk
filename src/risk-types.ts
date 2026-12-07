/**
 * The risk of a dApp request — the level the approval screens draw it at and the words they say it in. The engine
 * decides both; every screen draws them verbatim, so no two screens can differ.
 */

export const RISK_LEVELS = ['info', 'caution', 'critical'] as const
export type RiskLevel = (typeof RISK_LEVELS)[number]

export const RISK_CODES = [
  'unverified_grant',
  'verified_unlimited_grant',
  'verified_bounded_grant',
  'revocation',
  'unverified_nft_operator',
  'verified_nft_operator',
  'internal_contract',
  'permit2_not_official',
  'unbound_grant',
  'unreadable_permit',
  'unverified_authorization_transfer',
  'verified_authorization_transfer',
  'authorization_to_pass_through',
  'unverified_operator',
  'verified_operator',
  'order_gives_for_nothing',
  'order_gives_for_dust',
  'order_underpaid',
  'order_pays_unknown_tokens',
  'order_pays_someone_else',
  'order_pays_own_account',
  'order_unvalued',
  'order_terms_unread',
  'order_partner_fee',
  'value_to_unknown_contract',
  'unknown_function',
  'unknown_signature',
  'safe_delegatecall',
  'safe_owner_change',
  'safe_refund',
  'call_transfer',
  'unreadable_batch',
  'bridge_update',
  'suspicious_origin',
  'unassessed',
  'solana_owner_change',
  'solana_close_authority_change',
  'solana_other_authority_change',
  'solana_delegate',
  'solana_assign',
  'solana_stake_authority',
  'solana_transfer',
  'solana_close_account',
] as const
export type RiskCode = (typeof RISK_CODES)[number]

export type RiskFinding = Readonly<{
  code: RiskCode
  level: RiskLevel
  /** One sentence: the panel's title when this finding leads. */
  headline: string
  /** What is granted, to whom, over what, how much, until when, what can be lost. */
  body: readonly string[]
  /** The critical confirm box's sentence; null below critical. */
  confirm: string | null
  /** The desktop OS dialog's risk line (printable ASCII, at most 53 characters); null for info. */
  dialogLine: string | null
}>

/** The verified contract a transaction is sent to, for the "To" line. */
export type RiskCounterparty = Readonly<{ address: string; service: string }>

export type RiskAssessment = Readonly<{
  level: RiskLevel
  /** Most severe first, stable within a level: the first one leads the panel. */
  findings: readonly RiskFinding[]
  counterparty: RiskCounterparty | null
}>

/**
 * What the screen knows of the site asking: a fuzzy hit on the app's phishing list the user chose to go past
 * (`matched` is the listed site, from the app's own list), or WalletConnect Verify's INVALID.
 */
export type OriginFlag = Readonly<{ kind: 'looks_like'; matched: string }> | Readonly<{ kind: 'verify_invalid' }>

/** How long a critical request's Approve waits with its panel on screen. */
export const CRITICAL_CONFIRM_DELAY_MS = 5_000

export const NO_RISK: RiskAssessment = { level: 'info', findings: [], counterparty: null }

const RANK: Readonly<Record<RiskLevel, number>> = { info: 0, caution: 1, critical: 2 }

export function maxLevel(levels: readonly RiskLevel[]): RiskLevel {
  return levels.reduce<RiskLevel>((top, level) => (RANK[level] > RANK[top] ? level : top), 'info')
}

/** One level up; critical stays. */
export function raiseLevel(level: RiskLevel): RiskLevel {
  switch (level) {
    case 'info':
      return 'caution'
    case 'caution':
    case 'critical':
      return 'critical'
    default:
      return unreachable(level)
  }
}

/** The findings most severe first (stable within a level), the level their maximum. */
export function assessmentOf(findings: readonly RiskFinding[], counterparty: RiskCounterparty | null): RiskAssessment {
  const sorted = findings
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => RANK[b.finding.level] - RANK[a.finding.level] || a.index - b.index)
    .map(({ finding }) => finding)
  return { level: maxLevel(sorted.map((f) => f.level)), findings: sorted, counterparty }
}

/** The words a level is said in at the head of a headline or a dialog line; none for info. */
export function levelWord(level: RiskLevel): 'HIGH RISK' | 'CAUTION' | null {
  return level === 'critical' ? 'HIGH RISK' : level === 'caution' ? 'CAUTION' : null
}

export function unreachable(x: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(x)}`)
}
