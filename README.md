# Last Price

Last Price is a haggling game on Zama's FHEVM: every player bargains with the same market trader, and her lowest price
is an encrypted onchain random number that nobody can read until her stall closes.

Built for the Zama Developer Program, Mainnet Season 5 (Confidential Gaming). It runs on Ethereum Sepolia.

- **Play it:** https://lastpricehq.vercel.app (no wallet needed, a round takes about two minutes)
- Contract:
  [`0x3A15C445b5973655C237E43654f71f728c924b8a`](https://sepolia.etherscan.io/address/0x3A15C445b5973655C237E43654f71f728c924b8a)
  on Sepolia, source verified on
  [Sourcify](https://repo.sourcify.dev/11155111/0x3A15C445b5973655C237E43654f71f728c924b8a)
- Code: [`contracts/LastPrice.sol`](contracts/LastPrice.sol), tests in [`test/`](test), the site in
  [`frontend/`](frontend)
- Measured in the browser on Sepolia: a sealed offer is answered in **15 to 22 seconds** (encrypt 4 s, transaction 5 to
  14 s, private answer 4 to 7 s), and the closing reveal takes 4 s.

## How a round goes

1. Mama Tega opens her stall. The contract draws her **last price** (the least she will sell for) as an encrypted random
   number inside a published range. Her asking price and the range are public. Her last price is not.
2. You make up to **three sealed offers**. Each offer is encrypted in your browser. The contract compares it with her
   price under FHE and stores an encrypted answer that only you can decrypt: **deal** or **no deal**.
3. A deal is final: the first offer she accepts is the price you pay. So you want to go as low as you dare, and you only
   get three tries.
4. Once per stall you can **walk away**. She calls you back only if your last offer was within an eighth of the range of
   her price. That answer is encrypted for you alone as well.
5. When every buyer has left (or at closing time) the stall shuts. Her last price, the best deal and who made it are
   decrypted in public, and the contract checks the decryption before it accepts the result.
6. **The lowest deal wins the pot.** Your first offer at a stall carries an entry fee of 0.0001 test ETH: half goes into
   the stall's pot, half is stall rent that nobody gets back. If nobody gets a deal, the pot moves to the next stall.

There is no wallet to install. The site makes a key in your browser and a small faucet gives it test ETH for gas and the
entry fee. You can open a fresh stall and play alone, or join a stall where others are already bargaining.

## Why it needs encryption

If her last price sat in normal contract storage, anyone could read it and offer exactly that. There would be no game.
If offers were public, every buyer would see where the others got "no deal" and "deal" and copy the lowest accepted
price.

| Value                              | Who can read it while the stall is open                 | After closing                      |
| ---------------------------------- | ------------------------------------------------------- | ---------------------------------- |
| Her last price                     | nobody (not the opener, not the deployer, not the site) | public, verified                   |
| Your offers                        | nobody, the contract only sees ciphertext               | stay private                       |
| Her answer to you (deal / no deal) | you                                                     | stays private                      |
| Whether she called you back        | you                                                     | stays private                      |
| The price you paid                 | you                                                     | public only if it is the best deal |
| Best deal and best buyer           | nobody                                                  | public, verified                   |

## Fairness

- **Randomness.** `openStall` sets the price with `FHE.randEuint32(span) + lowest`. It is drawn by the Zama coprocessor
  as ciphertext. Whoever sends the transaction learns nothing, which is why anyone may open a stall. A test checks that
  the opener cannot decrypt it, and the same check was run on Sepolia.
- **Same rule for everyone.** Every offer is compared with the same ciphertext by the same code. Ties go to whoever
  offered first.
- **Verified reveal.** `closeStall` calls `FHE.checkSignatures` on the three decrypted values. A closing price that
  Zama's KMS did not sign is rejected (there is a test for a forged price).
- **The pot is paid by the contract.** `closeStall` sends the pot to the best buyer in the same transaction that
  verifies the reveal. Nobody holds it in between, and no function can take the stall rent out.
- **Answers can be audited afterwards.** Once the price is public, the site lists each of your offers next to the answer
  you got, so you can see that every "no deal" was below it and every "deal" was not.

## Measured on Sepolia

All numbers are from 12 Dec 2026, on a home connection in Nigeria, against the live contract.

**In the browser.** The site times every step and shows the numbers under the game. One round on the live site (stall
3):

| Step                          | Offer 1 | Offer 2 |
| ----------------------------- | ------- | ------- |
| Encrypt the offer in the page | 4.4 s   | 4.0 s   |
| Offer transaction confirmed   | 4.9 s   | 13.6 s  |
| Decrypt the private answer    | 6.7 s   | 4.7 s   |

Public decryption of her price at closing took 3.9 s. The whole round took 2 minutes 26 seconds from the first click to
the verified result, of which 71 seconds were the first walk into the market (key, faucet, loading the encryption,
opening a stall). That round: price drawn ₦5,785, an offer of ₦5,229 answered "no deal", a walk-away she did not call
back from, then ₦6,457 answered "deal".

A second test put two browsers at one stall: both got a deal, at ₦24,383 and ₦24,382, and the contract paid the pot to
the lower one.

**From the command line** with [`test/LastPriceSepolia.ts`](test/LastPriceSepolia.ts), which plays one full round:

| Step                           | Time         | Gas                                        |
| ------------------------------ | ------------ | ------------------------------------------ |
| Open a stall (price drawn)     | 10.0 s       | 1,025,376                                  |
| Encrypt one offer              | 6.6 to 7.0 s |                                            |
| Offer transaction              | 3.8 to 9.3 s | 2,206,720 (first offer), 1,463,483 (later) |
| Decrypt the private answer     | 2.8 to 3.6 s |                                            |
| Leave (starts the reveal)      | 13.3 s       |                                            |
| Public decryption of the price | 3.3 s        |                                            |
| Close with the KMS proof       | 11.1 s       |                                            |

That run: price drawn 6,116, offers of 4,200 and 5,600 both answered "no deal", so the pot moved to the next stall.
Closed in transaction
[`0xecc412d9…`](https://sepolia.etherscan.io/tx/0xecc412d9648565ab23d179d481ea2037d2b81b94e4529cf59223d84641d81b5a). In
the same run the wallet that opened the stall asked to decrypt her price and was refused.

## Run it

Contract and tests (Node 20 or newer):

```sh
npm install
npx hardhat test            # 17 tests on the local FHEVM mock
```

A live round on Sepolia needs a funded key in `.env` (`DEPLOYER_KEY=0x…`):

```sh
npx hardhat test --network sepolia test/LastPriceSepolia.ts
```

The site:

```sh
cd frontend
npm install
npm run dev                 # http://localhost:5183, or the next free port
```

For the faucet to work locally, put a funded Sepolia key in `frontend/.env.local` as `FAUCET_KEY=0x…`. Without it you
can still play by sending a little Sepolia ETH to the game key the site shows you.

## What the tests cover

`test/LastPrice.ts` (local mock): the price stays inside the published range; an offer below it gets "no deal" and only
the player can read that; nobody can decrypt the price while the stall is open; a deal is final; three offers and no
more; closing verifies the KMS signatures and refuses a forged price; ties go to the first buyer; every answer agrees
with the price revealed at closing; the walk-away rule; a stall shuts early once every visitor has left; the entry fee
is taken once, half to the pot and half as rent; the pot is paid to the best buyer at closing, or carried to the next
stall when nobody got a deal; the order-of-play guards.

## Limits

- **One person can still play with many keys.** Each key gets three answers. Half of every entry fee is rent that never
  comes back, so walking the price up with N throwaway keys costs N half-fees even for someone who ends up winning the
  pot. On testnet that fee is free test ETH, so the cost is not real here, and the fee is a fixed amount we picked, not
  one tuned against the size of the pot.
- **Stakes are plain test ETH, not a confidential token.** The fee is the same public amount for everyone, so there is
  nothing in it to hide. The naira prices are game numbers; no naira moves.
- A round needs about a dozen seconds per transaction because of Sepolia's block time, plus the encryption and
  decryption times above.
- If a buyer joins a stall and wanders off without leaving, the others at that stall wait for closing time (seven
  minutes after it opened) before her price is opened. Playing at a fresh stall avoids this.
- The faucet is a small wallet with a per-address top-up and a simple rate limit. If it is empty the site tells you
  which address to fund yourself.

## Layout

```
contracts/LastPrice.sol      the game
test/LastPrice.ts            local tests
test/LastPriceSepolia.ts     one timed round on Sepolia
tasks/LastPrice.ts           lastprice:close, reveals and closes a stall from the command line
deploy/deploy.ts             deployment
frontend/                    the site (React, ethers, Zama relayer SDK)
frontend/api/faucet.ts       test-gas faucet
```

## License

BSD-3-Clause-Clear, as in Zama's Hardhat template this repository started from.
