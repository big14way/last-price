import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function retry<T>(label: string, fn: () => Promise<T>, tries = 8): Promise<T> {
  for (let i = 1; ; i++) {
    const start = Date.now();
    try {
      const out = await fn();
      console.log(`${label}: ${((Date.now() - start) / 1000).toFixed(1)} s${i > 1 ? ` (try ${i})` : ""}`);
      return out;
    } catch (e) {
      console.log(`${label} failed on try ${i}: ${(e as Error).message.split("\n")[0].slice(0, 160)}`);
      if (i >= tries) throw e;
      await sleep(6000);
    }
  }
}

/**
 * Reveal and close a stall after its closing time. Anyone can run it.
 *   npx hardhat --network sepolia lastprice:close --stall 2
 */
task("lastprice:close", "Reveals the trader's last price and the best deal, then closes the stall")
  .addParam("stall", "The stall id")
  .setAction(async function (args: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;
    await fhevm.initializeCLIApi();
    const d = await deployments.get("LastPrice");
    const game = await ethers.getContractAt("LastPrice", ethers.getAddress(d.address));
    const stallId = BigInt(args.stall);

    let info = await retry("read stall", () => game.stallInfo(stallId));
    if (info.closed) {
      console.log(`already closed: floor ${info.floor}, best ${info.best}, best buyer ${info.bestBuyer}`);
      return;
    }
    if (!info.revealRequested) {
      await retry("requestReveal tx", async () => {
        const now = await game.stallInfo(stallId);
        if (now.revealRequested) return null;
        return (await game.requestReveal(stallId)).wait();
      });
    }
    const h = await retry("read handles", () => game.stallHandles(stallId));
    const res = await retry("public decryption", () => fhevm.publicDecrypt([h.floor, h.best, h.bestBuyer]), 12);
    const rc = await retry("closeStall tx", async () => {
      const now = await game.stallInfo(stallId);
      if (now.closed) return null;
      return (await game.closeStall(stallId, res.abiEncodedClearValues, res.decryptionProof)).wait();
    });
    for (let i = 0; i < 8; i++) {
      info = await game.stallInfo(stallId);
      if (info.closed) break;
      await sleep(2500);
    }
    console.log(`closed${rc ? ` in tx ${rc.hash}, gas ${rc.gasUsed}` : ""}`);
    console.log(`floor ${info.floor}, best ${info.best}, best buyer ${info.bestBuyer}, visitors ${info.visitors}`);
  });
