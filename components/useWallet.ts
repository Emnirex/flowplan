"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { BSC_CHAIN_ID, getProvider, isUserRejection, readBalances, switchToBsc } from "@/lib/wallet";

export type WalletStatus = "idle" | "no-wallet" | "connecting" | "connected" | "error";

export interface WalletState {
  status: WalletStatus;
  address: Address | null;
  chainId: number | null;
  usdt: number | null;
  bnb: number | null;
  balanceError: string | null;
  loadingBalances: boolean;
  message: string | null;
  walletName: string;
}

const SKIP_KEY = "flowplan.walletDisconnected";

/** Read-only wallet: connect, switch chain, read balances. Never sends transactions or signature requests. */
export function useWallet() {
  const [s, setS] = useState<WalletState>({
    status: "idle", address: null, chainId: null, usdt: null, bnb: null,
    balanceError: null, loadingBalances: false, message: null, walletName: "Wallet",
  });
  const addrRef = useRef<Address | null>(null);

  const refreshBalances = useCallback(async (addr?: Address | null) => {
    const a = addr ?? addrRef.current;
    if (!a) return;
    setS((p) => ({ ...p, loadingBalances: true, balanceError: null }));
    try {
      const b = await readBalances(a);
      setS((p) => (p.address === a ? { ...p, usdt: b.usdt, bnb: b.bnb, loadingBalances: false } : p));
    } catch {
      setS((p) => ({ ...p, loadingBalances: false, balanceError: "Couldn't read balances from BSC RPC. Try again." }));
    }
  }, []);

  const applyAccounts = useCallback(
    async (accounts: string[], chainHex?: string) => {
      const p = getProvider();
      const a = (accounts?.[0] as Address | undefined) ?? null;
      addrRef.current = a;
      let chainId: number | null = null;
      try {
        chainId = Number(chainHex ?? ((await p?.request({ method: "eth_chainId" })) as string));
      } catch { /* ignore */ }
      if (!a) {
        setS((prev) => ({ ...prev, status: "idle", address: null, chainId, usdt: null, bnb: null }));
        return;
      }
      setS((prev) => ({ ...prev, status: "connected", address: a, chainId, message: null }));
      refreshBalances(a);
    },
    [refreshBalances],
  );

  // Silent reconnect (eth_accounts never prompts) + event listeners.
  useEffect(() => {
    const p = getProvider();
    if (!p) {
      setS((prev) => ({ ...prev, status: "no-wallet" }));
      return;
    }
    const name = p.isRabby ? "Rabby" : p.isMetaMask ? "MetaMask" : "Wallet";
    setS((prev) => ({ ...prev, walletName: name }));
    if (localStorage.getItem(SKIP_KEY) !== "1") {
      p.request({ method: "eth_accounts" }).then((acc) => applyAccounts(acc as string[])).catch(() => {});
    }
    const onAcc = (acc: string[]) => {
      if (localStorage.getItem(SKIP_KEY) === "1") return;
      applyAccounts(acc);
    };
    const onChain = (hex: string) => setS((prev) => ({ ...prev, chainId: Number(hex) }));
    p.on?.("accountsChanged", onAcc);
    p.on?.("chainChanged", onChain);
    return () => {
      p.removeListener?.("accountsChanged", onAcc);
      p.removeListener?.("chainChanged", onChain);
    };
  }, [applyAccounts]);

  // Refresh balances every 30s while connected.
  useEffect(() => {
    if (s.status !== "connected") return;
    const t = setInterval(() => refreshBalances(), 30_000);
    return () => clearInterval(t);
  }, [s.status, refreshBalances]);

  const connect = useCallback(async () => {
    const p = getProvider();
    if (!p) {
      setS((prev) => ({ ...prev, status: "no-wallet" }));
      return;
    }
    setS((prev) => ({ ...prev, status: "connecting", message: null }));
    try {
      const acc = (await p.request({ method: "eth_requestAccounts" })) as string[];
      localStorage.removeItem(SKIP_KEY);
      await applyAccounts(acc);
      const chain = Number((await p.request({ method: "eth_chainId" })) as string);
      if (chain !== BSC_CHAIN_ID) {
        try {
          await switchToBsc(p);
        } catch (e) {
          setS((prev) => ({ ...prev, message: isUserRejection(e) ? "Chain switch rejected. You're not on BNB Smart Chain." : "Couldn't switch to BNB Smart Chain." }));
        }
      }
    } catch (e) {
      setS((prev) => ({
        ...prev,
        status: prev.address ? "connected" : "error",
        message: isUserRejection(e) ? "Connection request rejected in your wallet." : "Couldn't connect. Unlock your wallet and try again.",
      }));
    }
  }, [applyAccounts]);

  const switchChain = useCallback(async () => {
    const p = getProvider();
    if (!p) return;
    try {
      await switchToBsc(p);
      setS((prev) => ({ ...prev, message: null }));
    } catch (e) {
      setS((prev) => ({ ...prev, message: isUserRejection(e) ? "Chain switch rejected." : "Couldn't switch to BNB Smart Chain." }));
    }
  }, []);

  const disconnect = useCallback(() => {
    localStorage.setItem(SKIP_KEY, "1");
    addrRef.current = null;
    setS((prev) => ({ ...prev, status: "idle", address: null, usdt: null, bnb: null, message: null, balanceError: null }));
  }, []);

  return { ...s, connect, disconnect, switchChain, refreshBalances: () => refreshBalances() };
}
