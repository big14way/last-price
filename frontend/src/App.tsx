import { useEffect, useMemo, useState } from "react";
import { formatEther } from "ethers";
import { StallArt } from "./components/StallArt";
import { eth } from "./lib/chain";
import { CONTRACT, EXPLORER, GOODS, MAX_OFFERS, NAIRA, REPO, goodsOf, naira, short, type Goods } from "./lib/config";
import { line, verdict } from "./lib/lines";
import { useGame, type Busy, type Notes, type Stall } from "./lib/useGame";

const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
const SITE = "https://lastpricehq.vercel.app";
/** 50000000000000 wei reads "0.00005": five decimals, without trailing zeros. */
const ethAmount = (wei: bigint) => Number(formatEther(wei)).toFixed(5).replace(/0+$/, "").replace(/\.$/, "") || "0";
const pot = (wei: bigint) => `${ethAmount(wei)} test ETH`;

/** The goods a stall sells: matched by its onchain prices, or by its number for a stall opened elsewhere. */
function goodsFor(stall: Stall | null): Goods {
  if (!stall) return GOODS[0];
  return (
    GOODS.find((x) => x.ask === stall.ask && x.lowest === stall.lowest && x.span === stall.span) ?? goodsOf(stall.id)
  );
}

function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const clock = (secs: number) => {
  const s = Math.max(0, secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** What the player can work out about her price from the answers so far. */
function knownRange(stall: Stall, notes: Notes) {
  let lo = stall.lowest;
  let hi = stall.lowest + stall.span - 1;
  const band = Math.floor(stall.span / 8);
  notes.offers.forEach((o, i) => {
    if (o.amount == null || o.deal == null) return;
    if (o.deal) hi = Math.min(hi, o.amount);
    else lo = Math.max(lo, o.amount + 1);
    if (notes.calledBack != null && notes.walkAt === i + 1 && !o.deal) {
      if (notes.calledBack) hi = Math.min(hi, o.amount + band);
      else lo = Math.max(lo, o.amount + band + 1);
    }
  });
  return { lo, hi, band };
}

function Steps({ busy }: { busy: Busy }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="steps" aria-live="polite">
      <h3>{busy.title}</h3>
      <ol>
        {busy.steps.map((s, i) => {
          const secs =
            s.state === "doing" && s.startedAt ? (Date.now() - s.startedAt) / 1000 : s.ms != null ? s.ms / 1000 : null;
          return (
            <li key={i} className={s.state}>
              <span className="dot">{s.state === "done" ? "✓" : i + 1}</span>
              <div>
                <strong>{s.label}</strong>
                {s.note && <p>{s.note}</p>}
                {s.link && (
                  <a href={txUrl(s.link)} target="_blank" rel="noreferrer">
                    See the transaction
                  </a>
                )}
              </div>
              <span className="secs">{secs != null && secs >= 0.05 ? `${secs.toFixed(1)} s` : ""}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Tickets({ notes }: { notes: Notes }) {
  return (
    <div className="tickets">
      {Array.from({ length: MAX_OFFERS }, (_, i) => {
        const o = notes.offers[i];
        const cls = !o ? "empty" : o.deal ? "deal" : o.deal === false ? "nodeal" : "unknown";
        return (
          <div key={i} className={`ticket ${cls}`}>
            <span className="n">Offer {i + 1}</span>
            <span className="amt">{o ? (o.amount != null ? naira(o.amount) : "sealed") : "—"}</span>
            <span className="stamp">{!o ? "not used" : o.deal ? "DEAL" : o.deal === false ? "NO DEAL" : "…"}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A number line from her lowest possible price to her asking price, with what the answers have ruled out. */
function RangeLine({ stall, notes, value, floor }: { stall: Stall; notes: Notes; value?: number; floor?: number }) {
  const { lo, hi } = knownRange(stall, notes);
  const min = stall.lowest;
  const max = stall.ask;
  const pct = (n: number) => `${Math.min(100, Math.max(0, ((n - min) / (max - min)) * 100))}%`;
  return (
    <div className="rangeline">
      <div className="track">
        <div className="zone" style={{ left: pct(lo), width: `calc(${pct(hi)} - ${pct(lo)})` }} />
        {notes.offers.map(
          (o, i) =>
            o.amount != null && (
              <span
                key={i}
                className={`mark ${o.deal ? "deal" : "nodeal"}`}
                style={{ left: pct(o.amount) }}
                title={naira(o.amount)}
              >
                {i + 1}
              </span>
            ),
        )}
        {value != null && <span className="mark you" style={{ left: pct(value) }} />}
        {floor != null && floor > 0 && (
          <span className="mark floor" style={{ left: pct(floor) }}>
            <em>her last price</em>
          </span>
        )}
      </div>
      <div className="ends">
        <span>{naira(min)}</span>
        <span>{naira(max)}</span>
      </div>
      {floor == null && (
        <p className="known">
          What you know: her last price is between <b>{naira(lo)}</b> and <b>{naira(hi)}</b>.
        </p>
      )}
    </div>
  );
}

export default function App() {
  const {
    g,
    enter,
    offer,
    walk,
    settle,
    again,
    newDay,
    dismissError,
    findCloseTx,
    openStale,
    offersLeft,
    hasDeal,
    paid,
  } = useGame();
  const now = useNow();
  const view = g.stall ?? g.next;
  const goods = goodsFor(view);
  const ask = view?.ask ?? goods.ask;
  const stall = g.stall;
  const shut = !!stall && (stall.revealRequested || stall.closesAt <= now);
  const closed = !!stall?.closed;

  const startAt = useMemo(() => (stall ? Math.round((stall.lowest + stall.span * 0.3) / 100) * 100 : 0), [stall?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [amount, setAmount] = useState(0);
  useEffect(() => {
    if (stall) setAmount(startAt);
  }, [stall?.id, startAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // After a "no deal" the same amount or less would waste an offer, so the input moves up to what is still possible.
  const knownLo = stall ? knownRange(stall, g.notes).lo : 0;
  useEffect(() => {
    if (knownLo > 0) setAmount((a) => (a < knownLo ? Math.ceil(knownLo / 50) * 50 : a));
  }, [knownLo]);

  const lastOffer = g.notes.offers[g.notes.offers.length - 1];
  const band = stall ? Math.floor(stall.span / 8) : Math.floor(goods.span / 8);
  const speech = line({
    moment: closed ? "closed" : g.moment,
    goods,
    ask,
    thinking: g.busy?.kind === "offer" || g.busy?.kind === "walk",
    offersMade: g.visit.offers,
    lastAmount: lastOffer?.amount ?? null,
    paid,
    floor: closed ? stall!.floor : null,
    band,
  });

  const [closeTx, setCloseTx] = useState<string | null>(null);
  useEffect(() => {
    setCloseTx(null);
    if (closed && !g.notes.closeTx) findCloseTx(stall!.id).then(setCloseTx);
  }, [closed, stall?.id, g.notes.closeTx, findCloseTx]); // eslint-disable-line react-hooks/exhaustive-deps

  const canOffer = !!stall && !shut && !g.visit.left && !hasDeal && offersLeft > 0;
  const canWalk = canOffer && g.visit.offers > 0 && !g.visit.walked;
  const tooMuch = g.purse != null && amount > g.purse; // the token would move nothing, so she could not say yes
  const amountOk = !!stall && Number.isInteger(amount) && amount >= 1 && amount <= stall.ask && !tooMuch;

  return (
    <div className="page">
      <header className="top">
        <a className="brand" href="/">
          <span className="sign">LAST PRICE</span>
        </a>
        <nav>
          <a href="#how">How it works</a>
          <a href="#ledger">Today's market</a>
          <span className="chip net">Sepolia testnet</span>
          {g.address && g.purse != null && (
            <a
              className="chip purse"
              href={`${EXPLORER}/address/${NAIRA}`}
              target="_blank"
              rel="noreferrer"
              title="Market Naira, a confidential ERC-7984 token. Your balance is encrypted onchain and only your key can read it."
            >
              Purse {naira(g.purse)} <em>· only you can read this</em>
            </a>
          )}
          {g.address && (
            <a
              className="chip"
              href={`${EXPLORER}/address/${g.address}`}
              target="_blank"
              rel="noreferrer"
              title="Your game key, kept in this browser"
            >
              {short(g.address)}
              {g.balance != null && <em> · {eth(g.balance)} ETH</em>}
            </a>
          )}
        </nav>
      </header>

      <main className="market">
        <section className="scene">
          <div className={`bubble mood-${speech.mood}`} key={speech.say}>
            <p className="say">“{speech.say}”</p>
            <p className="means">{speech.means}</p>
          </div>
          <StallArt goods={goods} mood={speech.mood} askLabel={naira(ask)} />
          <div className="scene-foot">
            <b>{goods.name}</b>
            {view && !closed && (
              <span>
                Stall {view.id} · {view.visitors} {view.visitors === 1 ? "buyer" : "buyers"} · pot {pot(view.pot)}
                {!shut && view.closesAt > now ? ` · closes in ${clock(view.closesAt - now)}` : ""}
              </span>
            )}
            {closed && <span>Stall {stall!.id} · closed</span>}
          </div>
        </section>

        <section className="panel">
          {g.error && (
            <div className="error" role="alert">
              <p>{g.error}</p>
              <button onClick={dismissError}>Dismiss</button>
            </div>
          )}

          {!g.entered && g.busy && <Steps busy={g.busy} />}

          {!g.entered && !g.busy && (
            <div className="landing">
              <h1>Haggle with a trader whose last price nobody knows.</h1>
              <p className="lede">
                Mama Tega's lowest price is a random number, drawn and encrypted on Ethereum. You can't see it. We can't
                see it. Whoever opened her stall can't see it. You get three sealed offers, and she answers only you.
              </p>
              <ul className="facts">
                <li>
                  <b>Below her price:</b> no deal. Try again.
                </li>
                <li>
                  <b>At or above it:</b> deal, and it is final.
                </li>
                <li>
                  <b>You pay from a private purse:</b> ₦60,000 of market naira, a confidential token. Nobody sees what
                  you paid or what you have left.
                </li>
                <li>
                  <b>At closing:</b> her price is opened for everyone, and the lowest deal wins the pot.
                </li>
              </ul>
              <button className="btn primary big" onClick={() => enter()}>
                Start bargaining
              </button>
              {g.next && (
                <button className="btn ghost join" onClick={() => enter(g.next!.id)}>
                  Or join stall {g.next.id}: {g.next.visitors} {g.next.visitors === 1 ? "buyer" : "buyers"} there, pot{" "}
                  {pot(g.next.pot)}, closes in {clock(g.next.closesAt - now)}
                </button>
              )}
              <p className="fine">
                No wallet, no sign-up. We make a game key in your browser and give it free test ETH. Every buyer pays
                0.0001 of it with the first offer: half goes into the stall's pot, half is stall rent nobody gets back.
                A round takes two to four minutes.
              </p>
            </div>
          )}

          {g.entered && stall && (
            <>
              {!closed && (
                <div className="haggle">
                  <div className="haggle-head">
                    <h2>
                      {hasDeal
                        ? `Deal at ${paid ? naira(paid) : "your price"}`
                        : shut || g.visit.left
                          ? "The stall is closing"
                          : "Make her an offer"}
                    </h2>
                    {!shut && !hasDeal && !g.visit.left && (
                      <span className="left">
                        {offersLeft} of {MAX_OFFERS} offers left
                      </span>
                    )}
                  </div>
                  <Tickets notes={g.notes} />
                  <RangeLine stall={stall} notes={g.notes} value={canOffer && !g.busy ? amount : undefined} />
                </div>
              )}

              {g.busy && <Steps busy={g.busy} />}

              {!g.busy && !closed && canOffer && (
                <div className="offer-box">
                  <label htmlFor="amount">Your sealed offer</label>
                  <div className="amount">
                    <span>₦</span>
                    <input
                      id="amount"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={stall.ask}
                      value={amount || ""}
                      onChange={(e) => setAmount(Math.floor(Number(e.target.value)))}
                    />
                    <div className="nudge">
                      <button onClick={() => setAmount((a) => Math.max(1, a - 100))} aria-label="100 less">
                        −100
                      </button>
                      <button onClick={() => setAmount((a) => Math.min(stall.ask, a + 100))} aria-label="100 more">
                        +100
                      </button>
                    </div>
                  </div>
                  <input
                    className="slider"
                    type="range"
                    min={stall.lowest}
                    max={stall.ask}
                    step={50}
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value))}
                    aria-label="Offer amount"
                  />
                  <button className="btn primary big" disabled={!amountOk} onClick={() => offer(amount)}>
                    Offer {amountOk ? naira(amount) : ""} (sealed)
                  </button>
                  <div className="row">
                    <button
                      className="btn ghost"
                      disabled={!canWalk}
                      onClick={walk}
                      title="Once per stall, after at least one offer"
                    >
                      Walk away{g.visit.walked ? " (used)" : ""}
                    </button>
                    <button className="btn ghost" disabled={g.visit.offers === 0} onClick={settle}>
                      I'm done, open her price
                    </button>
                  </div>
                  {!g.fheReady && (
                    <p className="fine loading">
                      Zama's encryption is still downloading in the background. You can make your offer now: it is
                      sealed as soon as the download finishes.
                    </p>
                  )}
                  {tooMuch && (
                    <p className="fine warn">
                      Your purse holds {naira(g.purse!)}. Offer that or less: she cannot take money you do not have.
                    </p>
                  )}
                  <p className="fine">
                    Walk away once: she calls you back only if your last offer was within {naira(band)} of her price.
                    The lowest deal at the stall wins the pot
                    {g.visit.offers === 0 ? "; your first offer pays the 0.0001 test ETH entry fee" : ""}.
                  </p>
                </div>
              )}

              {!g.busy && !closed && !canOffer && (
                <div className="waiting">
                  {shut || g.visit.left ? (
                    <>
                      <p>
                        {stall.revealRequested || stall.closesAt <= now
                          ? "Her price is being opened."
                          : `Other buyers are still bargaining. Her price opens when they finish, or in ${clock(stall.closesAt - now)}.`}
                      </p>
                      {(stall.revealRequested || stall.closesAt <= now) && g.visit.offers > 0 && (
                        <button className="btn primary" onClick={settle}>
                          Open her price
                        </button>
                      )}
                      {g.visit.offers === 0 && (
                        <button className="btn primary" onClick={again}>
                          Find an open stall
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <p>
                        {hasDeal
                          ? "You bought. Was it a good price? Close the stall and her real last price is opened for everyone."
                          : "No offers left. Close the stall to see how close you came."}
                      </p>
                      <button className="btn primary big" onClick={settle}>
                        Open her last price
                      </button>
                    </>
                  )}
                </div>
              )}

              {closed && (
                <Result
                  stall={stall}
                  notes={g.notes}
                  paid={paid}
                  me={g.address}
                  goods={goods}
                  closeTx={g.notes.closeTx ?? closeTx}
                  again={again}
                  newDay={newDay}
                  purse={g.purse}
                  busy={!!g.busy}
                />
              )}
            </>
          )}

          {g.timings.seal != null && (
            <p className="timings">
              Measured on this visit:
              {g.timings.load != null &&
                ` encryption loaded ${(g.timings.load / 1000).toFixed(0)} s after the page opened ·`}
              {g.timings.seal != null && ` seal ${(g.timings.seal / 1000).toFixed(1)} s ·`}
              {g.timings.offerTx != null && ` transaction ${(g.timings.offerTx / 1000).toFixed(1)} s ·`}
              {g.timings.answer != null && ` private answer ${(g.timings.answer / 1000).toFixed(1)} s`}
              {g.timings.reveal != null && ` · public reveal ${(g.timings.reveal / 1000).toFixed(1)} s`}
            </p>
          )}
        </section>
      </main>

      <section className="how" id="how">
        <h2>Why this game could not exist before</h2>
        <p className="how-lede">
          On a normal blockchain her last price would sit in public storage. Everybody would read it and offer exactly
          that. Here it is encrypted from the moment it is drawn until the stall closes.
        </p>
        <div className="cards">
          <article>
            <span className="num">1</span>
            <h3>Her price is drawn onchain, already encrypted</h3>
            <p>
              The contract asks the Zama Protocol for an encrypted random number. No person and no server picks it, and
              the wallet that opens the stall cannot decrypt it.
            </p>
          </article>
          <article>
            <span className="num">2</span>
            <h3>Your offer and your money stay sealed</h3>
            <p>
              The contract compares your encrypted offer with her encrypted price and stores an answer only your key can
              decrypt. A deal is paid in market naira, an ERC-7984 confidential token: the transfer is encrypted whether
              she said yes or no, so nobody watching can tell who bought, or for how much.
            </p>
          </article>
          <article>
            <span className="num">3</span>
            <h3>At closing, everything is opened and checked</h3>
            <p>
              Zama's key holders decrypt her price and the best deal and sign them. The contract checks those signatures
              before it accepts the result and pays the pot to the lowest deal, so nobody can lie about what her price
              was.
            </p>
          </article>
        </div>
      </section>

      <Ledger
        stalls={g.ledger}
        me={g.address}
        now={now}
        onOpen={
          g.busy
            ? undefined
            : (id) => {
                window.scrollTo({ top: 0, behavior: "smooth" });
                openStale(id);
              }
        }
        mineId={g.entered && stall ? stall.id : null}
      />

      <footer className="foot">
        <span>
          Contract{" "}
          <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">
            {short(CONTRACT)}
          </a>{" "}
          on Sepolia
        </span>
        <a href={REPO} target="_blank" rel="noreferrer">
          Code on GitHub
        </a>
        <span>Built on the Zama Protocol (FHEVM). Test network, play money.</span>
      </footer>
      <p className="disclaimer">This project is not audited, endorsed or operated by Zama. Use at your own risk.</p>
    </div>
  );
}

function Result(p: {
  stall: Stall;
  notes: Notes;
  paid: number | null;
  me: string | null;
  goods: Goods;
  closeTx: string | null;
  again: () => void;
  newDay: () => void;
  purse: number | null;
  busy: boolean;
}) {
  const { stall, notes, paid, me, goods } = p;
  const dealTx = notes.offers.find((o) => o.deal)?.tx;
  const broke = p.purse != null && p.purse < 6000; // not enough left for even the cheapest goods at their dearest
  const iWon = !!me && stall.best > 0 && stall.bestBuyer.toLowerCase() === me.toLowerCase();
  const over = paid != null ? paid - stall.floor : null;
  const v = over != null ? verdict(over, stall.span) : null;
  const known = notes.offers.filter((o) => o.amount != null && o.deal != null);
  const bestTry = Math.max(0, ...notes.offers.map((o) => o.amount ?? 0));
  const share = paid
    ? `I bought ${goods.name.toLowerCase()} for ${naira(paid)}. Her secret last price was ${naira(stall.floor)}. Nobody could see it until the stall closed, not even the game. Can you beat me?`
    : `I couldn't crack Mama Tega's last price (${naira(stall.floor)}). It stays encrypted onchain until her stall closes. Can you?`;
  return (
    <div className="result">
      <p className="eyebrow">Stall {stall.id} is closed</p>
      <h2>
        Her last price was <span className="reveal">{naira(stall.floor)}</span>
      </h2>
      {paid != null && over != null && v ? (
        <div className="verdict">
          <span className="stamp-big">{v.title}</span>
          <p>
            You paid <b>{naira(paid)}</b>, which is <b>{naira(over)}</b> above her last price. {v.text}
          </p>
        </div>
      ) : (
        <div className="verdict">
          <span className="stamp-big sad">Empty-handed</span>
          <p>
            No deal this time.{" "}
            {bestTry > 0 && (
              <>
                Your best offer was <b>{naira(bestTry)}</b>, <b>{naira(stall.floor - bestTry)}</b> short.
              </>
            )}
          </p>
        </div>
      )}
      <RangeLine stall={stall} notes={notes} floor={stall.floor} />
      <p className="winner">
        {stall.best > 0 ? (
          <>
            Best deal at this stall: <b>{naira(stall.best)}</b> by {iWon ? <b>you</b> : short(stall.bestBuyer)}, out of{" "}
            {stall.visitors} {stall.visitors === 1 ? "buyer" : "buyers"}.{" "}
            {iWon ? <b>You won the pot: {pot(stall.pot)}.</b> : <>The pot of {pot(stall.pot)} went to them.</>}
          </>
        ) : (
          <>Nobody reached her price at this stall, so the pot of {pot(stall.pot)} moves to the next stall.</>
        )}
      </p>
      {p.purse != null && (
        <p className="purse-line">
          {paid != null ? (
            <>
              <b>{naira(paid)}</b> left your purse as an encrypted transfer of market naira
              {dealTx && (
                <>
                  {" "}
                  (
                  <a href={`${EXPLORER}/tx/${dealTx}#eventlog`} target="_blank" rel="noreferrer">
                    look for the amount
                  </a>
                  : there is none to see)
                </>
              )}
              .{" "}
            </>
          ) : (
            <>Nothing left your purse. </>
          )}
          You have <b>{naira(p.purse)}</b> left, and only your key can read that.
          {broke && " That will not buy much more."}
        </p>
      )}
      <div className="row">
        <button className="btn primary big" onClick={p.again} disabled={p.busy}>
          Bargain again
        </button>
        {broke && (
          <button
            className="btn ghost"
            onClick={p.newDay}
            disabled={p.busy}
            title="A new game key with a fresh purse of ₦60,000"
          >
            New market day
          </button>
        )}
        <a
          className="btn ghost"
          href={`https://x.com/intent/post?text=${encodeURIComponent(share)}&url=${encodeURIComponent(SITE)}`}
          target="_blank"
          rel="noreferrer"
        >
          Share on X
        </a>
      </div>

      <details className="verify" open>
        <summary>Check it yourself</summary>
        <ul>
          <li>
            <b>Every answer she gave you agrees with the opened price.</b>
            {known.length === 0 && <span> (This browser has no record of your amounts.)</span>}
            <ul>
              {known.map((o, i) => {
                const honest = o.deal === o.amount! >= stall.floor;
                return (
                  <li key={i} className={honest ? "ok" : "bad"}>
                    {honest ? "✓" : "✗"} {naira(o.amount!)} got “{o.deal ? "deal" : "no deal"}”: it is{" "}
                    {o.amount! >= stall.floor ? "at or above" : "below"} {naira(stall.floor)}.{" "}
                    {o.tx && (
                      <a href={txUrl(o.tx)} target="_blank" rel="noreferrer">
                        sealed offer
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
          <li>
            <b>Your offers were sealed.</b> Open any “sealed offer” link above: the transaction carries ciphertext, not
            your number.
          </li>
          <li>
            <b>The opened price was signed by Zama's key holders and checked by the contract.</b>{" "}
            {p.closeTx ? (
              <a href={txUrl(p.closeTx)} target="_blank" rel="noreferrer">
                closing transaction
              </a>
            ) : (
              <a href={`${EXPLORER}/address/${CONTRACT}#events`} target="_blank" rel="noreferrer">
                contract events
              </a>
            )}
          </li>
          <li>
            <b>Her price was drawn by the chain, not by a person.</b>{" "}
            {notes.openTx ? (
              <a href={txUrl(notes.openTx)} target="_blank" rel="noreferrer">
                the transaction that opened this stall
              </a>
            ) : (
              <a href={`${EXPLORER}/address/${CONTRACT}#code`} target="_blank" rel="noreferrer">
                read openStall in the contract
              </a>
            )}
          </li>
        </ul>
      </details>
    </div>
  );
}

function Ledger({
  stalls,
  me,
  now,
  onOpen,
  mineId,
}: {
  stalls: Stall[];
  me: string | null;
  now: number;
  onOpen?: (id: number) => void;
  mineId: number | null;
}) {
  return (
    <section className="ledger" id="ledger">
      <h2>Today's market</h2>
      <p className="how-lede">
        Every stall, read straight from the contract. A price shows only after its stall has closed.
      </p>
      <div className="table">
        <div className="tr th">
          <span>Stall</span>
          <span>Goods</span>
          <span>Buyers</span>
          <span>Her last price</span>
          <span>Best deal</span>
          <span>Paid over</span>
          <span>Winner · pot</span>
        </div>
        {stalls.length === 0 && <div className="tr empty">Reading the market…</div>}
        {stalls
          .filter((s) => s.closed || s.visitors > 0 || s.closesAt > now) // a stall nobody visited before closing time is left out
          .map((s) => {
            const goods = goodsFor(s);
            const mine = !!me && s.bestBuyer.toLowerCase() === me.toLowerCase();
            return (
              <div className="tr" key={s.id}>
                <span>#{s.id}</span>
                <span>{goods.name}</span>
                <span>{s.visitors}</span>
                {s.closed ? (
                  <>
                    <span>{naira(s.floor)}</span>
                    <span>{s.best > 0 ? naira(s.best) : "no deal"}</span>
                    <span>{s.best > 0 ? naira(s.best - s.floor) : "—"}</span>
                    <span>
                      {s.best > 0 ? `${mine ? "you" : short(s.bestBuyer)} · ${ethAmount(s.pot)}` : "carried over"}
                    </span>
                  </>
                ) : (
                  <span className="pending">
                    {s.revealRequested
                      ? "being opened"
                      : s.closesAt > now
                        ? `open · hidden · closes in ${clock(s.closesAt - now)}`
                        : "closing time passed · still sealed"}
                    {(s.revealRequested || s.closesAt <= now) && s.id !== mineId && onOpen && (
                      <button className="link" onClick={() => onOpen(s.id)}>
                        Open her price
                      </button>
                    )}
                  </span>
                )}
              </div>
            );
          })}
      </div>
    </section>
  );
}
