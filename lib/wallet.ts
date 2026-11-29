/**
 * Read-only wallet helpers. Uses the injected EIP-1193 provider (window.ethereum: Rabby, MetaMask, ...).
 * NO transactions, NO signatures. Only eth_requestAccounts, chain switching, and balance reads.
 */
import { createPublicClient, formatUnits, http, erc20Abi, type Address } from "viem";
import { bsc } from "viem/chains";

export const BSC_CHAIN_ID = 56;
export const BSC_CHAIN_HEX = "0x38";
/** BSC-USD (Binance-Peg USDT). Verified on-chain: symbol "USDT", decimals 18. */
export const USDT_BSC: Address = "0x55d398326f99059fF775485246999027B3197955";
export const USDT_DECIMALS = 18;
export const BSC_RPC = "https://bsc-dataseed.bnbchain.org";

export interface Eip1193 {
  request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
  on?(event: string, cb: (...args: any[]) => void): void;
  removeListener?(event: string, cb: (...args: any[]) => void): void;
  isRabby?: boolean;
  isMetaMask?: boolean;
}

export function getProvider(): Eip1193 | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { ethereum?: Eip1193 }).ethereum) ?? null;
}

export const publicClient = createPublicClient({ chain: bsc, transport: http(BSC_RPC) });

export async function readBalances(address: Address): Promise<{ usdt: number; bnb: number }> {
  const [usdtRaw, bnbRaw] = await Promise.all([
    publicClient.readContract({ address: USDT_BSC, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
    publicClient.getBalance({ address }),
  ]);
  return { usdt: Number(formatUnits(usdtRaw, USDT_DECIMALS)), bnb: Number(formatUnits(bnbRaw, 18)) };
}

export async function switchToBsc(p: Eip1193): Promise<void> {
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: BSC_CHAIN_HEX }] });
  } catch (e) {
    const code = (e as { code?: number })?.code;
    if (code === 4902 || code === -32603) {
      await p.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: BSC_CHAIN_HEX,
            chainName: "BNB Smart Chain",
            nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 },
            rpcUrls: [BSC_RPC],
            blockExplorerUrls: ["https://bscscan.com"],
          },
        ],
      });
      return;
    }
    throw e;
  }
}

export function shortAddr(a: string): string {
  return a.length > 10 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export function isUserRejection(e: unknown): boolean {
  return (e as { code?: number })?.code === 4001;
}
