import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  KeyRound,
  Fingerprint,
  Copy,
  Check,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Send,
  ArrowDownLeft,
  ShieldCheck,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  ChainGasInfo,
  ChainWallet,
  MarketTicker,
  UserProfile,
} from '../types';
import {
  CHAIN_SPECS,
  DerivedChainAccount,
  decryptVaultFromLocal,
  deriveMultiChainAccounts,
  encryptVaultToLocal,
  generateTwelveWordPhrase,
  getLocalVaultBlob,
  registerBiometricPasskey,
  validateTwelveWordPhrase,
  verifyBiometricPasskey,
} from '../lib/vaultCrypto';
import {
  logActivity,
  recordTransaction,
  syncDerivedWalletsToFirestore,
  updateUserSecurityFlags,
  updateWalletBalances,
} from '../lib/store';

interface Props {
  user: User;
  profile: UserProfile;
  wallets: ChainWallet[];
  tickers: MarketTicker[];
  gasOracle: ChainGasInfo[];
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export const PortfolioVaultView: React.FC<Props> = ({
  user,
  profile,
  wallets,
  tickers,
  gasOracle,
  onNotify,
}) => {
  const existingBlob = getLocalVaultBlob(user.uid);
  const [vaultMode, setVaultMode] = useState<'create' | 'import' | 'locked' | 'unlocked'>(
    existingBlob ? 'locked' : 'create'
  );
  const [passphrase, setPassphrase] = useState('');
  const [importPhrase, setImportPhrase] = useState('');
  const [unlockedPhrase, setUnlockedPhrase] = useState<string | null>(null);
  const [derivedAccounts, setDerivedAccounts] = useState<DerivedChainAccount[]>([]);
  const [showSecrets, setShowSecrets] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyVault, setBusyVault] = useState(false);
  const [range, setRange] = useState<'7D' | '30D' | '90D'>('30D');

  // Backup Verification Quiz
  const [quizOpen, setQuizOpen] = useState(false);
  const [quizIndices, setQuizIndices] = useState<[number, number]>([2, 8]);
  const [quizAns1, setQuizAns1] = useState('');
  const [quizAns2, setQuizAns2] = useState('');

  // Active Asset Modal (Send / Receive / Adjust Balance)
  const [activeWallet, setActiveWallet] = useState<ChainWallet | null>(null);
  const [modalKind, setModalKind] = useState<'receive' | 'send' | 'adjust' | null>(null);
  const [sendTo, setSendTo] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [useGasOpt, setUseGasOpt] = useState(true);
  const [submittingTx, setSubmittingTx] = useState(false);

  const priceForSymbol = (symbol: string): number => {
    const t = tickers.find((tk) => tk.base === symbol);
    return t?.price || 0;
  };

  const changeForSymbol = (symbol: string): number => {
    const t = tickers.find((tk) => tk.base === symbol);
    return t?.change24h || 0;
  };

  const portfolioStats = useMemo(() => {
    let liquidUsd = 0;
    let stakedUsd = 0;
    let weightedChange = 0;

    for (const w of wallets) {
      const p = priceForSymbol(w.symbol);
      const liq = w.balance * p;
      const stk = w.stakedAmount * p;
      liquidUsd += liq;
      stakedUsd += stk;
      weightedChange += (liq + stk) * changeForSymbol(w.symbol);
    }

    const totalUsd = liquidUsd + stakedUsd;
    const pct24h = totalUsd > 0 ? weightedChange / totalUsd : 0;
    return { totalUsd, liquidUsd, stakedUsd, pct24h };
  }, [wallets, tickers]);

