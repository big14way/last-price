import { hexlify, type Wallet } from "ethers";
import { CONTRACT, NAIRA, RPC_URL } from "./config";
import { sleep } from "./chain";

/* Zama's relayer SDK, served from this site (public/relayer-sdk.js with its two WASM files). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sdk = any;
declare global {
  interface Window {
    relayerSDK?: Sdk;
  }
}

let instance: Promise<Sdk> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load Zama's encryption library."));
    document.head.appendChild(s);
  });
}

/** Loads the WASM, fetches the network's public FHE key and returns a ready instance. Safe to call often. */
export function fhe(): Promise<Sdk> {
  if (!instance) {
    instance = (async () => {
      if (!window.relayerSDK) await loadScript("/relayer-sdk.js");
      const sdk = window.relayerSDK;
      await sdk.initSDK();
      return sdk.createInstance({ ...sdk.SepoliaConfig, network: RPC_URL });
    })().catch((e) => {
      instance = null;
      throw e;
    });
  }
  return instance;
}

/** Encrypts an offer in the browser. The plain number never leaves this page. */
export async function sealOffer(amount: number, player: string): Promise<{ handle: string; proof: string }> {
  const inst = await fhe();
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const input = inst.createEncryptedInput(CONTRACT, player);
      input.add32(amount);
      const { handles, inputProof } = await input.encrypt();
      return { handle: hexlify(handles[0]), proof: hexlify(inputProof) };
    } catch (e) {
      last = e; // the relayer checks the proof of the sealed offer; a dropped connection is worth another try
      await sleep(2000);
    }
  }
  throw last;
}

type Session = {
  address: string;
  publicKey: string;
  privateKey: string;
  signature: string;
  start: number;
  days: number;
};
let session: Session | null = null;

/** One signed permission, kept in memory, lets this player's key read this player's answers. */
async function sessionFor(w: Wallet): Promise<Session> {
  if (session && session.address === w.address) return session;
  const inst = await fhe();
  const kp = inst.generateKeypair();
  const start = Math.floor(Date.now() / 1000) - 60;
  const days = 7;
  const eip712 = inst.createEIP712(kp.publicKey, [CONTRACT, NAIRA], start, days);
  const signature = await w.signTypedData(
    eip712.domain,
    { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
    eip712.message,
  );
  session = { address: w.address, publicKey: kp.publicKey, privateKey: kp.privateKey, signature, start, days };
  return session;
}

/**
 * Decrypts values only this player is allowed to read: the trader's answers and the price paid (held by the
 * game contract) and the purse (a balance held by the token). `purseHandles` are the ones that belong to the token.
 */
export async function readPrivate(
  w: Wallet,
  handles: string[],
  purseHandles: string[] = [],
): Promise<(bigint | boolean | string)[]> {
  const inst = await fhe();
  const s = await sessionFor(w);
  let last: unknown;
  for (let i = 0; i < 6; i++) {
    try {
      const res = await inst.userDecrypt(
        handles.map((handle) => ({ handle, contractAddress: purseHandles.includes(handle) ? NAIRA : CONTRACT })),
        s.privateKey,
        s.publicKey,
        s.signature.replace("0x", ""),
        [CONTRACT, NAIRA],
        w.address,
        s.start,
        s.days,
      );
      const byKey = new Map(Object.entries(res).map(([k, v]) => [k.toLowerCase(), v as bigint | boolean | string]));
      return handles.map((h) => {
        const v = byKey.get(h.toLowerCase());
        if (v === undefined) throw new Error("The answer came back without this value.");
        return v;
      });
    } catch (e) {
      last = e;
      await sleep(2500 + i * 1500); // the coprocessor may still be computing the answer
    }
  }
  throw last;
}

export type Revealed = { floor: number; best: number; bestBuyer: string; cleartexts: string; proof: string };

/**
 * Asks Zama's KMS to decrypt values the contract has marked as public, with the signatures to prove it.
 * The handles are read again on every try: a node that is a block behind returns the handles from before the
 * last offer, and those were never made public.
 */
export async function readPublic(getHandles: () => Promise<[string, string, string]>): Promise<Revealed> {
  const inst = await fhe();
  let last: unknown;
  for (let i = 0; i < 12; i++) {
    try {
      const handles = await getHandles();
      const res = await inst.publicDecrypt(handles);
      const byKey = new Map(Object.entries(res.clearValues).map(([k, v]) => [k.toLowerCase(), v]));
      return {
        floor: Number(byKey.get(handles[0].toLowerCase())),
        best: Number(byKey.get(handles[1].toLowerCase())),
        bestBuyer: String(byKey.get(handles[2].toLowerCase())),
        cleartexts: res.abiEncodedClearValues,
        proof: res.decryptionProof,
      };
    } catch (e) {
      last = e;
      await sleep(3000); // the gateway needs a moment to see that the values became public
    }
  }
  throw last;
}

export const ZERO_HANDLE = "0x" + "00".repeat(32);
