import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm, deployments } from "hardhat";
import { LastPrice } from "../types";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";

/**
 * One full round on Sepolia, timed: open a stall, make sealed offers, read the private answers, walk away,
 * wait for closing time, reveal and close with the KMS proof.
 * Run: npx hardhat test test/LastPriceSepolia.ts --network sepolia
 */
describe("LastPrice on Sepolia", function () {
  let player: HardhatEthersSigner;
  let game: LastPrice;
  let addr: string;
  const OPEN_FOR = Number(process.env.OPEN_FOR ?? 240); // seconds

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const t0 = Date.now();
  const log = (msg: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${msg}`);

  async function timed<T>(label: string, fn: () => Promise<T>, tries = 6): Promise<T> {
    for (let i = 1; ; i++) {
      const start = Date.now();
      try {
        const out = await fn();
        log(`${label}: ${((Date.now() - start) / 1000).toFixed(1)} s${i > 1 ? ` (try ${i})` : ""}`);
        return out;
      } catch (e) {
        log(`${label} failed on try ${i}: ${(e as Error).message.split("\n")[0].slice(0, 160)}`);
        if (i >= tries) throw e;
        await sleep(5000);
      }
    }
  }

  /** Public RPCs sit behind a load balancer, so a read just after a transaction can hit a node one block behind. */
  async function read<T>(fn: () => Promise<T>, ok: (v: T) => boolean = () => true): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        const v = await fn();
        if (ok(v) || i >= 8) return v;
      } catch (e) {
        if (i >= 8) throw e;
      }
      await sleep(2500);
    }
  }

  before(async function () {
    if (fhevm.isMock) this.skip();
    const d = await deployments.get("LastPrice");
    addr = ethers.getAddress(d.address); // the relayer SDK wants the checksummed form
    game = (await ethers.getContractAt("LastPrice", addr)) as unknown as LastPrice;
    [player] = await ethers.getSigners();
  });

  it("plays one round end to end", async function () {
    this.timeout(15 * 60 * 1000);
    log(`contract ${addr}, player ${player.address}`);

    const stallId = Number(await game.stallCount());
    const openTx = await timed(
      "openStall tx",
      async () => {
        const tx = await game.connect(player).openStall(10_000, 3_000, 4096, OPEN_FOR);
        return tx.wait();
      },
      1,
    );
    log(`stall ${stallId} opened in tx ${openTx!.hash}, gas ${openTx!.gasUsed}`);
    const closesAt = Number((await read(() => game.stallInfo(stallId))).closesAt);

    const h0 = await read(() => game.stallHandles(stallId));
    let floorLeaked = true;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint32, h0.floor, addr, player);
    } catch {
      floorLeaked = false;
    }
    log(`the opener trying to decrypt the floor: ${floorLeaked ? "SUCCEEDED (bad)" : "refused"}`);
    expect(floorLeaked).to.eq(false);

    // What the player's purse of Market Naira holds before the round: 60,000 if it has not been given yet.
    const nairaAddr = ethers.getAddress(await game.naira());
    const naira = await ethers.getContractAt("MarketNaira", nairaAddr);
    const readPurse = async () =>
      fhevm.userDecryptEuint(FhevmType.euint64, await naira.confidentialBalanceOf(player.address), nairaAddr, player);
    const purseBefore = (await naira.hasPurse(player.address)) ? await timed("decrypt purse", readPurse) : 60_000n;
    log(`purse before: ${purseBefore}`);

    // The third offer is above the top of her range, so the round always ends in a deal.
    const answers: { amount: number; deal: boolean }[] = [];
    for (const amount of [4_200, 5_600, 7_100]) {
      const enc = await timed(`encrypt offer ${amount}`, () =>
        fhevm.createEncryptedInput(addr, player.address).add32(amount).encrypt(),
      );
      const rc = await timed(
        `offer tx`,
        async () => {
          const value = answers.length === 0 ? await game.ENTRY_FEE() : 0n;
          const tx = await game.connect(player).offer(stallId, enc.handles[0], enc.inputProof, { value });
          return tx.wait();
        },
        1,
      );
      log(`offer gas ${rc!.gasUsed}`);
      const made = answers.length + 1;
      const v = await read(
        () => game.visitOf(stallId, player.address),
        (x) => Number(x.offers) === made,
      );
      const deal = await timed(`decrypt answer`, () => fhevm.userDecryptEbool(v.lastAnswer, addr, player));
      log(`offer ${amount}: ${deal ? "DEAL" : "no deal"}`);
      answers.push({ amount, deal });
      if (deal) break;
    }

    await timed("walkAway tx", async () => (await game.connect(player).walkAway(stallId)).wait(), 1);
    const v = await read(
      () => game.visitOf(stallId, player.address),
      (x) => x.walked,
    );
    const calledBack = await timed("decrypt called back", () => fhevm.userDecryptEbool(v.calledBack, addr, player));
    const paid = await timed("decrypt paid", () => fhevm.userDecryptEuint(FhevmType.euint32, v.paid, addr, player));
    log(`called back: ${calledBack}, paid: ${paid}`);
    // The price left the purse as an encrypted ERC-7984 transfer, and only the player can read what is left.
    const purseAfter = await timed("decrypt purse", readPurse);
    log(`purse after: ${purseAfter}`);
    expect(purseAfter).to.eq(purseBefore - paid);

    // The only visitor leaves, so the stall shuts and the reveal starts in the same transaction.
    expect(Math.floor(Date.now() / 1000)).to.be.lt(closesAt);
    await timed("leave tx", async () => (await game.connect(player).leave(stallId)).wait(), 1);
    await read(
      () => game.stallInfo(stallId),
      (x) => x.revealRequested,
    );
    const h = await read(() => game.stallHandles(stallId));
    const res = await timed("public decryption", () => fhevm.publicDecrypt([h.floor, h.best, h.bestBuyer]), 10);
    const closeRc = await timed(
      "closeStall tx",
      async () => (await game.closeStall(stallId, res.abiEncodedClearValues, res.decryptionProof)).wait(),
      1,
    );
    const info = await read(
      () => game.stallInfo(stallId),
      (x) => x.closed,
    );
    log(`closed in tx ${closeRc!.hash}: floor ${info.floor}, best ${info.best}, best buyer ${info.bestBuyer}`);

    expect(info.closed).to.eq(true);
    expect(info.floor)
      .to.be.gte(3_000)
      .and.lt(3_000 + 4096);
    for (const a of answers) expect(a.deal).to.eq(BigInt(a.amount) >= info.floor);
    const dealt = answers.find((a) => a.deal);
    expect(paid).to.eq(BigInt(dealt ? dealt.amount : 0));
    expect(info.best).to.eq(dealt ? dealt.amount : 0);
    // The pot went to the best buyer in the closing transaction, or moved on when nobody got a deal.
    const pot = await game.potOf(stallId);
    expect(pot).to.be.gte((await game.ENTRY_FEE()) - (await game.STALL_RENT()));
    const names = closeRc!.logs.map((l) => game.interface.parseLog(l)?.name);
    expect(names).to.include(dealt ? "PotPaid" : "PotCarried");
    log(`pot of ${ethers.formatEther(pot)} ETH: ${dealt ? "paid to the best buyer" : "carried to the next stall"}`);
  });
});
