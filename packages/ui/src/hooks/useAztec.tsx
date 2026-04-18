"use client";

/**
 * useAztec — browser wallet boundary for all account-owned Aztec operations.
 *
 * State lives in a single WalletProvider mounted at the app root so the bank,
 * user, and store pages share one wallet session (no duplicate secure-channel
 * handshakes when opening modals).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import type { ChainInfo } from "@aztec/aztec.js/account";
import { Fr } from "@aztec/aztec.js/fields";
import type { Wallet } from "@aztec/aztec.js/wallet";
import { hashToEmoji } from "@aztec/wallet-sdk/crypto";
import { WalletManager } from "@aztec/wallet-sdk/manager";
import type { WalletProvider as WalletExtensionProvider } from "@aztec/wallet-sdk/manager";
import { deployZKCard, getZKCardContract, parseCard, type CardNoteData } from "@/lib/zkcard";

export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error";

export type AztecRole = "bank" | "user";

export interface IssueCardParams {
  holderAddress: string;
  cardNumberHash: string;
  expiryYear: number;
  expiryMonth: number;
  creditLimit: string;
}

export interface AztecState {
  status: ConnectionStatus;
  address: string | null;
  contractAddress: string | null;
  cards: CardNoteData[];
  isLoading: boolean;
  error: string | null;
  connect: () => Promise<void>;
  deployContract: () => Promise<void>;
  attachContract: (address: string) => Promise<void>;
  issueCard: (params: IssueCardParams) => Promise<void>;
  proveOwnership: (bankId: string) => Promise<string>;
  refreshCards: () => Promise<void>;
}

const APP_ID = "zk-card";
const CONTRACT_ADDRESS_KEY = "zk-card-contract-address";
const LABEL_STORAGE_KEY = "zk-card-labels";
const CHAIN_INFO: ChainInfo = {
  chainId: new Fr(31337),
  version: new Fr(1),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLabelMap(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === "string");
}

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, options);
  const data: unknown = await res.json();
  if (!res.ok) {
    const message =
      isRecord(data) && typeof data.error === "string" ? data.error : `API error ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

async function discoverWalletProvider(): Promise<WalletExtensionProvider> {
  const manager = WalletManager.configure({ extensions: { enabled: true } });
  const discovery = manager.getAvailableWallets({
    chainInfo: CHAIN_INFO,
    appId: APP_ID,
    timeout: 10000,
  });

  try {
    for await (const provider of discovery.wallets) {
      return provider;
    }
  } finally {
    discovery.cancel();
  }

  throw new Error("No Aztec wallet extension found for the local chain.");
}

function readStoredContractAddress(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  return localStorage.getItem(CONTRACT_ADDRESS_KEY);
}

function storeContractAddress(address: string): void {
  if (typeof window === "undefined") {
    return;
  }

  localStorage.setItem(CONTRACT_ADDRESS_KEY, address);
}

function readStoredLabels(): Record<string, string> {
  if (typeof window === "undefined") {
    return {};
  }

  const parsed: unknown = JSON.parse(localStorage.getItem(LABEL_STORAGE_KEY) ?? "{}");
  return isLabelMap(parsed) ? parsed : {};
}

function formatField(value: bigint | string | number): string {
  return "0x" + BigInt(value).toString(16).padStart(64, "0");
}

const AztecContext = createContext<AztecState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ConnectionStatus>("disconnected");
  const [address, setAddress] = useState<string | null>(null);
  const [contractAddress, setContractAddressState] = useState<string | null>(null);
  const [cards, setCards] = useState<CardNoteData[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const walletRef = useRef<Wallet | null>(null);
  const providerRef = useRef<WalletExtensionProvider | null>(null);

  const withLoading = useCallback(async function withLoadingImpl<T>(
    fn: () => Promise<T>,
  ): Promise<T> {
    setIsLoading(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      throw e;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const syncContractAddress = useCallback(async (): Promise<string | null> => {
    const registry = await api<{ status: string; address?: string }>("/api/status");
    const serverAddr = registry.status === "ready" && registry.address ? registry.address : null;
    const addr = serverAddr ?? readStoredContractAddress();

    if (addr) {
      setContractAddressState(addr);
      if (!serverAddr) {
        // Seed the server registry from localStorage so other tabs pick it up.
        await api<{ contractAddress: string }>("/api/deploy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ existingAddress: addr }),
        });
      }
    }

    return addr;
  }, []);

  const requireWallet = useCallback((): {
    wallet: Wallet;
    account: AztecAddress;
  } => {
    const wallet = walletRef.current;
    if (!wallet || !address) {
      throw new Error("Connect and verify an Aztec wallet first.");
    }
    return { wallet, account: AztecAddress.fromString(address) };
  }, [address]);

  const requireContractAddress = useCallback((): string => {
    if (!contractAddress) {
      throw new Error("Deploy or attach a ZKCard contract first.");
    }
    return contractAddress;
  }, [contractAddress]);

  const connect = useCallback(async () => {
    setStatus("connecting");
    try {
      await withLoading(async () => {
        if (providerRef.current) {
          await providerRef.current.disconnect();
        }

        const provider = await discoverWalletProvider();
        const pending = await provider.establishSecureChannel(APP_ID);
        const verificationCode = hashToEmoji(pending.verificationHash);
        const confirmed = window.confirm(
          [
            "Confirm this wallet session code matches your Aztec wallet:",
            "",
            verificationCode,
            "",
            "Continue only if the wallet shows the same code.",
          ].join("\n"),
        );

        if (!confirmed) {
          pending.cancel();
          throw new Error("Wallet session verification was cancelled.");
        }

        const wallet = await pending.confirm();
        const accounts = await wallet.getAccounts();
        const account = accounts[0]?.item;
        if (!account) {
          await provider.disconnect();
          throw new Error("The connected wallet has no Aztec accounts.");
        }

        provider.onDisconnect(() => {
          walletRef.current = null;
          providerRef.current = null;
          setAddress(null);
          setCards([]);
          setStatus("disconnected");
        });

        walletRef.current = wallet;
        providerRef.current = provider;
        setAddress(account.toString());
        await syncContractAddress();
      });
      setStatus("connected");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      setStatus("error");
      throw e;
    }
  }, [syncContractAddress, withLoading]);

  const attachContract = useCallback(
    async (existingAddress: string) => {
      const { contractAddress: addr } = await withLoading(() =>
        api<{ contractAddress: string }>("/api/deploy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ existingAddress }),
        }),
      );
      storeContractAddress(addr);
      setContractAddressState(addr);
    },
    [withLoading],
  );

  const deployContract = useCallback(async () => {
    const { wallet, account } = requireWallet();
    const contract = await withLoading(() => deployZKCard(wallet, account));
    await attachContract(contract.address.toString());
  }, [attachContract, requireWallet, withLoading]);

  const issueCard = useCallback(
    async (params: IssueCardParams) => {
      const { wallet, account } = requireWallet();
      const addr = requireContractAddress();
      await withLoading(async () => {
        const contract = await getZKCardContract(wallet, addr);
        const holder = AztecAddress.fromString(params.holderAddress);
        const issueCardMethod = contract.methods.issue_card;

        if (!issueCardMethod) {
          throw new Error("ZKCard artifact is missing issue_card.");
        }

        await issueCardMethod(
          holder,
          BigInt(params.cardNumberHash),
          params.expiryYear,
          params.expiryMonth,
          BigInt(params.creditLimit),
        ).send({ from: account });
      });
    },
    [requireContractAddress, requireWallet, withLoading],
  );

  const proveOwnership = useCallback(
    async (bankId: string): Promise<string> => {
      const { wallet, account } = requireWallet();
      const addr = requireContractAddress();
      return await withLoading(async () => {
        const contract = await getZKCardContract(wallet, addr);
        const proveCardOwnershipMethod = contract.methods.prove_card_ownership;

        if (!proveCardOwnershipMethod) {
          throw new Error("ZKCard artifact is missing prove_card_ownership.");
        }

        // Submit a real transaction so the proof is verified on-chain, not
        // just simulated locally in the PXE.
        await proveCardOwnershipMethod(BigInt(bankId)).send({ from: account });
        return formatField(bankId);
      });
    },
    [requireContractAddress, requireWallet, withLoading],
  );

  const refreshCards = useCallback(async () => {
    const { wallet, account } = requireWallet();
    const addr = requireContractAddress();
    const fetched = await withLoading(async () => {
      const contract = await getZKCardContract(wallet, addr);
      const getCardsMethod = contract.methods.get_cards;

      if (!getCardsMethod) {
        throw new Error("ZKCard artifact is missing get_cards.");
      }

      const simResult = await getCardsMethod(account, 0).simulate({ from: account });
      const [rawCards] = simResult.result as [Array<Parameters<typeof parseCard>[0]>, boolean];

      return rawCards.filter((card) => BigInt(card.bank_id) !== 0n).map(parseCard);
    });

    const labels = readStoredLabels();
    setCards(
      fetched.map((card) => {
        const label = labels[card.cardNumberHash];
        return label ? { ...card, label } : card;
      }),
    );
  }, [requireContractAddress, requireWallet, withLoading]);

  // On mount, fetch the known contract address without prompting the wallet.
  // setState inside the effect is intentional: we're pulling initial state
  // from /api/status, which is an external system.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void syncContractAddress().catch(() => {});
  }, [syncContractAddress]);

  const value = useMemo<AztecState>(
    () => ({
      status,
      address,
      contractAddress,
      cards,
      isLoading,
      error,
      connect,
      deployContract,
      attachContract,
      issueCard,
      proveOwnership,
      refreshCards,
    }),
    [
      status,
      address,
      contractAddress,
      cards,
      isLoading,
      error,
      connect,
      deployContract,
      attachContract,
      issueCard,
      proveOwnership,
      refreshCards,
    ],
  );

  return <AztecContext.Provider value={value}>{children}</AztecContext.Provider>;
}

export function useAztec(role: AztecRole = "bank"): AztecState {
  const ctx = useContext(AztecContext);
  if (!ctx) {
    throw new Error("useAztec must be used inside <WalletProvider>");
  }

  const { address, contractAddress, refreshCards } = ctx;

  useEffect(() => {
    if (role !== "user" || !address || !contractAddress) {
      return;
    }

    void refreshCards();
  }, [role, address, contractAddress, refreshCards]);

  return ctx;
}
