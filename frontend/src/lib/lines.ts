import { naira, type Goods } from "./config";
import type { Moment } from "./useGame";

export type Mood = "calling" | "waiting" | "thinking" | "no" | "deal" | "callback" | "shrug" | "closed";

type Line = { say: string; means: string; mood: Mood };

const pick = <T>(list: T[], n: number) => list[n % list.length];

/** What Mama Tega says. `say` is her voice (Nigerian Pidgin), `means` is the plain-English fact behind it. */
export function line(o: {
  moment: Moment;
  goods: Goods;
  ask: number;
  thinking: boolean;
  offersMade: number;
  lastAmount: number | null;
  paid: number | null;
  floor: number | null;
  band: number;
}): Line {
  const { moment, goods, ask, offersMade, lastAmount, paid, floor, band } = o;
  if (o.thinking) {
    return {
      say: "Hmm… make I check my book.",
      means: "Your sealed offer is being compared with her hidden price.",
      mood: "thinking",
    };
  }
  switch (moment) {
    case "hello":
      return {
        say: `Customer! Come see fine ${goods.short}. ${naira(ask)}, last price!`,
        means: "That is her asking price. Her real last price is lower, and hidden.",
        mood: "calling",
      };
    case "ready":
      return {
        say: `Oya, talk true. How much you get for this ${goods.short}?`,
        means: "Make a sealed offer. You have three.",
        mood: "waiting",
      };
    case "nodeal":
      return {
        say: pick(
          [
            `Ah ah! ${lastAmount ? naira(lastAmount) : "That one"}? E no reach o. Add money.`,
            "My customer, you wan make I sell at a loss? Add something.",
            "No o. That price no fit carry am. Try again.",
          ],
          offersMade,
        ),
        means: "No deal: that offer is below her last price.",
        mood: "no",
      };
    case "deal":
      return {
        say: `Oya bring money. ${paid ? naira(paid) : "Deal"}. Na because of you o!`,
        means: "Deal. It is final: this is the price you pay.",
        mood: "deal",
      };
    case "callback":
      return {
        say: "Customer! Customer, come back! Add small thing make we talk.",
        means: `She called you back: your last offer was within ${naira(band)} of her last price.`,
        mood: "callback",
      };
    case "nocallback":
      return {
        say: "No wahala. Go and come.",
        means: `She let you go: your last offer was more than ${naira(band)} below her last price.`,
        mood: "shrug",
      };
    case "leaving":
      return {
        say: "Okay o. Make I pack my market.",
        means: "The stall is closing. Her price is about to be opened.",
        mood: "shrug",
      };
    case "closed":
      return {
        say: floor ? `Market don close. My real last price na ${naira(floor)}.` : "Market don close.",
        means: "Her price was decrypted in public and checked by the contract.",
        mood: "closed",
      };
  }
}

export function verdict(over: number, span: number): { title: string; text: string } {
  const share = over / span;
  if (over === 0) return { title: "Market legend", text: "You paid her last price to the naira." };
  if (share <= 0.03) return { title: "Sharp buyer", text: "You left almost nothing on her table." };
  if (share <= 0.12) return { title: "Good eye", text: "A fair price. A sharper buyer could still beat it." };
  if (share <= 0.3) return { title: "Not bad", text: "She made a decent profit on you." };
  return { title: "She chopped your money", text: "She would have taken far less." };
}
