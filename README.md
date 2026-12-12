# Last Price

Last Price is a haggling game on Zama's FHEVM: every player bargains with the same market trader, her lowest price is an
encrypted onchain random number that nobody can read until her stall closes, and a deal is paid from a private purse of
an ERC-7984 confidential token.

Built for the Zama Developer Program, Mainnet Season 5 (Confidential Gaming). It runs on Ethereum Sepolia.

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

- **Play it:** https://lastpricehq.vercel.app (no wallet needed, a round takes two to four minutes)
- **Watch the pitch (2 min 27 s):** https://youtu.be/uckCdGsBlhI (a real round on the live site, waiting steps sped up)
- **Post on X:** https://x.com/Big14teru/status/2131816805526356353 (a 30-second cut of the same round)
- Game contract:
  [`0x8231f1BE36EF728e5E9e4593e482F69E050f4404`](https://sepolia.etherscan.io/address/0x8231f1BE36EF728e5E9e4593e482F69E050f4404)
  on Sepolia, source verified on
  [Sourcify](https://repo.sourcify.dev/11155111/0x8231f1BE36EF728e5E9e4593e482F69E050f4404)
- Market Naira, the ERC-7984 token deals are paid in:
  [`0x3E60E0eB4E206dA58f60e340572b652cC581d1c8`](https://sepolia.etherscan.io/address/0x3E60E0eB4E206dA58f60e340572b652cC581d1c8),
  verified on [Sourcify](https://repo.sourcify.dev/11155111/0x3E60E0eB4E206dA58f60e340572b652cC581d1c8)
- Code: [`contracts/LastPrice.sol`](contracts/LastPrice.sol), [`contracts/MarketNaira.sol`](contracts/MarketNaira.sol),
  tests in [`test/`](test), the site in [`frontend/`](frontend)
- Measured in the browser on Sepolia: a sealed offer is answered in **17 to 25 seconds** (encrypt 5 s, transaction 3 to
  14 s, private answer 7 to 9 s), and the closing reveal takes about 5 s.

## What is different

In most hidden-information games each player encrypts a secret of their own (a hand, a ship, a bid). Here the secret
belongs to nobody: the contract draws it already encrypted, so there is no dealer, server or first player who knows it,
and every buyer plays against the same number without seeing anyone else's bargaining. It is also not a guess-the-number
game: she accepts any offer at or above her price and the first one she accepts is what you pay, so going too high costs
you money, and the payment itself is an encrypted token transfer.

## Try it (no wallet, no keys)

1. Open https://lastpricehq.vercel.app and press **Start bargaining**. Three steps tick off (game key, gas money from
   the faucet, her stall) and you are at Mama Tega's stall with a line that reads "her last price is between X and Y".
   This takes about half a minute. The header shows your purse: ₦60,000, "only you can read this". Zama's public
   encryption parameters (4.6 MB) download in the background from the moment the page opens; if they are not in yet, a
   note says so and your first offer is sealed as soon as they are.
2. Type an amount inside that range and press **Offer ₦… (sealed)**. Four timed steps run (seal, send, she compares,
   your private answer), each transaction with a link to Etherscan. After 15 to 40 seconds (Sepolia's block time varies)
   she answers **deal** or **no deal**, and the range line narrows. On a deal the purse in the header drops by exactly
   what you paid.
3. Press **Walk away** once if you like. She either calls you back (you were close) or lets you go (you were not). Offer
   again; you have three offers in all.
4. Press **I'm done, open her price** (or **Open her last price** after a deal). In about a minute you see her real last
   price, how far above it you paid, who won the pot, and a **Check it yourself** panel that lists each offer next to
   the answer it got and links the closing transaction.
5. Scroll to **Today's market**: your stall is in the table, read straight from the contract.

The same rules without the site, on a local FHEVM mock, with no keys or funds (Node 20 or newer):

```sh
git clone https://github.com/big14way/last-price && cd last-price
npm install
npx hardhat test
```

You should see `21 passing` and `1 pending` (the Sepolia round, which is skipped off that network), among them "nobody
can decrypt the floor while the stall is open, not even the opener" and "refuses a closing price the KMS did not sign".

## How a round goes

1. Mama Tega opens her stall. The contract draws her **last price** (the least she will sell for) as an encrypted random
   number inside a published range. Her asking price and the range are public. Her last price is not.
2. You make up to **three sealed offers**. Each offer is encrypted in your browser. The contract compares it with her
   price under FHE and stores an encrypted answer that only you can decrypt: **deal** or **no deal**.
3. A deal is final: the first offer she accepts is the price you pay. So you want to go as low as you dare, and you only
   get three tries. You pay from your **purse**: every buyer is given ₦60,000 of Market Naira once, an ERC-7984
   confidential token. The contract moves the accepted price out of your purse as an encrypted amount (and an encrypted
   zero when she says no), so the transfer looks the same either way and only you can read what you have left. The purse
   is not refilled, so what you overpay at one stall is gone at the next.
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

| Value                                                        | Who can read it while the stall is open                 | After closing                      |
| ------------------------------------------------------------ | ------------------------------------------------------- | ---------------------------------- |
| Her last price                                               | nobody (not the opener, not the deployer, not the site) | public, verified                   |
| Your offers                                                  | nobody, the contract only sees ciphertext               | stay private                       |
| Her answer to you (deal / no deal)                           | you                                                     | stays private                      |
| Whether she called you back                                  | you                                                     | stays private                      |
| The price you paid                                           | you                                                     | public only if it is the best deal |
| Your purse (Market Naira balance)                            | you                                                     | stays private                      |
| What an offer moved from the purse                           | you (the amount is encrypted, deal or no deal)          | stays private                      |
| Best deal and best buyer                                     | nobody                                                  | public, verified                   |
| That an address made an offer, walked away or left, and when | everyone (plain events; no amount or answer in them)    | public                             |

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

## What Zama does here

| Step                    | FHEVM call                                                          | Without it                                                 |
| ----------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| Draw her price          | `FHE.randEuint32(span)` in `openStall`                              | someone would have to pick the price, and would know it    |
| Take an offer           | `FHE.fromExternal` on a ciphertext made in the browser              | offers would be readable in the mempool and copied         |
| Answer it               | `FHE.le`, `FHE.select`, `FHE.allow` to the buyer only               | every buyer would see every answer and bisect for free     |
| Pay her                 | ERC-7984 `confidentialTransferFrom` of `FHE.select(deal, offer, 0)` | payments would show who bought and at what price           |
| Keep the best deal      | `FHE.lt`, `FHE.select` over encrypted price and buyer               | the leader's price would leak while the stall is open      |
| Open the price          | `FHE.makePubliclyDecryptable`, relayer `publicDecrypt`              | the contract would have to trust whoever reports the price |
| Accept the opened price | `FHE.checkSignatures` in `closeStall`                               | a forged closing price could redirect the pot              |

## What ran where

| Claim                                                                                  | Where it ran                   | Proof                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The game and the token are deployed and their source matches                           | Sepolia                        | Sourcify, exact match: [game](https://repo.sourcify.dev/11155111/0x8231f1BE36EF728e5E9e4593e482F69E050f4404), [token](https://repo.sourcify.dev/11155111/0x3E60E0eB4E206dA58f60e340572b652cC581d1c8) |
| A full round: encrypted draw, sealed offer, encrypted payment, verified reveal         | Sepolia, from the command line | `test/LastPriceSepolia.ts`, closing tx [`0x56805334…`](https://sepolia.etherscan.io/tx/0x56805334914bd0fa324cdd0c93ec62dd68082c63111f2ba7bd22c51864a448da)                                           |
| A full round through the site, alone and with two browsers                             | Sepolia, live site             | stalls 0 and 2 in **Today's market**; stall 0 closing tx [`0x4b8d6e72…`](https://sepolia.etherscan.io/tx/0x4b8d6e72ae09cb2f62828af3117b71e01053ce552719116981fe1efe21af326a)                         |
| A deal moves exactly the price out of the purse, and only the buyer can read the purse | local mock and Sepolia         | tests "a deal moves exactly the accepted price…" and "gives every buyer one purse…"; purse 60,000 → 55,800 in the Sepolia run                                                                        |
| The opener cannot decrypt her price                                                    | local mock and Sepolia         | test "nobody can decrypt the floor while the stall is open, not even the opener"; refused in the Sepolia run                                                                                         |
| A forged closing price is rejected                                                     | local mock                     | test "refuses a closing price the KMS did not sign"                                                                                                                                                  |
| Rules, fee, pot, purse and guards                                                      | local mock                     | `npx hardhat test`, 21 passing; CI runs them on every push                                                                                                                                           |

Not done: any defence against one person playing with many keys beyond the stall rent, a pot in the confidential token
(the pot is plain test ETH), a use for the naira the trader collects, a mainnet deployment, and an outside audit. See
[Limits](#limits).

## Measured on Sepolia

All numbers are from 12 Dec 2026, on a home connection in Nigeria, against the live contract.

**In the browser.** The site times every step and shows the numbers under the game. Four offers on the live site, in two
rounds:

| Step                                    | Offer A | Offer B | Offer C | Offer D |
| --------------------------------------- | ------- | ------- | ------- | ------- |
| Encrypt the offer in the page           | 4.6 s   | 5.2 s   | 4.6 s   | 5.7 s   |
| Offer transaction confirmed             | 3.2 s   | 3.3 s   | 13.9 s  | 8.5 s   |
| Decrypt the answer and the purse (once) | 9.0 s   | 8.2 s   | 6.8 s   | 7.8 s   |

So a sealed offer is answered in 17 to 25 seconds, most of it Sepolia's block time. Public decryption of her price at
closing took 4.7 s and 5.6 s. Offer A is stall 0 of the current contract: price drawn ₦6,468, an offer of ₦8,457
answered "deal", the purse went from ₦60,000 to ₦51,543, and the stall closed in
[`0x4b8d6e72…`](https://sepolia.etherscan.io/tx/0x4b8d6e72ae09cb2f62828af3117b71e01053ce552719116981fe1efe21af326a).
[The offer transaction](https://sepolia.etherscan.io/tx/0xa9a54a751c5989ad7f021101a46112111c21cf1ea82d6e18e9c5a2c84c8a0646)
carries no amount, in its input or in its token transfer. Offers B to D are one round on the deployment just before it
(`0x95443F01Be903b9CCF5f03a125221C0C5ABfE17a`, same code; the redeploy only changed comments): ₦12,915 and ₦17,830
answered "no deal", ₦24,383 answered "deal" against a price of ₦19,519, purse ₦35,617.

The first walk into the market (key, faucet, a stall) took 30 seconds after the last change, which lets the player reach
the stall while Zama's public encryption parameters (4.6 MB) are still downloading. Before that change the walk-in
waited for the download and took 32 to 157 seconds depending on the line; on a slow line that wait now falls on the
first offer's "Seal" step instead. A whole round, from the first click to the verified result, took between 2 minutes 20
seconds and 4 minutes 30 seconds.

A second test put two browsers at one stall of the current contract (stall 2, the same site run locally): the second
buyer joined the first one's stall, both got a deal, at ₦24,383 and ₦24,382 against a price of ₦18,189, and the contract
paid the pot of 0.0001 test ETH to the lower one.

**From the command line** with [`test/LastPriceSepolia.ts`](test/LastPriceSepolia.ts), which plays one full round:

| Step                                 | Time   | Gas                                                     |
| ------------------------------------ | ------ | ------------------------------------------------------- |
| Open a stall (price drawn)           | 8.4 s  | 927,456                                                 |
| Encrypt one offer                    | 9.6 s  |                                                         |
| Offer transaction (with the payment) | 9.8 s  | 4,042,308 to 4,302,756 (first offer), 2,485,183 (later) |
| Decrypt the private answer           | 5.6 s  |                                                         |
| Decrypt the purse                    | 3.1 s  |                                                         |
| Leave (starts the reveal)            | 24.1 s |                                                         |
| Public decryption of the price       | 10.2 s |                                                         |
| Close with the KMS proof             | 9.3 s  |                                                         |

That run: price drawn 4,032, an offer of 4,200 answered "deal", the purse went from 60,000 to 55,800, and the pot was
paid in the closing transaction
[`0x56805334…`](https://sepolia.etherscan.io/tx/0x56805334914bd0fa324cdd0c93ec62dd68082c63111f2ba7bd22c51864a448da). In
the same run the wallet that opened the stall asked to decrypt her price and was refused. The first offer costs more gas
because it also hands the buyer their purse.

## Run it

Contract and tests (Node 20 or newer):

```sh
npm install
npx hardhat test            # 21 tests on the local FHEVM mock
```

A live round on Sepolia needs a funded key in `.env` (`DEPLOYER_KEY=0x…`):

```sh
npx hardhat test --network sepolia test/LastPriceSepolia.ts
```

The site:

```sh
npm run site                # installs frontend/ and serves it on http://localhost:5183, or the next free port
```

For the faucet to work locally, put a funded Sepolia key in `frontend/.env.local` as `FAUCET_KEY=0x…`. Without it you
can still play by sending a little Sepolia ETH to the game key the site shows you.

## What the tests cover

`test/LastPrice.ts` (local mock): the price stays inside the published range; an offer below it gets "no deal" and only
the player can read that; nobody can decrypt the price while the stall is open; a deal is final; three offers and no
more; closing verifies the KMS signatures and refuses a forged price; ties go to the first buyer; every answer agrees
with the price revealed at closing; the walk-away rule; a stall shuts early once every visitor has left; the entry fee
is taken once, half to the pot and half as rent; the pot is paid to the best buyer at closing, or carried to the next
stall when nobody got a deal; the order-of-play guards; every buyer gets one purse of 60,000 that only they can read and
that is not refilled; a deal moves exactly the accepted price out of the purse and later offers move nothing; an offer
the purse cannot cover is no deal even above her price; only the market can move a buyer's money without their approval.

## Limits

- **One person can still play with many keys.** Each key gets three answers. Half of every entry fee is rent that never
  comes back, so walking the price up with N throwaway keys costs N half-fees even for someone who ends up winning the
  pot. On testnet that fee is free test ETH, so the cost is not real here, and the fee is a fixed amount we picked, not
  one tuned against the size of the pot.
- **The money is play money.** Deals are paid in Market Naira, a confidential token with no value that the game mints
  (it is not the Nigerian naira). A new key gets a new purse, so the purse limits one key, not one person. The naira the
  trader collects stays in the game contract as an encrypted balance nobody can read or spend. The entry fee and the pot
  are plain test ETH: the fee is the same public amount for everyone, so there is nothing in it to hide.
- **The market is a built-in operator of its own token.** That is what lets a deal be paid inside the offer transaction
  with no approval step. It can only move the amount of an offer the trader accepted, and only from the buyer who made
  it (see `offer` in the contract), but it is a power an ordinary token would not give a game.
- **The first offer is slow on a slow connection**, because the browser has to finish downloading Zama's public
  encryption parameters before it can seal an offer.
- An abandoned stall keeps its price sealed and its pot unpaid until somebody presses "Open her price" in the market
  table after closing time. Anyone can; nothing does it automatically.
- A round needs about a dozen seconds per transaction because of Sepolia's block time, plus the encryption and
  decryption times above.
- If a buyer joins a stall and wanders off without leaving, the others at that stall wait for closing time (ten minutes
  after it opened) before her price is opened. Playing at a fresh stall avoids this.
- The faucet is a small wallet with a per-address top-up and a simple rate limit. If it is empty the site tells you
  which address to fund yourself.

## How this meets the brief

The requirements and criteria are quoted from the
[Season 5 page](https://www.zama.org/post/zama-developer-program-mainnet-season-5-confidential-gaming).

| The brief asks for                                                       | Where it is met                                                                          |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| "a game built on the Zama Protocol and deployed to Sepolia testnet"      | contract `0x8231…4404` on Sepolia, [What Zama does here](#what-zama-does-here)           |
| "Smart contract and frontend"                                            | [`contracts/LastPrice.sol`](contracts/LastPrice.sol), [`frontend/`](frontend), live site |
| "Clear documentation"                                                    | this file; comments on every function in the contract                                    |
| Gameplay and UX: "Is the game fun and intuitive?"                        | [Try it](#try-it-no-wallet-no-keys): no wallet, three offers, one walk-away              |
| Confidentiality design: "Would the game break if the state were public?" | [Why it needs encryption](#why-it-needs-encryption)                                      |
| Fairness: randomness generated onchain, players can verify outcomes      | [Fairness](#fairness); the **Check it yourself** panel after every round                 |
| Functionality: a full round can be played and verified on Sepolia        | [What ran where](#what-ran-where), [Measured on Sepolia](#measured-on-sepolia)           |
| Code quality: clean, well-tested, documented                             | [What the tests cover](#what-the-tests-cover), 21 tests plus a live Sepolia round        |

The submission form adds these to the list:

| The form asks for                                                             | Where it is met                                                                                  |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| "Uses ERC-7984 confidential tokens (where applicable)"                        | [`contracts/MarketNaira.sol`](contracts/MarketNaira.sol): deals are paid from an encrypted purse |
| "Only the right players can decrypt the values relevant to them"              | the table in [Why it needs encryption](#why-it-needs-encryption); tests on who can read what     |
| "Demonstrates a game that could not exist on a transparent chain"             | [Why it needs encryption](#why-it-needs-encryption)                                              |
| The disclaimer "This project is not audited, endorsed or operated by Zama. …" | top of this file and the foot of the site                                                        |

## Layout

```
contracts/LastPrice.sol      the game
contracts/MarketNaira.sol    the ERC-7984 token buyers pay in
test/LastPrice.ts            local tests
test/LastPriceSepolia.ts     one timed round on Sepolia
tasks/LastPrice.ts           lastprice:close, reveals and closes a stall from the command line
deploy/deploy.ts             deployment
scripts/verify-sourcify.py   verifies both contracts on Sourcify
frontend/                    the site (React, ethers, Zama relayer SDK)
frontend/api/faucet.ts       test-gas faucet
```

## License

BSD-3-Clause-Clear, as in Zama's Hardhat template this repository started from.
