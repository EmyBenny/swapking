import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { Coins, ArrowUpRight, Sparkles } from 'lucide-react';
import { ChainWallet, MarketTicker, SystemConfig, UserProfile } from '../types';
import { CHAIN_SPECS } from '../lib/vaultCrypto';
import { logActivity, recordTransaction, updateWalletBalances } from '../lib/store';

interface Props {
  user: User;
  profile: UserProfile;
  wallets: ChainWallet[];
  tickers: MarketTicker[];
  systemConfig: SystemConfig | null;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export const StakingView: React.FC<Props> = ({
  user,
  profile,
  wallets,
  tickers,
  systemConfig,
  onNotify,
}) => {
  const [selectedWallet, setSelectedWallet] = useState<ChainWallet | null>(null);
  const [mode, setMode] = useState<'stake' | 'unstake'>('stake');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const priceFor = (sym: string) => tickers.find((t) => t.base === sym)?.price || 0;

  const summary = useMemo(() => {
    let totalStakedUsd = 0;
    let weightedApy = 0;
    let totalPendingUsd = 0;
    for (const w of wallets) {
      const spec = CHAIN_SPECS.find((c) => c.chainId === w.chainId);
      const p = priceFor(w.symbol);
      const sUsd = w.stakedAmount * p;
      totalStakedUsd += sUsd;
      totalPendingUsd += w.pendingRewards * p;
      weightedApy += sUsd * (spec?.stakingApy || 0);
    }
    const avgApy = totalStakedUsd > 0 ? weightedApy / totalStakedUsd : 0;
    const estAnnualUsd = totalStakedUsd * (avgApy / 100);
    return { totalStakedUsd, avgApy, totalPendingUsd, estAnnualUsd };
  }, [wallets, tickers]);

  const handleStakeAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWallet) return;
    if (profile.isSuspended || !profile.canStake) {
      onNotify('Staking is restricted on your account by administrator policy.', 'err');
      return;
    }

    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify('Enter a positive amount.', 'warn');
      return;
    }
    if (mode === 'stake' && amt > selectedWallet.balance) {
      onNotify('Insufficient liquid balance for staking.', 'warn');
      return;
    }
    if (mode === 'unstake' && amt > selectedWallet.stakedAmount) {
      onNotify('Amount exceeds currently staked position.', 'warn');
      return;
    }

    setBusy(true);
    try {
      const spec = CHAIN_SPECS.find((c) => c.chainId === selectedWallet.chainId);
      const p = priceFor(selectedWallet.symbol);
      const nextBalance =
        mode === 'stake'
          ? Number((selectedWallet.balance - amt).toFixed(8))
          : Number((selectedWallet.balance + amt).toFixed(8));
      const nextStaked =
        mode === 'stake'
          ? Number((selectedWallet.stakedAmount + amt).toFixed(8))
          : Number((selectedWallet.stakedAmount - amt).toFixed(8));
      const rewardAccrual =
        mode === 'stake'
          ? Number((selectedWallet.pendingRewards + amt * ((spec?.stakingApy || 4) / 100 / 365) * 7).toFixed(8))
          : selectedWallet.pendingRewards;

      await updateWalletBalances(selectedWallet.id, {
        balance: nextBalance,
        stakedAmount: nextStaked,
        pendingRewards: rewardAccrual,
      });

      const feeBps = systemConfig?.stakingFeeBps ?? 250;
      const notional = Number((amt * p).toFixed(2));
      await recordTransaction(user, {
        type: mode,
        venue: selectedWallet.chainName,
        asset: selectedWallet.symbol,
        side: mode,
        amount: amt,
        priceUsd: p,
        notionalUsd: notional,
        feeUsd: Number(((notional * 0.0005 * feeBps) / 10000).toFixed(4)),
        gasSavedUsd: 0.45,
        executionMs: 22,
        status: 'completed',
        txHash: `STK-${selectedWallet.chainId.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`,
      });

      await logActivity(
        user,
        `${mode === 'stake' ? 'Staked' : 'Unstaked'} ${amt} ${selectedWallet.symbol}`,
        'staking',
        `${selectedWallet.chainName} validator delegation (${spec?.stakingApy || 4}% APY)`
      );

      onNotify(
        `${mode === 'stake' ? 'Staked' : 'Unstaked'} ${amt} ${selectedWallet.symbol} on ${selectedWallet.chainName}.`,
        'ok'
      );
      setSelectedWallet(null);
      setAmount('');
    } finally {
      setBusy(false);
    }
  };

  const handleClaim = async (w: ChainWallet) => {
    if (w.pendingRewards <= 0) return;
    setBusy(true);
    try {
      const p = priceFor(w.symbol);
      const claimed = w.pendingRewards;
      await updateWalletBalances(w.id, {
        balance: Number((w.balance + claimed).toFixed(8)),
        pendingRewards: 0,
      });
      await recordTransaction(user, {
        type: 'claim_reward',
        venue: w.chainName,
        asset: w.symbol,
        side: 'receive',
        amount: claimed,
        priceUsd: p,
        notionalUsd: Number((claimed * p).toFixed(2)),
        feeUsd: 0,
        gasSavedUsd: 0.15,
        executionMs: 14,
        status: 'completed',
        txHash: `CLM-${w.chainId.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`,
      });
      await logActivity(user, `Claimed ${claimed} ${w.symbol} rewards`, 'staking', w.chainName);
      onNotify(`Claimed ${claimed} ${w.symbol} into your liquid wallet.`, 'ok');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Total Staked Value</p>
          <p className="font-mono text-2xl font-semibold text-slate-50 mt-1.5 tabular-nums">
            ${summary.totalStakedUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Weighted Portfolio APY</p>
          <p className="font-mono text-2xl font-semibold text-emerald-400 mt-1.5 tabular-nums">
            {summary.avgApy.toFixed(2)}%
          </p>
        </div>

        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Projected Annual Yield</p>
          <p className="font-mono text-2xl font-semibold text-amber-400 mt-1.5 tabular-nums">
            ${summary.estAnnualUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      <section className="bg-[#12161E] border border-white/[0.08] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Coins className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">Multi-Chain Staking Pools</h2>
              <p className="text-xs text-slate-400">
                Non-custodial validator delegation · Staking service fee: {((systemConfig?.stakingFeeBps ?? 250) / 100).toFixed(2)}% of yield
              </p>
            </div>
          </div>
        </div>

        {wallets.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            Initialize your multi-chain wallet in Portfolio & Vault first to delegate staking positions.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 p-6">
            {wallets.map((w) => {
              const spec = CHAIN_SPECS.find((c) => c.chainId === w.chainId);
              const p = priceFor(w.symbol);
              return (
                <div
                  key={w.id}
                  className="bg-[#0B0D11] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between space-y-4"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-display text-sm font-semibold text-slate-100">{w.chainName}</span>
                      <span className="font-mono text-xs font-semibold text-emerald-400">
                        {spec?.stakingApy ?? 4.0}% APY
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Lockup: {spec?.lockDays === 0 ? 'Liquid (0d)' : `${spec?.lockDays} days`} · Min {spec?.minStake} {w.symbol}
                    </p>
                  </div>

                  <div className="space-y-1.5 text-xs border-t border-white/[0.06] pt-3 font-mono tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Available</span>
                      <span className="text-slate-200">{w.balance.toFixed(4)} {w.symbol}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Staked</span>
                      <span className="text-slate-100">
                        {w.stakedAmount.toFixed(4)} {w.symbol} (${(w.stakedAmount * p).toFixed(2)})
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Rewards</span>
                      <span className="text-amber-400">{w.pendingRewards.toFixed(5)} {w.symbol}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => {
                        setSelectedWallet(w);
                        setMode('stake');
                        setAmount('');
                      }}
                      className="flex-1 py-2 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer inline-flex items-center justify-center gap-1"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      Stake
                    </button>
                    <button
                      onClick={() => {
                        setSelectedWallet(w);
                        setMode('unstake');
                        setAmount('');
                      }}
                      disabled={w.stakedAmount <= 0}
                      className="px-3 py-2 text-xs font-medium text-slate-300 border border-white/10 rounded-lg hover:bg-white/5 disabled:opacity-40 cursor-pointer"
                    >
                      Unstake
                    </button>
                    {w.pendingRewards > 0 && (
                      <button
                        onClick={() => handleClaim(w)}
                        disabled={busy}
                        title="Claim pending rewards"
                        className="p-2 text-emerald-400 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/10 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {selectedWallet && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleStakeAction}
            className="max-w-md w-full bg-[#12161E] border border-white/10 rounded-xl p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-slate-100">
              {mode === 'stake' ? `Stake ${selectedWallet.symbol}` : `Unstake ${selectedWallet.symbol}`} · {selectedWallet.chainName}
            </h3>
            <div>
              <div className="flex justify-between text-xs text-slate-400 mb-1">
                <span>Amount</span>
                <button
                  type="button"
                  onClick={() =>
                    setAmount(String(mode === 'stake' ? selectedWallet.balance : selectedWallet.stakedAmount))
                  }
                  className="text-amber-400 hover:underline cursor-pointer"
                >
                  Max: {mode === 'stake' ? selectedWallet.balance : selectedWallet.stakedAmount}
                </button>
              </div>
              <input
                type="number"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                required
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSelectedWallet(null)}
                className="px-4 py-2 text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
              >
                {busy ? 'Processing...' : mode === 'stake' ? 'Confirm Stake' : 'Confirm Unstake'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
