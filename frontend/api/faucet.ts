import { Contract, JsonRpcProvider, Wallet, isAddress, parseEther } from "ethers";

/**
 * Gas money for new players, so nobody needs a wallet or a faucet of their own.
 * It sends a little Sepolia ETH to an address whose balance is too low to play a round.
 */
const RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const DRIP = parseEther("0.001"); // about four rounds: each costs a 0.0001 entry fee plus gas
const ENOUGH = parseEther("0.0003");
const PER_HOUR = 5;

// For a new player the faucet also opens a fresh stall in the same breath, so the two transactions confirm
// side by side instead of one after the other. Anyone may open a stall: the opener learns nothing about the price.
// These mirror src/lib/config.ts.
const GAME = "0x95443F01Be903b9CCF5f03a125221C0C5ABfE17a";
const GAME_ABI = [
  "function stallCount() view returns (uint256)",
  "function openStall(uint32 ask, uint32 lowest, uint32 span, uint64 duration) returns (uint256)",
];
const GOODS = [
  [18000, 6000, 8192],
  [36000, 16000, 16384],
  [25000, 8000, 16384],
  [12000, 4000, 4096],
];
const STALL_SECONDS = 600;

const hits = new Map<string, number[]>();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const key = process.env.FAUCET_KEY;
  if (!key) return res.status(500).json({ error: "The faucet is not set up." });

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  const address = body?.address;
  if (typeof address !== "string" || !isAddress(address)) return res.status(400).json({ error: "Bad address." });

  const ip = String(req.headers?.["x-forwarded-for"] ?? "unknown")
    .split(",")[0]
    .trim();
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= PER_HOUR) return res.status(429).json({ error: "Too many requests. Try again in an hour." });

  try {
    const provider = new JsonRpcProvider(RPC, 11155111, { staticNetwork: true });
    const wallet = new Wallet(key, provider);
    const game = new Contract(GAME, GAME_ABI, wallet);
    const wantsStall = body?.open === true;
    // Every read at once: the player is watching a spinner while this runs.
    const [balance, reserve, block, nonce, count] = await Promise.all([
      provider.getBalance(address),
      provider.getBalance(wallet.address),
      provider.getBlock("latest"),
      provider.getTransactionCount(wallet.address, "pending"),
      wantsStall ? game.stallCount().then(Number) : Promise.resolve(0),
    ]);
    if (balance >= ENOUGH) return res.status(200).json({ ok: true, funded: false });
    if (reserve < DRIP * 2n) return res.status(503).json({ error: "The faucet is empty." });

    const tip = 10_000_000n;
    const fees = { maxPriorityFeePerGas: tip, maxFeePerGas: (block?.baseFeePerGas ?? 0n) * 2n + tip };
    // Fixed gas limits, measured on Sepolia, to save two estimate calls. A transfer that creates a new account
    // costs about 207,000 gas there (not 21,000), and opening a stall about 1,030,000.
    const drip = wallet.sendTransaction({ to: address, value: DRIP, gasLimit: 300_000n, nonce, ...fees });
    const [ask, lowest, span] = GOODS[count % GOODS.length];
    const open = wantsStall
      ? game
          .openStall(ask, lowest, span, STALL_SECONDS, { gasLimit: 1_500_000n, nonce: nonce + 1, ...fees })
          .catch(() => null)
      : Promise.resolve(null);
    const [tx, opened] = await Promise.all([drip, open]);
    recent.push(now);
    hits.set(ip, recent);
    // When the stall did not go out, the player's browser opens one itself.
    return res.status(200).json({ ok: true, funded: true, hash: tx.hash, openHash: opened?.hash });
  } catch (e) {
    return res.status(502).json({ error: "The faucet could not reach Sepolia. Try again." });
  }
}
