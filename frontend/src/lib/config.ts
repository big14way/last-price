export const CONTRACT = "0x8231f1BE36EF728e5E9e4593e482F69E050f4404";
export const DEPLOY_BLOCK = 12323159;
/** Market Naira, the ERC-7984 confidential token deals are paid in. Deployed by the game contract (its `naira()`). */
export const NAIRA = "0x3E60E0eB4E206dA58f60e340572b652cC581d1c8";
/** What every buyer's purse starts with. Same as PURSE in the token. */
export const PURSE = 60_000;
export const CHAIN_ID = 11155111;
export const RPC_URL = "https://ethereum-sepolia-rpc.publicnode.com";
export const EXPLORER = "https://sepolia.etherscan.io";
export const REPO = "https://github.com/big14way/last-price";

/** A new stall stays open this long. It shuts earlier when every visitor has left. */
export const STALL_SECONDS = 600;
/** Do not walk into a stall that closes sooner than this. */
export const MIN_SECONDS_TO_JOIN = 150;
export const MAX_OFFERS = 3;
/** Paid with the first offer at a stall: half goes into the pot the lowest deal wins, half is stall rent. Same as ENTRY_FEE in the contract. */
export const ENTRY_FEE = 100_000_000_000_000n; // 0.0001 ETH

export const ABI = [
  "function stallCount() view returns (uint256)",
  "function stallInfo(uint256 stallId) view returns (uint32 ask, uint32 lowest, uint32 span, uint64 closesAt, uint32 visitors, uint32 gone, bool revealRequested, bool closed, uint32 floor, uint32 best, address bestBuyer)",
  "function potOf(uint256 stallId) view returns (uint256)",
  "function carry() view returns (uint256)",
  "function stallHandles(uint256 stallId) view returns (bytes32 floor, bytes32 best, bytes32 bestBuyer)",
  "function visitOf(uint256 stallId, address player) view returns (uint8 offers, bool walked, bool left, bytes32 lastAnswer, bytes32 calledBack, bytes32 paid)",
  "function openStall(uint32 ask, uint32 lowest, uint32 span, uint64 duration) returns (uint256)",
  "function offer(uint256 stallId, bytes32 encryptedOffer, bytes inputProof) payable",
  "function walkAway(uint256 stallId)",
  "function leave(uint256 stallId)",
  "function requestReveal(uint256 stallId)",
  "function closeStall(uint256 stallId, bytes abiEncodedCleartexts, bytes decryptionProof)",
  "event StallOpened(uint256 indexed stallId, uint32 ask, uint32 lowest, uint32 span, uint64 closesAt)",
  "event OfferMade(uint256 indexed stallId, address indexed player, uint8 offerNumber)",
  "event StallClosed(uint256 indexed stallId, uint32 floor, uint32 best, address bestBuyer)",
  "event PotPaid(uint256 indexed stallId, address indexed winner, uint256 amount)",
  "error BadStall()",
  "error StallShut()",
  "error StallStillOpen()",
  "error NoOffersLeft()",
  "error NothingToWalkFrom()",
  "error AlreadyWalked()",
  "error AlreadyLeft()",
  "error NeverVisited()",
  "error RevealNotRequested()",
  "error AlreadyRequested()",
  "error BadRange()",
  "error WrongFee()",
];

export const NAIRA_ABI = [
  "function hasPurse(address buyer) view returns (bool)",
  "function confidentialBalanceOf(address account) view returns (bytes32)",
];

export type Goods = {
  key: "ankara" | "tomatoes" | "sneakers" | "yam";
  name: string;
  short: string;
  ask: number;
  lowest: number;
  span: number; // a power of two: her last price is in [lowest, lowest + span)
};

/** What the trader sells. A stall's goods follow its number; the prices themselves live onchain. */
export const GOODS: Goods[] = [
  { key: "ankara", name: "Six yards of ankara", short: "ankara", ask: 18000, lowest: 6000, span: 8192 },
  { key: "tomatoes", name: "A basket of tomatoes", short: "tomatoes", ask: 36000, lowest: 16000, span: 16384 },
  { key: "sneakers", name: "A pair of canvas shoes", short: "canvas", ask: 25000, lowest: 8000, span: 16384 },
  { key: "yam", name: "Five tubers of yam", short: "yam", ask: 12000, lowest: 4000, span: 4096 },
];

export const goodsOf = (stallId: number) => GOODS[stallId % GOODS.length];

export const naira = (n: number | bigint) => "₦" + Number(n).toLocaleString("en-NG");
export const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);
