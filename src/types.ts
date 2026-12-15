export type NavSection =
  | 'portfolio'
  | 'trade'
  | 'staking'
  | 'strategies'
  | 'activity'
  | 'admin';

export type ChainId = 'eth' | 'bsc' | 'sol' | 'matic' | 'arb' | 'base' | 'btc' | 'avax';

export type ExchangeName = 'Binance' | 'Bybit' | 'MEXC';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'trader' | 'viewer';
  canTrade: boolean;
  canStake: boolean;
  canAutomate: boolean;
  isSuspended: boolean;
  biometricEnabled: boolean;
  backupVerified: boolean;
  totalVolumeUsd: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SystemConfig {
  takerFeeBps: number;
  makerFeeBps: number;
  stakingFeeBps: number;
  gasOptimizationEnabled: boolean;
  maxDailyWithdrawalUsd: number;
  maintenanceMode: boolean;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface ChainWallet {
  id: string;
  ownerId: string;
  chainId: ChainId;
  chainName: string;
  symbol: string;
  address: string;
  derivationPath: string;
  balance: number;
  stakedAmount: number;
  pendingRewards: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExchangeLink {
  id: string;
  ownerId: string;
  exchange: ExchangeName;
  label: string;
  apiKeyMasked: string;
  mode: 'live' | 'testnet';
  status: 'connected' | 'revoked';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TransactionRecord {
  id: string;
  ownerId: string;
  ownerEmail: string;
  type: 'swap' | 'exchange_order' | 'stake' | 'unstake' | 'claim_reward' | 'transfer' | 'strategy_exec';
  venue: string;
  asset: string;
  side: 'buy' | 'sell' | 'send' | 'receive' | 'stake' | 'unstake';
  amount: number;
  priceUsd: number;
  notionalUsd: number;
  feeUsd: number;
  gasSavedUsd: number;
  executionMs: number;
  status: 'completed' | 'pending' | 'failed';
  txHash: string;
  createdAt?: unknown;
}

export interface TradingStrategy {
  id: string;
  ownerId: string;
  name: string;
  kind: 'dca' | 'grid' | 'rsi_mean_reversion' | 'trailing_stop';
  exchange: ExchangeName;
  pair: string;
  allocationUsd: number;
  targetParam: string;
  status: 'active' | 'paused' | 'completed';
  totalTrades: number;
  realizedPnlUsd: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PriceAlert {
  id: string;
  ownerId: string;
  symbol: string;
  condition: 'above' | 'below';
  targetPrice: number;
  status: 'active' | 'triggered' | 'dismissed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActivityLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  category: 'auth' | 'vault' | 'trade' | 'staking' | 'strategy' | 'alert' | 'admin';
  detail: string;
  createdAt?: unknown;
}

export interface MarketTicker {
  symbol: string;
  base: string;
  name: string;
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24hUsd: number;
  venues: {
    Binance: number;
    Bybit: number;
    MEXC: number;
  };
  updatedAt: number;
}

export interface ChainGasInfo {
  chainId: ChainId;
  name: string;
  symbol: string;
  standardGwei: number;
  optimizedGwei: number;
  estimatedFeeUsd: number;
  optimizedFeeUsd: number;
  savingsPct: number;
  congestion: 'Low' | 'Moderate' | 'Elevated';
  blockTimeSec: number;
  recommendedWindow: string;
}
