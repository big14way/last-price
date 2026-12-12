import { Contract, JsonRpcProvider, Wallet, formatEther, type ContractTransactionReceipt } from "ethers";
import { ABI, CHAIN_ID, CONTRACT, NAIRA, NAIRA_ABI, RPC_URL } from "./config";

const KEY_SLOT = "lastprice:key";

export const provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true });
provider.pollingInterval = 2000;

/**
 * The player's key is made in this browser and never leaves it. It only ever holds a little
 * test ETH for gas, so there is no wallet to install and nothing to approve.
 */
export function playerWallet(): Wallet {
  let key = localStorage.getItem(KEY_SLOT);
  if (!key) {
    key = Wallet.createRandom().privateKey;
    localStorage.setItem(KEY_SLOT, key);
  }
  return new Wallet(key, provider);
}

export const hasPlayerKey = () => !!localStorage.getItem(KEY_SLOT);
/** Throws the game key away. The next visit makes a new one, which gets a fresh purse. */
export const forgetPlayerKey = () => localStorage.removeItem(KEY_SLOT);

export const reader = new Contract(CONTRACT, ABI, provider);
export const nairaReader = new Contract(NAIRA, NAIRA_ABI, provider);
export const writer = (w: Wallet) => new Contract(CONTRACT, ABI, w);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Public RPC nodes drop calls and lag a block behind now and then, so every read is retried. */
export async function retry<T>(fn: () => Promise<T>, tries = 5, wait = 1500): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (isRevert(e)) throw e;
      await sleep(wait * (i + 1));
    }
  }
  throw last;
}

/** Reads until the value satisfies `ok`, for a node that has not caught up with our own transaction. */
export async function readUntil<T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 20, wait = 1500): Promise<T> {
  let v = await retry(fn);
  for (let i = 0; i < tries && !ok(v); i++) {
    await sleep(wait);
    v = await retry(fn);
  }
  return v;
}

export function isRevert(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  return code === "CALL_EXCEPTION" || code === "INSUFFICIENT_FUNDS";
}

export function revertName(e: unknown): string | null {
  const any = e as { revert?: { name?: string }; code?: string; data?: string };
  if (any?.revert?.name) return any.revert.name;
  if (any?.code === "CALL_EXCEPTION" && typeof any.data === "string") {
    try {
      return reader.interface.parseError(any.data)?.name ?? null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Sepolia's base fee is a few hundred wei, so a fixed tip of 0.01 gwei gets a transaction into the next block. */
const TIP = 10_000_000n;

/**
 * Gas limits that do not depend on the estimate. `leave` costs about 45,000 gas when other buyers are still
 * at the stall and about 420,000 when it is the last one out and starts the reveal. An estimate made a block
 * too early picks the cheap path, so the limit always covers the expensive one.
 */
const GAS_FLOOR: Record<string, bigint> = { leave: 800_000n, requestReveal: 800_000n };

/** Sends a transaction with gas headroom (FHE work varies a little from call to call) and waits for it. */
export async function send(
  w: Wallet,
  method: string,
  args: unknown[],
  onHash?: (hash: string) => void,
  opts: { value?: bigint; boost?: bigint } = {},
): Promise<ContractTransactionReceipt> {
  const boost = opts.boost ?? 13n;
  const value = opts.value ?? 0n;
  const c = writer(w);
  const fn = c.getFunction(method);
  // A public node can be a block behind our own last transaction and refuse a call that is in fact fine
  // (seen on Sepolia: closeStall refused with RevealNotRequested right after the reveal was requested).
  // So a refusal is asked again a few times before it is believed.
  let gas = 0n;
  for (let i = 0; ; i++) {
    try {
      gas = await retry(() => fn.estimateGas(...args, { value }), 4);
      break;
    } catch (e) {
      if (i >= 3 || !isRevert(e) || (e as { code?: string }).code === "INSUFFICIENT_FUNDS") throw e;
      await sleep(2000);
    }
  }
  const block = await retry(() => provider.getBlock("latest"));
  const wanted = (gas * boost) / 10n;
  const floor = GAS_FLOOR[method] ?? 0n;
  const overrides = {
    value,
    gasLimit: wanted > floor ? wanted : floor,
    maxPriorityFeePerGas: TIP,
    maxFeePerGas: (block?.baseFeePerGas ?? 0n) * 2n + TIP,
  };
  let tx;
  try {
    tx = await fn(...args, overrides);
  } catch (e) {
    if (isRevert(e)) throw e;
    await sleep(2500); // one more try for a dropped connection or a stale nonce
    tx = await fn(...args, overrides);
  }
  onHash?.(tx.hash);
  let rc: ContractTransactionReceipt | null = null;
  for (let i = 0; i < 6 && !rc; i++) {
    try {
      rc = await tx.wait(1, 120_000);
    } catch (e) {
      const failed = (e as { receipt?: { gasUsed: bigint } }).receipt;
      if (failed && boost < 30n && failed.gasUsed * 100n >= overrides.gasLimit * 95n) {
        // It ran out of gas: the chain's state moved between the estimate and the block. Once more, with room.
        return send(w, method, args, onHash, { value, boost: 30n });
      }
      if (isRevert(e)) throw e;
      await sleep(2000);
    }
  }
  if (!rc) throw new Error("The transaction was sent but the network did not confirm it in time.");
  return rc;
}

export async function balanceOf(address: string): Promise<bigint> {
  return retry(() => provider.getBalance(address));
}

export const eth = (wei: bigint) => Number(formatEther(wei)).toFixed(4);

/** Gas money a new player needs before the first move. The faucet tops up to more than this. */
export const MIN_BALANCE = 300_000_000_000_000n; // 0.0003 ETH: one entry fee plus a round of gas, with room

/**
 * Asks the faucet for gas money. With `open`, the faucet also opens a fresh stall at the same time and
 * returns that transaction's hash, so a new player does not wait for two transactions in a row.
 */
export async function askFaucet(
  address: string,
  open = false,
): Promise<{ ok: boolean; reason?: string; openHash?: string }> {
  try {
    const r = await fetch("/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address, open }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, reason: j.error ?? `faucet answered ${r.status}` };
    return { ok: true, openHash: typeof j.openHash === "string" ? j.openHash : undefined };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}
