import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { ethers, fhevm } from "hardhat";
import { LastPrice, LastPrice__factory, MarketNaira } from "../types";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";

const HOUR = 3600;
const FEE = ethers.parseEther("0.0001");
const SHARE = FEE / 2n; // the half of each fee that goes into the pot; the other half is stall rent

describe("LastPrice", function () {
  let deployer: HardhatEthersSigner, alice: HardhatEthersSigner, bob: HardhatEthersSigner, carol: HardhatEthersSigner;
  let game: LastPrice;
  let addr: string;
  let naira: MarketNaira;
  let nairaAddr: string;

  before(async function () {
    [deployer, alice, bob, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip(); // local mock only
    const factory = (await ethers.getContractFactory("LastPrice")) as LastPrice__factory;
    game = (await factory.deploy()) as LastPrice;
    addr = await game.getAddress();
    nairaAddr = await game.naira();
    naira = (await ethers.getContractAt("MarketNaira", nairaAddr)) as unknown as MarketNaira;
  });

  /** A buyer reads their own purse of Market Naira. */
  async function purse(player: HardhatEthersSigner, reader: HardhatEthersSigner = player): Promise<bigint> {
    const handle = await naira.confidentialBalanceOf(player.address);
    return fhevm.userDecryptEuint(FhevmType.euint64, handle, nairaAddr, reader);
  }

  async function offer(player: HardhatEthersSigner, stallId: number, amount: number) {
    const enc = await fhevm.createEncryptedInput(addr, player.address).add32(amount).encrypt();
    const first = (await game.visitOf(stallId, player.address)).offers === 0n;
    const rc = await (
      await game.connect(player).offer(stallId, enc.handles[0], enc.inputProof, { value: first ? FEE : 0n })
    ).wait();
    return rc!;
  }

  async function answer(player: HardhatEthersSigner, stallId: number): Promise<boolean> {
    const v = await game.visitOf(stallId, player.address);
    return fhevm.userDecryptEbool(v.lastAnswer, addr, player);
  }

  async function paid(player: HardhatEthersSigner, stallId: number): Promise<bigint> {
    const v = await game.visitOf(stallId, player.address);
    return fhevm.userDecryptEuint(FhevmType.euint32, v.paid, addr, player);
  }

  /** Waits for closing time, asks for the reveal and closes the stall with the KMS proof. */
  async function close(stallId: number) {
    const info = await game.stallInfo(stallId);
    if ((await time.latest()) < Number(info.closesAt)) await time.increaseTo(Number(info.closesAt));
    await (await game.requestReveal(stallId)).wait();
    const h = await game.stallHandles(stallId);
    const res = await fhevm.publicDecrypt([h.floor, h.best, h.bestBuyer]);
    await (await game.closeStall(stallId, res.abiEncodedClearValues, res.decryptionProof)).wait();
    return { res, info: await game.stallInfo(stallId) };
  }

  it("rejects a range that is not a power of two or does not fit under the ask", async function () {
    await expect(game.openStall(10_000, 3_000, 1000, HOUR)).to.be.revertedWithCustomError(game, "BadRange");
    await expect(game.openStall(10_000, 9_000, 4096, HOUR)).to.be.revertedWithCustomError(game, "BadRange");
    await expect(game.openStall(10_000, 3_000, 4096, 0)).to.be.revertedWithCustomError(game, "BadRange");
  });

  it("keeps the floor inside the published range, stall after stall", async function () {
    for (let i = 0; i < 8; i++) {
      await (await game.openStall(10_000, 3_000, 4096, HOUR)).wait();
      const { info } = await close(i);
      expect(info.floor).to.be.gte(3_000);
      expect(info.floor).to.be.lt(3_000 + 4096);
    }
  });

  it("answers no deal below the floor, and only the player can read the answer", async function () {
    // span 2: the floor is 5000 or 5001
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 4_999);
    expect(await answer(alice, 0)).to.eq(false);
    expect(await paid(alice, 0)).to.eq(0n);

    const v = await game.visitOf(0, alice.address);
    await expect(fhevm.userDecryptEbool(v.lastAnswer, addr, bob)).to.be.rejected;
    await expect(fhevm.userDecryptEuint(FhevmType.euint32, v.paid, addr, bob)).to.be.rejected;
  });

  it("nobody can decrypt the floor while the stall is open, not even the opener", async function () {
    await (await game.connect(deployer).openStall(10_000, 5_000, 2, HOUR)).wait();
    const h = await game.stallHandles(0);
    await expect(fhevm.userDecryptEuint(FhevmType.euint32, h.floor, addr, deployer)).to.be.rejected;
    await expect(fhevm.publicDecrypt([h.floor])).to.be.rejected;
  });

  it("a deal is final: the first accepted offer is the price paid", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 4_000);
    expect(await answer(alice, 0)).to.eq(false);
    await offer(alice, 0, 6_000);
    expect(await answer(alice, 0)).to.eq(true);
    expect(await paid(alice, 0)).to.eq(6_000n);
    // a third, lower offer after the deal changes nothing
    await offer(alice, 0, 5_500);
    expect(await answer(alice, 0)).to.eq(false);
    expect(await paid(alice, 0)).to.eq(6_000n);
  });

  it("allows three offers and no more", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 1);
    await offer(alice, 0, 2);
    await offer(alice, 0, 3);
    const enc = await fhevm.createEncryptedInput(addr, alice.address).add32(4).encrypt();
    await expect(game.connect(alice).offer(0, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
      game,
      "NoOffersLeft",
    );
    expect((await game.stallInfo(0)).visitors).to.eq(1);
  });

  it("closes with the floor and the best deal, verified against the KMS signatures", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 6_000);
    await offer(bob, 0, 5_500);
    await offer(carol, 0, 5_800);
    await offer(deployer, 0, 4_000); // no deal

    const before = await game.stallInfo(0);
    expect(before.floor).to.eq(0);
    expect(before.visitors).to.eq(4);

    const { info } = await close(0);
    expect(info.closed).to.eq(true);
    expect(info.floor).to.be.oneOf([5_000n, 5_001n]);
    expect(info.best).to.eq(5_500);
    expect(info.bestBuyer).to.eq(bob.address);
  });

  it("gives the best deal to the first player on a tie", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 5_500);
    await offer(bob, 0, 5_500);
    const { info } = await close(0);
    expect(info.bestBuyer).to.eq(alice.address);
  });

  it("reports no best deal when nobody reached the floor", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 100);
    const { info } = await close(0);
    expect(info.best).to.eq(0);
    expect(info.bestBuyer).to.eq(ethers.ZeroAddress);
  });

  it("refuses a closing price the KMS did not sign", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 6_000);
    await time.increase(HOUR);
    await (await game.requestReveal(0)).wait();
    const h = await game.stallHandles(0);
    const res = await fhevm.publicDecrypt([h.floor, h.best, h.bestBuyer]);
    const forged = ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint32", "uint32", "address"],
      [9_999, 5_100, bob.address],
    );
    await expect(game.closeStall(0, forged, res.decryptionProof)).to.be.reverted;
    await (await game.closeStall(0, res.abiEncodedClearValues, res.decryptionProof)).wait();
    await expect(game.closeStall(0, res.abiEncodedClearValues, res.decryptionProof)).to.be.revertedWithCustomError(
      game,
      "StallShut",
    );
  });

  it("every answer agrees with the floor revealed at closing", async function () {
    const offers = [3_200, 4_100, 5_000, 5_900, 6_800];
    for (let s = 0; s < 4; s++) {
      await (await game.openStall(10_000, 3_000, 4096, HOUR)).wait();
      const players = [deployer, alice, bob, carol];
      const got: boolean[] = [];
      const amounts: number[] = [];
      for (let p = 0; p < players.length; p++) {
        const amount = offers[(s + p) % offers.length];
        await offer(players[p], s, amount);
        amounts.push(amount);
        got.push(await answer(players[p], s));
      }
      const { info } = await close(s);
      for (let p = 0; p < players.length; p++) {
        expect(got[p]).to.eq(BigInt(amounts[p]) >= info.floor, `stall ${s} player ${p}`);
      }
    }
  });

  it("walking away: the trader calls back only when the last offer was within an eighth of the range", async function () {
    for (let s = 0; s < 4; s++) {
      await (await game.openStall(10_000, 3_000, 4096, HOUR)).wait();
      const last = 3_000 + s * 1_000;
      await offer(alice, s, last);
      const dealt = await answer(alice, s);
      await (await game.connect(alice).walkAway(s)).wait();
      const v = await game.visitOf(s, alice.address);
      const calledBack = await fhevm.userDecryptEbool(v.calledBack, addr, alice);
      await expect(fhevm.userDecryptEbool(v.calledBack, addr, bob)).to.be.rejected;
      await expect(game.connect(alice).walkAway(s)).to.be.revertedWithCustomError(game, "AlreadyWalked");

      const { info } = await close(s);
      const expected = !dealt && BigInt(last) + 512n >= info.floor;
      expect(calledBack).to.eq(expected, `stall ${s}`);
    }
  });

  it("guards the order of play", async function () {
    await expect(game.stallInfo(0)).to.be.revertedWithCustomError(game, "BadStall");
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await expect(game.connect(alice).walkAway(0)).to.be.revertedWithCustomError(game, "NothingToWalkFrom");
    await expect(game.requestReveal(0)).to.be.revertedWithCustomError(game, "StallStillOpen");
    await expect(game.closeStall(0, "0x", "0x")).to.be.revertedWithCustomError(game, "RevealNotRequested");

    await time.increase(HOUR);
    const enc = await fhevm.createEncryptedInput(addr, alice.address).add32(6_000).encrypt();
    await expect(game.connect(alice).offer(0, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
      game,
      "StallShut",
    );
    await (await game.requestReveal(0)).wait();
    await expect(game.requestReveal(0)).to.be.revertedWithCustomError(game, "AlreadyRequested");
  });

  it("shuts early once every visitor has left, and not before", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await expect(game.connect(alice).leave(0)).to.be.revertedWithCustomError(game, "NeverVisited");
    await offer(alice, 0, 5_300);
    await offer(bob, 0, 5_200);

    await (await game.connect(alice).leave(0)).wait();
    let info = await game.stallInfo(0);
    expect(info.gone).to.eq(1);
    expect(info.revealRequested).to.eq(false); // bob is still bargaining

    // Someone who left cannot come back for more answers.
    const enc = await fhevm.createEncryptedInput(addr, alice.address).add32(5_100).encrypt();
    await expect(game.connect(alice).offer(0, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
      game,
      "AlreadyLeft",
    );
    await expect(game.connect(alice).walkAway(0)).to.be.revertedWithCustomError(game, "AlreadyLeft");
    await expect(game.connect(alice).leave(0)).to.be.revertedWithCustomError(game, "AlreadyLeft");

    await expect(game.connect(bob).leave(0)).to.emit(game, "RevealRequested").withArgs(0);
    info = await game.stallInfo(0);
    expect(info.revealRequested).to.eq(true);

    // The stall is shut for newcomers long before closing time.
    const late = await fhevm.createEncryptedInput(addr, carol.address).add32(5_050).encrypt();
    await expect(game.connect(carol).offer(0, late.handles[0], late.inputProof)).to.be.revertedWithCustomError(
      game,
      "StallShut",
    );

    const h = await game.stallHandles(0);
    const res = await fhevm.publicDecrypt([h.floor, h.best, h.bestBuyer]);
    await (await game.closeStall(0, res.abiEncodedClearValues, res.decryptionProof)).wait();
    info = await game.stallInfo(0);
    expect(info.closed).to.eq(true);
    expect(info.best).to.eq(5_200);
    expect(info.bestBuyer).to.eq(bob.address);
  });

  it("takes the entry fee once per player, half to the pot and half as rent, and refuses any other amount", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    const enc = await fhevm.createEncryptedInput(addr, alice.address).add32(5_500).encrypt();
    await expect(game.connect(alice).offer(0, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
      game,
      "WrongFee",
    );
    await expect(
      game.connect(alice).offer(0, enc.handles[0], enc.inputProof, { value: FEE * 2n }),
    ).to.be.revertedWithCustomError(game, "WrongFee");
    await offer(alice, 0, 4_000);
    expect(await game.potOf(0)).to.eq(SHARE);

    // The second offer is free, and sending the fee again is refused.
    const again = await fhevm.createEncryptedInput(addr, alice.address).add32(4_500).encrypt();
    await expect(
      game.connect(alice).offer(0, again.handles[0], again.inputProof, { value: FEE }),
    ).to.be.revertedWithCustomError(game, "WrongFee");
    await offer(alice, 0, 4_500);
    await offer(bob, 0, 4_100);
    expect(await game.potOf(0)).to.eq(SHARE * 2n);
    expect(await game.rent()).to.eq(SHARE * 2n);
    expect(await ethers.provider.getBalance(addr)).to.eq(FEE * 2n);
  });

  it("pays the pot to the best buyer when the stall closes", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 5_900);
    await offer(bob, 0, 5_400);
    await offer(carol, 0, 4_000); // no deal, the fee still goes into the pot
    const before = await ethers.provider.getBalance(bob.address);
    const { info } = await close(0);
    expect(info.bestBuyer).to.eq(bob.address);
    expect(await ethers.provider.getBalance(bob.address)).to.eq(before + SHARE * 3n);
    // Only the rent is left in the contract, and nothing can take it out.
    expect(await ethers.provider.getBalance(addr)).to.eq(SHARE * 3n);
    expect(await game.rent()).to.eq(SHARE * 3n);
    expect(await game.carry()).to.eq(0);
  });

  it("carries the pot to the next stall when nobody got a deal", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 4_000);
    await offer(bob, 0, 4_500);
    await close(0);
    expect(await game.carry()).to.eq(SHARE * 2n);

    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    expect(await game.carry()).to.eq(0);
    expect(await game.potOf(1)).to.eq(SHARE * 2n);
    await offer(carol, 1, 6_000);
    const before = await ethers.provider.getBalance(carol.address);
    await close(1);
    expect(await ethers.provider.getBalance(carol.address)).to.eq(before + SHARE * 3n);
  });
  it("gives every buyer one purse of 60,000 Market Naira that only they can read", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    expect(await naira.hasPurse(alice.address)).to.eq(false);
    await offer(alice, 0, 4_000); // no deal: the purse arrives with the first offer and nothing leaves it
    expect(await naira.hasPurse(alice.address)).to.eq(true);
    expect(await purse(alice)).to.eq(60_000n);
    await expect(purse(alice, bob)).to.be.rejected; // Bob cannot read Alice's purse

    // A second stall does not refill it.
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 1, 6_000);
    expect(await purse(alice)).to.eq(54_000n);
    await expect(naira.connect(alice).givePurse(alice.address)).to.be.revertedWithCustomError(naira, "OnlyMarket");
  });

  it("a deal moves exactly the accepted price out of the purse, and later offers move nothing", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 4_000);
    expect(await purse(alice)).to.eq(60_000n);
    await offer(alice, 0, 6_000);
    expect(await answer(alice, 0)).to.eq(true);
    expect(await purse(alice)).to.eq(54_000n);
    await offer(alice, 0, 7_000); // she already bought: the trader takes nothing more
    expect(await purse(alice)).to.eq(54_000n);
    expect(await paid(alice, 0)).to.eq(6_000n);
  });

  it("an offer the purse cannot cover is no deal, even above her price", async function () {
    await (await game.openStall(70_000, 61_000, 2, HOUR)).wait(); // her price is above any purse
    await offer(alice, 0, 62_000);
    expect(await answer(alice, 0)).to.eq(false);
    expect(await paid(alice, 0)).to.eq(0n);
    expect(await purse(alice)).to.eq(60_000n);
    const { info } = await close(0);
    expect(info.best).to.eq(0);
  });

  it("only the market can move a buyer's money without their approval", async function () {
    await (await game.openStall(10_000, 5_000, 2, HOUR)).wait();
    await offer(alice, 0, 4_000);
    expect(await naira.isOperator(alice.address, addr)).to.eq(true);
    expect(await naira.isOperator(alice.address, bob.address)).to.eq(false);
    const enc = await fhevm.createEncryptedInput(nairaAddr, bob.address).add64(1_000).encrypt();
    await expect(
      naira
        .connect(bob)
        [
          "confidentialTransferFrom(address,address,bytes32,bytes)"
        ](alice.address, bob.address, enc.handles[0], enc.inputProof),
    ).to.be.revertedWithCustomError(naira, "ERC7984UnauthorizedSpender");
    expect(await naira.decimals()).to.eq(0);
  });
});
