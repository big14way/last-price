import { useCallback, useEffect, useRef, useState } from "react";
import type { Wallet } from "ethers";
import {
  MIN_BALANCE,
  askFaucet,
  balanceOf,
  forgetPlayerKey,
  hasPlayerKey,
  nairaReader,
  playerWallet,
  provider,
  readUntil,
  reader,
  retry,
  revertName,
  send,
  sleep,
} from "./chain";
import {
  CONTRACT,
  DEPLOY_BLOCK,
  ENTRY_FEE,
  GOODS,
  MAX_OFFERS,
  MIN_SECONDS_TO_JOIN,
  PURSE,
  STALL_SECONDS,
  naira,
} from "./config";
import { ZERO_HANDLE, fhe, readPrivate, readPublic, sealOffer } from "./fhe";

export type Stall = {
  id: number;
  ask: number;
  lowest: number;
  span: number;
  closesAt: number;
  visitors: number;
  gone: number;
  revealRequested: boolean;
  closed: boolean;
  floor: number;
  best: number;
  bestBuyer: string;
  pot: bigint; // entry fees at stake, in wei
};

export type OfferRec = { amount: number | null; deal: boolean | null; tx?: string };

/** What only this browser knows about a visit: the amounts offered and the answers it decrypted. */
export type Notes = {
  offers: OfferRec[];
  calledBack: boolean | null;
  walkAt?: number; // how many offers had been made when the player walked away
  paid: number | null; // price paid, when it had to be recovered from the chain
  openTx?: string;
  walkTx?: string;
  leaveTx?: string;
  closeTx?: string;
};

export type Visit = { offers: number; walked: boolean; left: boolean };

export type Step = {
  label: string;
  note?: string;
  link?: string;
  state: "todo" | "doing" | "done";
  startedAt?: number;
  ms?: number;
};
export type Busy = { kind: "enter" | "offer" | "walk" | "settle"; title: string; steps: Step[] };
export type Moment = "hello" | "ready" | "nodeal" | "deal" | "callback" | "nocallback" | "leaving" | "closed";

export type Game = {
  address: string | null;
  balance: bigint | null;
  fheReady: boolean; // Zama's encryption (WASM and the network's public parameters) has finished loading
  purse: number | null; // Market Naira left, decrypted with this player's key; null until it has been read
  stall: Stall | null; // the stall this player is at
  next: Stall | null; // an open stall a newcomer would walk into
  visit: Visit;
  notes: Notes;
  entered: boolean;
  busy: Busy | null;
  error: string | null;
  moment: Moment;
  ledger: Stall[];
  timings: Record<string, number>;
};

const emptyNotes = (): Notes => ({ offers: [], calledBack: null, paid: null });
const emptyVisit = (): Visit => ({ offers: 0, walked: false, left: false });

const notesKey = (id: number, address: string) => `lastprice:${CONTRACT}:${id}:${address.toLowerCase()}`;
function loadNotes(id: number, address: string): Notes {
  try {
    const raw = localStorage.getItem(notesKey(id, address));
    if (raw) return { ...emptyNotes(), ...JSON.parse(raw) };
  } catch {
    /* fall through */
  }
  return emptyNotes();
}
const saveNotes = (id: number, address: string, n: Notes) =>
  localStorage.setItem(notesKey(id, address), JSON.stringify(n));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toStall(id: number, r: any, pot: bigint): Stall {
  return {
    id,
    ask: Number(r.ask),
    lowest: Number(r.lowest),
    span: Number(r.span),
    closesAt: Number(r.closesAt),
    visitors: Number(r.visitors),
    gone: Number(r.gone),
    revealRequested: r.revealRequested,
    closed: r.closed,
    floor: Number(r.floor),
    best: Number(r.best),
    bestBuyer: r.bestBuyer,
    pot,
  };
}

export const fetchStall = async (id: number) => {
  const [info, pot] = await retry(() => Promise.all([reader.stallInfo(id), reader.potOf(id)]));
  return toStall(id, info, pot as bigint);
};

