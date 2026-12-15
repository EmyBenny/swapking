import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ShieldCheck, ArrowRight, KeyRound, Zap, Layers } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

export const AuthGate: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete authentication.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0D11] text-slate-100 flex flex-col justify-between px-6 py-10">
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between gap-8 border-b border-white/[0.08] pb-5">
        <span className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
          BlackChair
        </span>
        <span className="text-xs text-slate-400">Non-Custodial Vault & Execution Terminal</span>
      </header>

      <main className="max-w-5xl w-full mx-auto my-auto py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-xs font-medium tracking-wide text-amber-400">
            Multi-Chain Self-Custody · Exchange Routing · Automated Yield
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-50 leading-[1.12] [text-wrap:balance]">
            One calm workspace for your keys, chains, and exchange trades.
          </h1>
          <p className="text-base text-slate-400 leading-relaxed max-w-xl">
            Manage an encrypted 12-word recovery vault with biometric passkey protection, track assets across eight blockchains, and route fast spot orders to Bybit, Binance, and MEXC with live gas optimization.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-4">
            <button
              onClick={handleSignIn}
              disabled={loading}
              className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{loading ? 'Verifying session...' : 'Sign in with Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <p className="text-sm text-rose-400 bg-rose-500/10 border border-rose-500/20 px-4 py-2.5 rounded-lg max-w-xl">
              {error}
            </p>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#12161E] border border-white/[0.08] rounded-xl p-6 space-y-5">
          <div className="flex items-start gap-3.5 pb-4 border-b border-white/[0.06]">
            <KeyRound className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Client-Side 12-Word Vault</h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                AES-256-GCM encrypted in your browser with WebAuthn biometric verification. Private keys never leave your device.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 pb-4 border-b border-white/[0.06]">
            <Zap className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Direct Exchange Execution</h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Connect Bybit, Binance, and MEXC API keys with HMAC-SHA256 signing, live orderbooks, and real-time price alerts.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5">
            <Layers className="w-5 h-5 text-slate-300 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Multi-Chain Staking & Controls</h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Track ETH, BTC, SOL, BNB, ARB, Base, Polygon, and Avalanche alongside staking yields and role-based admin oversight.
              </p>
            </div>
          </div>

          <div className="pt-2 flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Zero-trust Firestore rules · Real-time WebSocket feed</span>
          </div>
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto border-t border-white/[0.06] pt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
        <span>BlackChair Security Architecture</span>
        <span>Self-custodial keys remain encrypted locally on your device</span>
      </footer>
    </div>
  );
};
