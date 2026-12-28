import {
  networkFee,
  isEvmCoin,
  networksForCoin,
  type Coin,
  type EvmNetwork,
} from "./pay";

// Relative guidance for ordinary transfers, not wallet quotes.
export type FeeLevel = "Low" | "Medium" | "High" | "Varies" | "Unavailable";

export function typicalFee(coin: Coin, networks?: EvmNetwork[]): FeeLevel {
  if (isEvmCoin(coin)) {
    const levels = networksForCoin(coin, networks).map(networkFee);
    if (!levels.length) return "Unavailable";
    return levels.every((level) => level === levels[0]) ? levels[0] : "Varies";
  }
  if (coin === "BTC") return "Medium";
  if (coin === "USTC") return "Varies";
  return "Low";
}