async function fetchVisit(id: number, address: string) {
  const v = await retry(() => reader.visitOf(id, address));
  return {
    visit: { offers: Number(v.offers), walked: v.walked, left: v.left } as Visit,
    lastAnswer: v.lastAnswer as string,
    calledBack: v.calledBack as string,
    paid: v.paid as string,
  };
}

/** The player's purse as the token stores it: an encrypted balance handle, once the purse has been given. */
async function fetchPurse(address: string) {
  const [has, handle] = await retry(() =>
    Promise.all([nairaReader.hasPurse(address), nairaReader.confidentialBalanceOf(address)]),
  );
  return { has: has as boolean, handle: handle as string };
}

async function fetchLedger(): Promise<Stall[]> {
  const count = Number(await retry(() => reader.stallCount()));
  const ids = Array.from({ length: Math.min(count, 12) }, (_, i) => count - 1 - i);
  return Promise.all(ids.map(fetchStall));
}

const nowSec = () => Math.floor(Date.now() / 1000);
const joinable = (s: Stall) => !s.revealRequested && s.closesAt - nowSec() > MIN_SECONDS_TO_JOIN;

function friendly(e: unknown): string {
  const name = revertName(e);
  if (name === "StallShut") return "Her stall closed before that went through.";
  if (name === "NoOffersLeft") return "You have used your three offers.";
  if (name === "AlreadyLeft") return "You already left this stall.";
  if (name) return `The contract refused: ${name}.`;
  const code = (e as { code?: string })?.code;
  if (code === "CALL_EXCEPTION") return "That transaction failed onchain. Nothing was lost. Try again.";
  if (code === "INSUFFICIENT_FUNDS") return "Your game key ran out of gas money. Reload the page to top it up.";
  const msg = (e as Error)?.message ?? String(e);
  if (/fetch|network|timeout|ENOTFOUND|Failed to/i.test(msg))
    return "The network dropped. Check your connection and try again.";
  return msg.length > 180 ? msg.slice(0, 180) + "…" : msg;
}