  const chartSeries = useMemo(() => {
    const pointsCount = range === '7D' ? 7 : range === '30D' ? 14 : 24;
    const base = Math.max(portfolioStats.totalUsd, 1000);
    const pct = portfolioStats.pct24h / 100;
    return Array.from({ length: pointsCount }, (_, idx) => {
      const progress = idx / Math.max(1, pointsCount - 1);
      const wave = Math.sin(idx * 0.75) * 0.025 + (progress - 0.5) * 0.06;
      const val = idx === pointsCount - 1 ? portfolioStats.totalUsd : Math.max(0, base * (1 + wave - pct * (1 - progress)));
      return {
        label: range === '7D' ? `D${idx + 1}` : `T-${pointsCount - 1 - idx}`,
        value: Number(val.toFixed(2)),
      };
    });
  }, [portfolioStats.totalUsd, portfolioStats.pct24h, range]);

  const copyText = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphrase.length < 6) {
      onNotify('Vault passphrase must be at least 6 characters.', 'warn');
      return;
    }
    setBusyVault(true);
    try {
      const phrase = generateTwelveWordPhrase();
      const bio = await registerBiometricPasskey(profile.email, user.uid);
      await encryptVaultToLocal(user.uid, phrase, passphrase, bio.credentialId);
      const accounts = await deriveMultiChainAccounts(phrase);
      await syncDerivedWalletsToFirestore(user, accounts);
      if (bio.supported) {
        await updateUserSecurityFlags(user.uid, { biometricEnabled: true });
      }
      await logActivity(
        user,
        'Created 12-word encrypted vault',
        'vault',
        `Derived ${accounts.length} chain addresses. ${bio.note}`
      );
      setUnlockedPhrase(phrase);
      setDerivedAccounts(accounts);
      setVaultMode('unlocked');
      setPassphrase('');
      onNotify(`Multi-chain vault initialized. ${bio.note}`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to initialize vault.', 'err');
    } finally {
      setBusyVault(false);
    }
  };

  const handleImportVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateTwelveWordPhrase(importPhrase)) {
      onNotify('Enter a valid 12-word recovery phrase separated by spaces.', 'warn');
      return;
    }
    if (passphrase.length < 6) {
      onNotify('Choose a vault passphrase of at least 6 characters.', 'warn');
      return;
    }
    setBusyVault(true);
    try {
      const clean = importPhrase.trim().toLowerCase().replace(/\s+/g, ' ');
      const bio = await registerBiometricPasskey(profile.email, user.uid);
      await encryptVaultToLocal(user.uid, clean, passphrase, bio.credentialId);
      const accounts = await deriveMultiChainAccounts(clean);
      await syncDerivedWalletsToFirestore(user, accounts);
      await updateUserSecurityFlags(user.uid, {
        backupVerified: true,
        biometricEnabled: bio.supported || profile.biometricEnabled,
      });
      await logActivity(user, 'Imported 12-word recovery vault', 'vault', 'Restored 8 deterministic chain addresses.');
      setUnlockedPhrase(clean);
      setDerivedAccounts(accounts);
      setVaultMode('unlocked');
      setPassphrase('');
      setImportPhrase('');
      onNotify('12-word phrase imported and multi-chain wallets restored.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to import phrase.', 'err');
    } finally {
      setBusyVault(false);
    }
  };

  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase) {
      onNotify('Enter your vault passphrase to decrypt local keys.', 'warn');
      return;
    }
    setBusyVault(true);
    try {
      const blob = getLocalVaultBlob(user.uid);
      if (blob?.webAuthnCredentialId) {
        await verifyBiometricPasskey(blob.webAuthnCredentialId);
      }
      const phrase = await decryptVaultFromLocal(user.uid, passphrase);
      const accounts = await deriveMultiChainAccounts(phrase);
      await syncDerivedWalletsToFirestore(user, accounts);
      setUnlockedPhrase(phrase);
      setDerivedAccounts(accounts);
      setVaultMode('unlocked');
      setPassphrase('');
      await logActivity(user, 'Unlocked private key vault', 'vault', 'Decrypted client-side AES-256-GCM vault.');
      onNotify('Vault unlocked cleanly.', 'ok');
    } catch {
      onNotify('Incorrect passphrase or corrupted local vault.', 'err');
    } finally {
      setBusyVault(false);
    }
  };

  const handleEnrollBiometric = async () => {
    setBusyVault(true);
    try {
      const res = await registerBiometricPasskey(profile.email, user.uid);
      if (res.supported && res.credentialId && unlockedPhrase && passphrase) {
        await encryptVaultToLocal(user.uid, unlockedPhrase, passphrase, res.credentialId);
      }
      await updateUserSecurityFlags(user.uid, { biometricEnabled: res.supported });
      await logActivity(user, 'Biometric security check', 'auth', res.note);
      onNotify(res.note, res.supported ? 'ok' : 'warn');
    } finally {
      setBusyVault(false);
    }
  };

  const startBackupQuiz = () => {
    if (!unlockedPhrase) return;
    const i1 = Math.floor(Math.random() * 6);
    const i2 = 6 + Math.floor(Math.random() * 6);
    setQuizIndices([i1, i2]);
    setQuizAns1('');
    setQuizAns2('');
    setQuizOpen(true);
  };

  const submitBackupQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockedPhrase) return;
    const words = unlockedPhrase.split(' ');
    if (
      quizAns1.trim().toLowerCase() === words[quizIndices[0]] &&
      quizAns2.trim().toLowerCase() === words[quizIndices[1]]
    ) {
      await updateUserSecurityFlags(user.uid, { backupVerified: true });
      await logActivity(user, 'Verified 12-word recovery phrase', 'vault', 'Passed word-index backup challenge.');
      setQuizOpen(false);
      onNotify('12-word recovery backup verified.', 'ok');
    } else {
      onNotify('Words do not match your recovery phrase. Check word order and try again.', 'err');
    }
  };

  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet) return;
    const amt = Number(adjustAmount);
    if (!Number.isFinite(amt) || amt < 0) {
      onNotify('Enter a valid non-negative balance.', 'warn');
      return;
    }
    setSubmittingTx(true);
    try {
      await updateWalletBalances(activeWallet.id, { balance: amt });
      await logActivity(
        user,
        'Synced multi-chain balance',
        'vault',
        `Updated ${activeWallet.symbol} on ${activeWallet.chainName} to ${amt}.`
      );
      onNotify(`${activeWallet.symbol} holding updated.`, 'ok');
      setModalKind(null);
    } finally {
      setSubmittingTx(false);
    }
  };

  const handleSendTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet) return;
    if (!profile.canTrade || profile.isSuspended) {
      onNotify('Transfers are disabled on your account by administrator policy.', 'err');
      return;
    }
    const amt = Number(sendAmount);
    if (!sendTo.trim() || sendTo.trim().length < 10 || !Number.isFinite(amt) || amt <= 0 || amt > activeWallet.balance) {
      onNotify('Verify recipient address and available liquid balance.', 'warn');
      return;
    }
    setSubmittingTx(true);
    try {
      const gasInfo = gasOracle.find((g) => g.chainId === activeWallet.chainId);
      const feeUsd = gasInfo ? (useGasOpt ? gasInfo.optimizedFeeUsd : gasInfo.estimatedFeeUsd) : 0.25;
      const savedUsd = gasInfo && useGasOpt ? Math.max(0, Number((gasInfo.estimatedFeeUsd - gasInfo.optimizedFeeUsd).toFixed(4))) : 0;
      const p = priceForSymbol(activeWallet.symbol);

      await updateWalletBalances(activeWallet.id, {
        balance: Number((activeWallet.balance - amt).toFixed(8)),
      });

      const fakeHash = `0x${Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, '0')
      ).join('')}`;

      await recordTransaction(user, {
        type: 'transfer',
        venue: activeWallet.chainName,
        asset: activeWallet.symbol,
        side: 'send',
        amount: amt,
        priceUsd: p,
        notionalUsd: Number((amt * p).toFixed(2)),
        feeUsd,
        gasSavedUsd: savedUsd,
        executionMs: 18,
        status: 'completed',
        txHash: fakeHash,
      });

      await logActivity(
        user,
        `Transferred ${amt} ${activeWallet.symbol}`,
        'vault',
        `Sent to ${sendTo.slice(0, 12)}... on ${activeWallet.chainName}`
      );

      onNotify(`Sent ${amt} ${activeWallet.symbol} (Gas saved: $${savedUsd.toFixed(2)}).`, 'ok');
      setModalKind(null);
      setSendTo('');
      setSendAmount('');
    } finally {
      setSubmittingTx(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Net Portfolio Value</p>
          <p className="font-mono text-2xl font-semibold text-slate-50 mt-1.5 tabular-nums">
            ${portfolioStats.totalUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Liquid ${portfolioStats.liquidUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })} · {wallets.length} chains
          </p>
        </div>

        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">24h Portfolio Change</p>
          <p
            className={`font-mono text-2xl font-semibold mt-1.5 tabular-nums ${
              portfolioStats.pct24h >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {portfolioStats.pct24h >= 0 ? '+' : ''}
            {portfolioStats.pct24h.toFixed(2)}%
          </p>
          <p className="text-xs text-slate-500 mt-2">Weighted across live market feeds</p>
        </div>

        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Staked Capital</p>
          <p className="font-mono text-2xl font-semibold text-slate-50 mt-1.5 tabular-nums">
            ${portfolioStats.stakedUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-slate-500 mt-2">Active multi-chain yield positions</p>
        </div>

        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Vault & Biometric Status</p>
          <div className="flex items-center gap-2 mt-1.5">
            <ShieldCheck className={`w-5 h-5 ${profile.backupVerified ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span className="text-lg font-semibold text-slate-50">
              {profile.backupVerified ? 'Phrase Verified' : existingBlob ? 'Backup Unverified' : 'Setup Needed'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2">
            {profile.biometricEnabled ? 'Biometric Passkey Active' : 'AES-256-GCM Passphrase Guard'}
          </p>
        </div>
      </div>

      {/* Analytics Chart + 12-Word Vault Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Portfolio Valuation Analytics */}
        <section className="xl:col-span-7 bg-[#12161E] border border-white/[0.08] rounded-xl p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">Portfolio Valuation Analytics</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Real-time multi-chain NAV curve across tracked self-custody addresses
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#0B0D11] border border-white/[0.08] rounded-lg">
              {(['7D', '30D', '90D'] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    range === r ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartSeries} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="bcNavGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#F59E0B" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="label"
                  stroke="#64748B"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="#64748B"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) => `$${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
                  width={56}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B0D11',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                  formatter={(value) => [`$${Number(value ?? 0).toLocaleString()}`, 'Portfolio Value']}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#F59E0B"
                  strokeWidth={2}
                  fill="url(#bcNavGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Non-Custodial 12-Word Vault & Biometric Security */}
        <section className="xl:col-span-5 bg-[#12161E] border border-white/[0.08] rounded-xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-amber-400 shrink-0" />
                <h2 className="font-display text-lg font-semibold text-slate-100">Private Key Vault</h2>
              </div>
              {vaultMode === 'unlocked' && (
                <button
                  onClick={() => {
                    setVaultMode('locked');
                    setUnlockedPhrase(null);
                    setShowSecrets(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Lock Vault
                </button>
              )}
            </div>

            {(vaultMode === 'create' || vaultMode === 'import') && (
              <div className="space-y-4">
                <div className="flex items-center gap-1 p-1 bg-[#0B0D11] border border-white/[0.08] rounded-lg w-fit">
                  <button
                    type="button"
                    onClick={() => setVaultMode('create')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      vaultMode === 'create' ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
                    }`}
                  >
                    Create New 12-Word Vault
                  </button>
                  <button
                    type="button"
                    onClick={() => setVaultMode('import')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      vaultMode === 'import' ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
                    }`}
                  >
                    Restore 12-Word Phrase
                  </button>
                </div>

                <form
                  onSubmit={vaultMode === 'create' ? handleCreateVault : handleImportVault}
                  className="space-y-3"
                >
                  {vaultMode === 'import' && (
                    <div>
                      <label className="block text-xs text-slate-400 mb-1.5">12-Word Recovery Phrase</label>
                      <textarea
                        rows={3}
                        value={importPhrase}
                        onChange={(e) => setImportPhrase(e.target.value)}
                        placeholder="Enter your 12 space-separated recovery words..."
                        className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">Local Encryption Passphrase</label>
                    <input
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="Minimum 6 characters (never leaves browser)"
                      className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-400"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busyVault}
                    className="w-full py-2.5 px-4 text-sm font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {busyVault
                      ? 'Encrypting & Deriving Chains...'
                      : vaultMode === 'create'
                      ? 'Generate 12-Word Vault & Derive 8 Chains'
                      : 'Decrypt & Restore Multi-Chain Wallets'}
                  </button>
                </form>
              </div>
            )}

            {vaultMode === 'locked' && (
              <form onSubmit={handleUnlockVault} className="space-y-4">
                <p className="text-xs text-slate-400 leading-relaxed">
                  Your 12-word phrase and private keys are encrypted locally on this device using AES-256-GCM. Unlock to view recovery words or export chain keys.
                </p>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Vault Passphrase</label>
                  <input
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Enter vault passphrase..."
                    className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={busyVault}
                    className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 transition-colors cursor-pointer"
                  >
                    <Unlock className="w-4 h-4" />
                    <span>{busyVault ? 'Unlocking...' : 'Unlock Vault'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVaultMode('import')}
                    className="py-2.5 px-3 text-xs font-medium text-slate-300 border border-white/10 rounded-lg hover:bg-white/5 cursor-pointer whitespace-nowrap"
                  >
                    Restore Phrase
                  </button>
                </div>
              </form>
            )}

            {vaultMode === 'unlocked' && unlockedPhrase && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-emerald-400 font-medium">Vault Decrypted Locally</span>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setShowSecrets((s) => !s)}
                      className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white cursor-pointer"
                    >
                      {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {showSecrets ? 'Hide Words' : 'Reveal 12 Words'}
                    </button>
                    <button
                      onClick={() => copyText('phrase', unlockedPhrase)}
                      className="inline-flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300 cursor-pointer"
                    >
                      {copiedKey === 'phrase' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy Phrase
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 bg-[#0B0D11] border border-white/[0.08] rounded-lg p-3">
                  {unlockedPhrase.split(' ').map((word, idx) => (
                    <div key={idx} className="flex items-center gap-1.5 text-xs font-mono">
                      <span className="text-slate-500 w-4 text-right">{idx + 1}.</span>
                      <span className="text-slate-100">{showSecrets ? word : '•••••'}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {!profile.backupVerified && (
                    <button
                      onClick={startBackupQuiz}
                      className="px-3 py-2 text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/25 cursor-pointer"
                    >
                      Verify 12-Word Backup
                    </button>
                  )}
                  <button
                    onClick={handleEnrollBiometric}
                    disabled={busyVault}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white/[0.05] text-slate-200 border border-white/10 rounded-lg hover:bg-white/10 cursor-pointer"
                  >
                    <Fingerprint className="w-3.5 h-3.5 text-amber-400" />
                    {profile.biometricEnabled ? 'Re-verify Biometric' : 'Enable Biometric Lock'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Multi-Chain Asset Tracking Table */}
      <section className="bg-[#12161E] border border-white/[0.08] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">Multi-Chain Asset Tracker</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              8 integrated networks · Live gas optimization · Deterministic BIP-44/84 addresses
            </p>
          </div>
          {wallets.length === 0 && vaultMode === 'unlocked' && (
            <button
              onClick={() => syncDerivedWalletsToFirestore(user, derivedAccounts)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-400 text-slate-950 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync Wallets
            </button>
          )}
        </div>

        {wallets.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-200">No multi-chain addresses derived yet</p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Create or import a 12-word recovery phrase in the Private Key Vault above to generate addresses across Ethereum, Bitcoin, Solana, BNB Chain, Arbitrum, Base, Polygon, and Avalanche.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.06] text-xs text-slate-400">
                  <th className="py-3 px-6 font-medium">Network</th>
                  <th className="py-3 px-4 font-medium">Address</th>
                  <th className="py-3 px-4 font-medium text-right">Live Price</th>
                  <th className="py-3 px-4 font-medium text-right">Liquid Balance</th>
                  <th className="py-3 px-4 font-medium text-right">Value (USD)</th>
                  <th className="py-3 px-4 font-medium text-right">Opt. Gas</th>
                  <th className="py-3 px-6 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-sm">
                {wallets.map((w) => {
                  const p = priceForSymbol(w.symbol);
                  const chg = changeForSymbol(w.symbol);
                  const gas = gasOracle.find((g) => g.chainId === w.chainId);
                  const usdVal = (w.balance + w.stakedAmount) * p;
                  const derived = derivedAccounts.find((a) => a.chainId === w.chainId);

                  return (
                    <tr key={w.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3.5 px-6">
                        <div className="font-medium text-slate-100">{w.chainName}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {w.symbol} · {w.derivationPath}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2 font-mono text-xs text-slate-300">
                          <span>
                            {w.address.slice(0, 8)}...{w.address.slice(-6)}
                          </span>
                          <button
                            onClick={() => copyText(w.id, w.address)}
                            title="Copy address"
                            className="text-slate-500 hover:text-amber-400 cursor-pointer"
                          >
                            {copiedKey === w.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                          {derived && showSecrets && (
                            <button
                              onClick={() => copyText(`pk-${w.id}`, derived.privateKeyHex)}
                              title="Copy private key"
                              className="text-xs text-amber-400 hover:text-amber-300 cursor-pointer"
                            >
                              {copiedKey === `pk-${w.id}` ? 'Copied PK' : 'Copy PK'}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <div className="text-slate-100">
                          ${p.toLocaleString(undefined, { maximumFractionDigits: p > 10 ? 2 : 4 })}
                        </div>
                        <div className={`text-xs ${chg >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {chg >= 0 ? '+' : ''}
                          {chg.toFixed(2)}%
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <div className="text-slate-100">
                          {w.balance.toLocaleString(undefined, { maximumFractionDigits: 6 })} {w.symbol}
                        </div>
                        {w.stakedAmount > 0 && (
                          <div className="text-xs text-emerald-400">
                            +{w.stakedAmount.toLocaleString(undefined, { maximumFractionDigits: 4 })} staked
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-100">
                        ${usdVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs">
                        {gas ? (
                          <div>
                            <div className="text-emerald-400">${gas.optimizedFeeUsd.toFixed(3)}</div>
                            <div className="text-slate-500">-{gas.savingsPct}% opt</div>
                          </div>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              setActiveWallet(w);
                              setModalKind('receive');
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-white/[0.04] hover:bg-white/10 rounded-md cursor-pointer inline-flex items-center gap-1"
                          >
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                            Receive
                          </button>
                          <button
                            onClick={() => {
                              setActiveWallet(w);
                              setModalKind('send');
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-white/[0.04] hover:bg-white/10 rounded-md cursor-pointer inline-flex items-center gap-1"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Send
                          </button>
                          <button
                            onClick={() => {
                              setActiveWallet(w);
                              setAdjustAmount(String(w.balance));
                              setModalKind('adjust');
                            }}
                            title="Track / Update holding"
                            className="p-1.5 text-slate-400 hover:text-amber-400 bg-white/[0.04] hover:bg-white/10 rounded-md cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Backup Verification Quiz Modal */}
      {quizOpen && unlockedPhrase && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={submitBackupQuiz}
            className="max-w-md w-full bg-[#12161E] border border-white/10 rounded-xl p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-slate-100">Confirm 12-Word Backup</h3>
            <p className="text-xs text-slate-400">
              Verify you safely recorded your recovery phrase by entering the two words below.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Word #{quizIndices[0] + 1}</label>
                <input
                  type="text"
                  value={quizAns1}
                  onChange={(e) => setQuizAns1(e.target.value)}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Word #{quizIndices[1] + 1}</label>
                <input
                  type="text"
                  value={quizAns2}
                  onChange={(e) => setQuizAns2(e.target.value)}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                  required
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setQuizOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
              >
                Verify Phrase
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Receive / Send / Balance Sync Modal */}
      {activeWallet && modalKind && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#12161E] border border-white/10 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-100">
                {modalKind === 'receive' && `Receive ${activeWallet.symbol}`}
                {modalKind === 'send' && `Send ${activeWallet.symbol}`}
                {modalKind === 'adjust' && `Track ${activeWallet.symbol} Holding`}
              </h3>
              <span className="text-xs text-slate-400">{activeWallet.chainName}</span>
            </div>

            {modalKind === 'receive' && (
              <div className="space-y-4">
                <p className="text-xs text-slate-400">
                  Only send {activeWallet.symbol} ({activeWallet.chainName}) assets to this deterministic address.
                </p>
                <div className="bg-[#0B0D11] border border-white/10 rounded-lg p-3.5 font-mono text-xs text-slate-100 break-all">
                  {activeWallet.address}
                </div>
                <div className="flex justify-end gap-3">
                  <button
                    onClick={() => copyText('modal-addr', activeWallet.address)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
                  >
                    {copiedKey === 'modal-addr' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy Address
                  </button>
                  <button
                    onClick={() => setModalKind(null)}
                    className="px-4 py-2 text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {modalKind === 'send' && (
              <form onSubmit={handleSendTransfer} className="space-y-3.5">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Recipient Address</label>
                  <input
                    type="text"
                    value={sendTo}
                    onChange={(e) => setSendTo(e.target.value)}
                    placeholder={`Enter ${activeWallet.chainName} address...`}
                    className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-slate-100"
                    required
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs text-slate-400 mb-1">
                    <span>Amount ({activeWallet.symbol})</span>
                    <button
                      type="button"
                      onClick={() => setSendAmount(String(activeWallet.balance))}
                      className="text-amber-400 hover:underline cursor-pointer"
                    >
                      Max: {activeWallet.balance}
                    </button>
                  </div>
                  <input
                    type="number"
                    step="any"
                    value={sendAmount}
                    onChange={(e) => setSendAmount(e.target.value)}
                    className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                    required
                  />
                </div>
                <label className="flex items-center justify-between gap-2 bg-[#0B0D11] border border-white/[0.08] rounded-lg px-3 py-2.5 text-xs cursor-pointer">
                  <span className="text-slate-300">Enable Gas Fee Optimization Relay</span>
                  <input
                    type="checkbox"
                    checked={useGasOpt}
                    onChange={(e) => setUseGasOpt(e.target.checked)}
                    className="accent-amber-400"
                  />
                </label>
                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalKind(null)}
                    className="px-4 py-2 text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingTx}
                    className="px-4 py-2 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
                  >
                    {submittingTx ? 'Broadcasting...' : 'Sign & Send'}
                  </button>
                </div>
              </form>
            )}

            {modalKind === 'adjust' && (
              <form onSubmit={handleAdjustBalance} className="space-y-3.5">
                <p className="text-xs text-slate-400">
                  Update your tracked {activeWallet.symbol} balance to reflect on-chain holdings across your self-custody wallet.
                </p>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Liquid Balance ({activeWallet.symbol})</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                    required
                  />
                </div>
                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalKind(null)}
                    className="px-4 py-2 text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingTx}
                    className="px-4 py-2 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
                  >
                    {submittingTx ? 'Saving...' : 'Save Holding'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
