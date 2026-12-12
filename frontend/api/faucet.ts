import { JsonRpcProvider, Wallet, isAddress, parseEther } from "ethers";

/**
 * Gas money for new players, so nobody needs a wallet or a faucet of their own.
 * It sends a little Sepolia ETH to an address whose balance is too low to play a round.
 */
const RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const DRIP = parseEther("0.001"); // about four rounds: each costs a 0.0001 entry fee plus gas
const ENOUGH = parseEther("0.0003");
const PER_HOUR = 5;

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

  const ip = String(req.headers?.["x-forwarded-for"] ?? "unknown").split(",")[0].trim();
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= PER_HOUR) return res.status(429).json({ error: "Too many requests. Try again in an hour." });

  try {
    const provider = new JsonRpcProvider(RPC, 11155111, { staticNetwork: true });
    if ((await provider.getBalance(address)) >= ENOUGH) return res.status(200).json({ ok: true, funded: false });

    const wallet = new Wallet(key, provider);
    if ((await provider.getBalance(wallet.address)) < DRIP * 2n) {
      return res.status(503).json({ error: "The faucet is empty." });
    }
    const block = await provider.getBlock("latest");
    const tip = 10_000_000n;
    // Not a fixed 21,000: Sepolia charges extra gas for a transfer that creates a new account.
    const gas = await provider.estimateGas({ from: wallet.address, to: address, value: DRIP });
    const tx = await wallet.sendTransaction({
      to: address,
      value: DRIP,
      gasLimit: (gas * 12n) / 10n,
      maxPriorityFeePerGas: tip,
      maxFeePerGas: (block?.baseFeePerGas ?? 0n) * 2n + tip,
    });
    recent.push(now);
    hits.set(ip, recent);
    return res.status(200).json({ ok: true, funded: true, hash: tx.hash });
  } catch (e) {
    return res.status(502).json({ error: "The faucet could not reach Sepolia. Try again." });
  }
}