export function useGame() {
  const [g, setG] = useState<Game>({
    address: hasPlayerKey() ? playerWallet().address : null,
    balance: null,
    fheReady: false,
    purse: null,
    stall: null,
    next: null,
    visit: emptyVisit(),
    notes: emptyNotes(),
    entered: false,
    busy: null,
    error: null,
    moment: "hello",
    ledger: [],
    timings: {},
  });
  const ref = useRef(g);
  ref.current = g;
  const lock = useRef(false);
  const settleFailed = useRef(0);

  const patch = useCallback((p: Partial<Game>) => setG((prev) => ({ ...prev, ...p })), []);

  /** Shows a list of steps and times each one, so the waiting explains what the chain is doing. */
  const runner = useCallback(
    (kind: Busy["kind"], title: string, steps: Step[]) => {
      const list = steps.map((s) => ({ ...s }));
      const push = () => patch({ busy: { kind, title, steps: list.map((s) => ({ ...s })) } });
      push();
      return {
        start(i: number, extra?: Partial<Step>) {
          Object.assign(list[i], extra, { state: "doing", startedAt: Date.now() });
          push();
        },
        note(i: number, extra: Partial<Step>) {
          Object.assign(list[i], extra);
          push();
        },
        done(i: number, extra?: Partial<Step>) {
          const ms = list[i].startedAt ? Date.now() - list[i].startedAt! : 0;
          Object.assign(list[i], extra, { state: "done", ms });
          push();
          return ms;
        },
      };
    },
    [patch],
  );

  const time = useCallback(
    (key: string, ms: number) => setG((prev) => ({ ...prev, timings: { ...prev.timings, [key]: ms } })),
    [],
  );

  const refresh = useCallback(async () => {
    const ledger = await fetchLedger();
    const cur = ref.current;
    const stall = cur.stall ? (ledger.find((s) => s.id === cur.stall!.id) ?? cur.stall) : null;
    // A stall worth joining: still open with time left, and somebody is already bargaining there.
    const next = ledger.find((s) => joinable(s) && s.visitors > 0 && s.id !== cur.stall?.id) ?? null;
    const balance = cur.address ? await balanceOf(cur.address) : null;
    patch({ ledger, stall, next, balance });
    return { ledger, next };
  }, [patch]);

  /** Reads the purse with the player's key. Before the first offer there is no purse onchain yet: it comes with it. */
  const purseHandle = useRef("");
  const refreshPurse = useCallback(
    async (w: Wallet) => {
      const p = await fetchPurse(w.address);
      if (!p.has || p.handle === ZERO_HANDLE) {
        patch({ purse: PURSE });
        return;
      }
      if (p.handle === purseHandle.current && ref.current.purse != null) return;
      const [left] = (await readPrivate(w, [p.handle], [p.handle])) as [bigint];
      purseHandle.current = p.handle;
      patch({ purse: Number(left) });
    },
    [patch],
  );

  /** Sits the player down at a stall and restores what this browser remembers about the visit. */
  const sitAt = useCallback(
    async (w: Wallet, stall: Stall, extra?: Partial<Notes>) => {
      const onchain = await fetchVisit(stall.id, w.address);
      let notes = { ...loadNotes(stall.id, w.address), ...extra };
      if (onchain.visit.offers > notes.offers.length) {
        // Offers were made that this browser has no record of (a reload mid-move, or another tab).
        const [last, paid] = (await readPrivate(w, [onchain.lastAnswer, onchain.paid])) as [boolean, bigint];
        const offers = [...notes.offers];
        while (offers.length < onchain.visit.offers) offers.push({ amount: null, deal: null });
        offers[offers.length - 1] = { ...offers[offers.length - 1], deal: last };
        notes = { ...notes, offers, paid: Number(paid) };
      }
      saveNotes(stall.id, w.address, notes);
      patch({ stall, visit: onchain.visit, notes, entered: true });
      refreshPurse(w).catch(() => {}); // in the background: it is not needed to start bargaining
    },
    [patch, refreshPurse],
  );

  // First load: warm up the encryption library, read the market, and pick up an unfinished visit.
  useEffect(() => {
    fhe()
      .then(() => {
        time("load", performance.now());
        patch({ fheReady: true });
      })
      .catch(() => {});
    (async () => {
      try {
        const { ledger } = await refresh();
        if (!hasPlayerKey()) return;
        const w = playerWallet();
        refreshPurse(w).catch(() => {});
        for (const s of ledger.slice(0, 4)) {
          if (s.closed) continue;
          const v = await fetchVisit(s.id, w.address);
          if (v.visit.offers > 0) {
            await sitAt(w, s);
            patch({ moment: "ready" });
            return;
          }
        }
      } catch {
        /* the next poll will try again */
      }
    })();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") refresh().catch(() => {});
    }, 7000);
    return () => clearInterval(t);
  }, [refresh, sitAt, patch]);

  const guarded = useCallback(
    async (fn: () => Promise<void>) => {
      if (lock.current) return;
      lock.current = true;
      patch({ error: null });
      try {
        await fn();
      } catch (e) {
        console.error(e);
        patch({ error: friendly(e) });
        refresh().catch(() => {});
      } finally {
        lock.current = false;
        patch({ busy: null });
      }
    },
    [patch, refresh],
  );

  /**
   * Walk up to a stall: make a key, get gas money, load the encryption, then either join the open stall
   * `joinId` or open a fresh one (the default, so a round never waits on a stranger who wandered off).
   */
  const enter = useCallback(
    (joinId?: number) =>
      guarded(async () => {
        const run = runner("enter", "Walking into the market", [
          { label: "Make your game key", note: "Made in this browser. No wallet to install.", state: "todo" },
          { label: "Get gas money from our faucet", note: "A little Sepolia test ETH, free.", state: "todo" },
          { label: joinId != null ? "Join the stall" : "She sets up and picks her secret price", state: "todo" },
        ]);

        run.start(0);
        const w = playerWallet();
        patch({ address: w.address });
        run.done(0, { note: `Your key: ${w.address.slice(0, 10)}… It stays in this browser.` });

        run.start(1);
        let balance = await balanceOf(w.address);
        let openedForUs: string | undefined; // a stall the faucet opened while it sent the gas money
        if (balance < MIN_BALANCE) {
          const asked = await askFaucet(w.address, joinId == null);
          openedForUs = asked.openHash;
          const until = Date.now() + 90_000;
          while (balance < MIN_BALANCE && Date.now() < until) {
            await sleep(2500);
            balance = await balanceOf(w.address);
          }
          if (balance < MIN_BALANCE) {
            throw new Error(
              `No gas money arrived${asked.ok ? "" : ` (${asked.reason})`}. You can send a little Sepolia ETH to ${w.address} and try again.`,
            );
          }
        }
        patch({ balance });
        run.done(1, { note: "You have gas money." });

        // Zama's encryption keeps loading in the background (it started when the page opened). The player can look
        // at the stall and type an offer meanwhile; sealing the first offer waits for it.
        run.start(2);
        const { ledger } = await refresh();
        const target = joinId != null ? ledger.find((s) => s.id === joinId && joinable(s)) : undefined;
        if (target) {
          run.done(2, {
            note: `Stall ${target.id} is open, with ${target.visitors} ${target.visitors === 1 ? "buyer" : "buyers"} so far.`,
          });
          await sitAt(w, target);
        } else {
          const count = Number(await retry(() => reader.stallCount()));
          const goods = GOODS[count % GOODS.length];
          run.note(2, {
            label: "She sets up and picks her secret price",
            note: "The chain draws a random number and encrypts it. Nobody sees it.",
          });
          if (joinId != null)
            run.note(2, {
              note: "That stall has just closed, so she opens a fresh one. The chain draws a new secret price.",
            });
          let openTx = "";
          let rc = null;
          if (openedForUs) {
            run.note(2, { link: openedForUs });
            rc = await provider.waitForTransaction(openedForUs, 1, 45_000).catch(() => null);
            if (rc?.status === 1) openTx = openedForUs;
            else rc = null;
          }
          if (!rc) {
            rc = await send(w, "openStall", [goods.ask, goods.lowest, goods.span, STALL_SECONDS], (h) => {
              openTx = h;
              run.note(2, { link: h });
            });
          }
          let id = count;
          for (const log of rc.logs) {
            try {
              const parsed = reader.interface.parseLog(log);
              if (parsed?.name === "StallOpened") id = Number(parsed.args.stallId);
            } catch {
              /* not ours */
            }
          }
          const stall = await readUntil(
            () => fetchStall(id).catch(() => null),
            (s) => !!s,
          );
          time("open", run.done(2));
          await sitAt(w, stall!, { openTx });
        }
        patch({ moment: "ready" });
        refresh().catch(() => {});
      }),
    [guarded, runner, patch, refresh, sitAt, time],
  );

  /** One sealed offer: encrypt here, compare onchain under FHE, decrypt the answer with this player's key only. */
  const offer = useCallback(
    (amount: number) =>
      guarded(async () => {
        const { stall, visit, notes } = ref.current;
        if (!stall) return;
        const w = playerWallet();
        const run = runner("offer", `Offering ${naira(amount)}`, [
          {
            label: "Seal your offer",
            note: ref.current.fheReady
              ? "Encrypted in your browser. The number itself never leaves this page."
              : "Zama's encryption is finishing its download, then your offer is encrypted in this page.",
            state: "todo",
          },
          { label: "Hand it to her", note: "A transaction on Sepolia carries the sealed offer.", state: "todo" },
          {
            label: "She compares it with her hidden price",
            note: "The contract compares two encrypted numbers. If it is a deal, your purse pays her an encrypted amount.",
            state: "todo",
          },
          {
            label: "Read her answer",
            note: "Only your key can decrypt it, and what is left in your purse.",
            state: "todo",
          },
        ]);

        run.start(0);
        const sealed = await sealOffer(amount, w.address);
        time("seal", run.done(0));
        if (!ref.current.fheReady) patch({ fheReady: true });

        run.start(1);
        let hash = "";
        const pending = send(
          w,
          "offer",
          [stall.id, sealed.handle, sealed.proof],
          (h) => {
            hash = h;
            run.done(1, { link: h });
            run.start(2);
          },
          { value: visit.offers === 0 ? ENTRY_FEE : 0n }, // the first offer carries the entry fee into the pot
        );
        await pending;
        time("offerTx", run.done(2));

        run.start(3);
        const made = visit.offers + 1;
        const v = await readUntil(
          () => fetchVisit(stall.id, w.address),
          (x) => x.visit.offers >= made,
        );
        // Every offer writes a new encrypted balance, deal or not. Her answer and what is left in the purse are
        // decrypted in one request. If the new balance cannot be found, the answer is read alone.
        const before = purseHandle.current;
        const p = await readUntil(
          () => fetchPurse(w.address),
          (x) => x.has && x.handle !== ZERO_HANDLE && x.handle !== before,
          6,
        ).catch(() => null);
        const fresh = !!p && p.has && p.handle !== ZERO_HANDLE && p.handle !== before;
        let deal: boolean;
        if (fresh) {
          const [d, left] = (await readPrivate(w, [v.lastAnswer, p.handle], [p.handle])) as [boolean, bigint];
          deal = d;
          purseHandle.current = p.handle;
          patch({ purse: Number(left) });
        } else {
          [deal] = (await readPrivate(w, [v.lastAnswer])) as [boolean];
          refreshPurse(w).catch(() => {});
        }
        time("answer", run.done(3));

        const next: Notes = { ...notes, offers: [...notes.offers, { amount, deal, tx: hash }] };
        saveNotes(stall.id, w.address, next);
        patch({ visit: v.visit, notes: next, moment: deal ? "deal" : "nodeal" });
      }),
    [guarded, runner, patch, time, refreshPurse],
  );

  /** Turn your back once. She calls you back only if your last offer was close to her price. */
  const walk = useCallback(
    () =>
      guarded(async () => {
        const { stall, notes } = ref.current;
        if (!stall) return;
        const w = playerWallet();
        const run = runner("walk", "Walking away", [
          { label: "Turn your back", note: "One transaction. You can do this once per stall.", state: "todo" },
          {
            label: "Listen for her voice",
            note: "Whether she calls you back is encrypted too. Only you can read it.",
            state: "todo",
          },
        ]);
        run.start(0);
        let hash = "";
        await send(w, "walkAway", [stall.id], (h) => {
          hash = h;
          run.note(0, { link: h });
        });
        run.done(0);
        run.start(1);
        const v = await readUntil(
          () => fetchVisit(stall.id, w.address),
          (x) => x.visit.walked && x.calledBack !== ZERO_HANDLE,
        );
        const [called] = (await readPrivate(w, [v.calledBack])) as [boolean];
        run.done(1);
        const next: Notes = { ...notes, calledBack: called, walkAt: v.visit.offers, walkTx: hash };
        saveNotes(stall.id, w.address, next);
        patch({ visit: v.visit, notes: next, moment: called ? "callback" : "nocallback" });
      }),
    [guarded, runner, patch],
  );

  /**
   * Finish the round: leave the stall (which shuts it once everyone has left), let Zama's KMS decrypt
   * her price in public, and have the contract check the KMS signatures before it accepts the numbers.
   */
  const settle = useCallback(
    () =>
      guarded(async () => {
        const start = ref.current;
        if (!start.stall) return;
        const w = playerWallet();
        const id = start.stall.id;
        let stall = await fetchStall(id);
        let notes = start.notes;
        const mustLeave =
          !start.visit.left && start.visit.offers > 0 && !stall.revealRequested && stall.closesAt > nowSec() + 20;
        // True when this browser is the natural one to close the stall: its leaving shut it, or it is still
        // at the stall at closing time. A buyer who left earlier lets the others go first.
        let iShutIt = !mustLeave && !start.visit.left;
        const run = runner("settle", "Closing the stall", [
          {
            label: mustLeave ? "Tell her you are done" : "Closing time",
            note: "When every buyer has left, the stall shuts.",
            state: "todo",
          },
          {
            label: "Zama's KMS opens her price",
            note: "The key holders decrypt her price and the best deal, and sign them.",
            state: "todo",
          },
          {
            label: "The contract checks the signatures",
            note: "It refuses any number the KMS did not sign.",
            state: "todo",
          },
        ]);

        run.start(0);
        if (mustLeave) {
          try {
            let hash = "";
            await send(w, "leave", [id], (h) => {
              hash = h;
              run.note(0, { link: h });
            });
            notes = { ...notes, leaveTx: hash };
            saveNotes(id, w.address, notes);
            patch({ visit: { ...start.visit, left: true }, notes, moment: "leaving" });
          } catch (e) {
            if (revertName(e) !== "StallShut" && revertName(e) !== "AlreadyLeft") throw e;
          }
          stall = await readUntil(
            () => fetchStall(id),
            (s) => s.gone > start.stall!.gone || s.revealRequested,
            8,
          );
          iShutIt = stall.revealRequested;
          patch({ stall });
        }
        if (!stall.revealRequested) {
          if (stall.closesAt > nowSec()) {
            // Other buyers are still bargaining. The reveal waits for them or for closing time.
            run.done(0, { note: "Others are still bargaining. Her price opens when they finish or at closing time." });
            return;
          }
          try {
            await send(w, "requestReveal", [id], (h) => run.note(0, { link: h }));
          } catch (e) {
            if (revertName(e) !== "AlreadyRequested") throw e;
          }
          stall = await readUntil(
            () => fetchStall(id),
            (s) => s.revealRequested,
          );
        }
        run.done(0);

        if (!stall.closed && !iShutIt) {
          // Another buyer's leaving shut the stall, and their browser is already closing it. Give it a head
          // start, so two browsers do not both pay to submit the same proof.
          run.start(1, { note: "The last buyer out is closing the stall." });
          for (let i = 0; i < 6 && !stall.closed; i++) {
            await sleep(2500);
            stall = await fetchStall(id);
          }
        }
        if (!stall.closed) {
          run.start(1);
          const revealed = await readPublic(async () => {
            const h = await retry(() => reader.stallHandles(id));
            return [h.floor, h.best, h.bestBuyer];
          });
          time(
            "reveal",
            run.done(1, { note: `Her last price was ${naira(revealed.floor)}. Now the contract checks it.` }),
          );

          run.start(2);
          try {
            let hash = "";
            await send(w, "closeStall", [id, revealed.cleartexts, revealed.proof], (x) => {
              hash = x;
              run.note(2, { link: x });
            });
            notes = { ...notes, closeTx: hash };
            saveNotes(id, w.address, notes);
          } catch (e) {
            // Fine if somebody else closed it first, whether the node refused our call or it failed in the block.
            if (!(await fetchStall(id).catch(() => null))?.closed && revertName(e) !== "StallShut") throw e;
          }
          stall = await readUntil(
            () => fetchStall(id),
            (s) => s.closed,
          );
          time("close", run.done(2));
        }
        settleFailed.current = 0;
        patch({ stall, notes, moment: "closed" });
        refresh().catch(() => {});
      }),
    [guarded, runner, patch, refresh, time],
  );

  // The reveal starts by itself once this player's stall has shut (everyone left, or closing time passed).
  useEffect(() => {
    const { stall, entered, busy, visit } = g;
    if (!stall || !entered || busy || stall.closed || visit.offers === 0) return;
    const due = stall.revealRequested || stall.closesAt <= nowSec();
    if (!due || settleFailed.current >= 2) return;
    settleFailed.current++;
    settle();
  }, [g, settle]);

  /** Opens the price of a stall whose closing time passed with nobody left to do it. Anyone may. */
  const openStale = useCallback(
    (id: number) =>
      guarded(async () => {
        const run = runner("settle", `Opening the price of stall ${id}`, [
          { label: "Gas money and encryption", state: "todo" },
          { label: "Ask for the reveal", note: "Closing time has passed, so anyone may ask.", state: "todo" },
          {
            label: "Zama's KMS opens her price",
            note: "The key holders decrypt her price and the best deal, and sign them.",
            state: "todo",
          },
          {
            label: "The contract checks the signatures",
            note: "It refuses any number the KMS did not sign.",
            state: "todo",
          },
        ]);
        run.start(0);
        const w = playerWallet();
        patch({ address: w.address });
        let balance = await balanceOf(w.address);
        if (balance < MIN_BALANCE) {
          await askFaucet(w.address);
          const until = Date.now() + 90_000;
          while (balance < MIN_BALANCE && Date.now() < until) {
            await sleep(2500);
            balance = await balanceOf(w.address);
          }
          if (balance < MIN_BALANCE)
            throw new Error(`No gas money arrived. You can send a little Sepolia ETH to ${w.address} and try again.`);
        }
        await fhe();
        run.done(0);

        run.start(1);
        let stall = await fetchStall(id);
        if (!stall.revealRequested) {
          try {
            await send(w, "requestReveal", [id], (h) => run.note(1, { link: h }));
          } catch (e) {
            if (revertName(e) !== "AlreadyRequested") throw e;
          }
          stall = await readUntil(
            () => fetchStall(id),
            (x) => x.revealRequested,
          );
        }
        run.done(1);
        if (!stall.closed) {
          run.start(2);
          const revealed = await readPublic(async () => {
            const h = await retry(() => reader.stallHandles(id));
            return [h.floor, h.best, h.bestBuyer];
          });
          run.done(2, { note: `Her last price was ${naira(revealed.floor)}. Now the contract checks it.` });
          run.start(3);
          try {
            await send(w, "closeStall", [id, revealed.cleartexts, revealed.proof], (x) => run.note(3, { link: x }));
          } catch (e) {
            if (!(await fetchStall(id).catch(() => null))?.closed && revertName(e) !== "StallShut") throw e;
          }
          await readUntil(
            () => fetchStall(id),
            (x) => x.closed,
          );
          run.done(3);
        }
        await refresh();
      }),
    [guarded, runner, patch, refresh],
  );

  /** Looks up the closing transaction of a stall somebody else closed, for the verification panel. */
  const findCloseTx = useCallback(async (id: number): Promise<string | null> => {
    try {
      const logs = await provider.getLogs({
        address: CONTRACT,
        topics: [reader.interface.getEvent("StallClosed")!.topicHash, "0x" + id.toString(16).padStart(64, "0")],
        fromBlock: DEPLOY_BLOCK,
      });
      return logs[0]?.transactionHash ?? null;
    } catch {
      return null;
    }
  }, []);

  const again = useCallback(() => {
    settleFailed.current = 0;
    patch({ stall: null, visit: emptyVisit(), notes: emptyNotes(), entered: false, moment: "hello", error: null });
    setTimeout(() => enter(), 0);
  }, [patch, enter]);

  /** A new market day: a new game key, and with it a fresh purse. The old key and what it bought stay onchain. */
  const newDay = useCallback(() => {
    forgetPlayerKey();
    purseHandle.current = "";
    settleFailed.current = 0;
    patch({
      address: null,
      balance: null,
      purse: null,
      stall: null,
      visit: emptyVisit(),
      notes: emptyNotes(),
      entered: false,
      moment: "hello",
      error: null,
    });
    setTimeout(() => enter(), 0);
  }, [patch, enter]);

  const retrySettle = useCallback(() => {
    settleFailed.current = 0;
    settle();
  }, [settle]);

  const dismissError = useCallback(() => patch({ error: null }), [patch]);

  const offersLeft = MAX_OFFERS - g.visit.offers;
  const dealOffer = g.notes.offers.find((o) => o.deal);
  const paid = dealOffer?.amount ?? (g.notes.paid && g.notes.paid > 0 ? g.notes.paid : null);
  const hasDeal = !!dealOffer || (g.notes.paid ?? 0) > 0;

  return {
    g,
    enter,
    offer,
    walk,
    settle: retrySettle,
    again,
    newDay,
    dismissError,
    findCloseTx,
    openStale,
    offersLeft,
    hasDeal,
    paid,
  };
}
