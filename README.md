# Last Price

Last Price is a haggling game on Zama's FHEVM: every player bargains with the same market trader, and her lowest price
is an encrypted onchain random number that nobody can read until her stall closes.

Built for the Zama Developer Program, Mainnet Season 5 (Confidential Gaming). It runs on Ethereum Sepolia.

- **Play it:** https://lastpricehq.vercel.app (no wallet needed, a round takes about two minutes)
- Contract:
  [`0xDE3DE3c0a9d9181439b6cA919019de5d228a6018`](https://sepolia.etherscan.io/address/0xDE3DE3c0a9d9181439b6cA919019de5d228a6018)
  on Sepolia, source verified on
  [Sourcify](https://repo.sourcify.dev/11155111/0xDE3DE3c0a9d9181439b6cA919019de5d228a6018)
- Code: [`contracts/LastPrice.sol`](contracts/LastPrice.sol), tests in [`test/`](test), the site in
  [`frontend/`](frontend)
- Measured in the browser on Sepolia: a sealed offer is answered in **about 15 seconds** (encrypt 4.5 s, transaction 4.9
  s, private answer 5.5 s); the closing reveal takes 4 s.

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
   decrypted in public, and the contract checks the decryption before it accepts the result. The lowest deal wins the
   stall.

There is no wallet to install. The site makes a key in your browser and a small faucet gives it test gas.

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
- **Answers can be audited afterwards.** Once the price is public, the site lists each of your offers next to the answer
  you got, so you can see that every "no deal" was below it and every "deal" was not.

## Measured on Sepolia

All numbers are from 12 Dec 2026, on a home connection in Nigeria, against the live contract.

**In the browser** (the site times every step and shows the numbers under the game). One round on stall 1:

| Step                          | Offer 1 | Offer 2 | Offer 3 |
| ----------------------------- | ------- | ------- | ------- |
| Encrypt the offer in the page | 4.5 s   | 4.6 s   | 4.0 s   |
| Offer transaction confirmed   | 4.9 s   | 13.6 s  | 7.1 s   |
| Decrypt the private answer    | 5.5 s   | 3.6 s   | 6.3 s   |

Public decryption of her price at closing took 4.0 s. Walking into the market for the first time (key, faucet, loading
the encryption, opening a stall) took 28 s. That round: price drawn ₦29,723, offers of ₦20,915 and ₦25,830 answered "no
deal", ₦32,383 answered "deal".

**From the command line** with [`test/LastPriceSepolia.ts`](test/LastPriceSepolia.ts), which plays one full round:

| Step                           | Time         | Gas                    |
| ------------------------------ | ------------ | ---------------------- |
| Open a stall (price drawn)     | 15.0 s       | 1,021,053              |
| Encrypt one offer              | 6.5 to 7.2 s |                        |
| Offer transaction              | 23 to 35 s   | 1,461,350 to 1,977,963 |
| Decrypt the private answer     | 2.8 to 5.4 s |                        |
| Leave (starts the reveal)      | 4.2 s        |                        |
| Public decryption of the price | 3.3 s        |                        |
| Close with the KMS proof       | 5.7 s        |                        |

That run: price drawn 5,028, first offer 4,200 answered "no deal", second offer 5,600 answered "deal", closed in
transaction
[`0x589d9b89…`](https://sepolia.etherscan.io/tx/0x589d9b899a2729aeb49fcaa255499312f58bae5bfb94459ef565cecf0d5a1cbb). The
script waits longer between polls than the site does, which is why its transactions look slower.

## Run it

Contract and tests (Node 20 or newer):

```sh
npm install
npx hardhat test            # 14 tests on the local FHEVM mock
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
with the price revealed at closing; the walk-away rule; a stall shuts early once every visitor has left; the
order-of-play guards.

## Limits

- **Entry is free on testnet, so one person can probe with many keys.** Each key gets three answers, and enough
  throwaway keys could walk the price up one step at a time. With real stakes each visit would pay an entry fee in a
  confidential token (ERC-7984), which makes that walk cost more than it wins. That is not built.
- The game is play money. Nothing is paid out to the winner yet.
- A round needs about a dozen seconds per transaction because of Sepolia's block time, plus the encryption and
  decryption times above.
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
