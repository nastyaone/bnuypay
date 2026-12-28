import {
  evmNetworkIds,
  evmNetworks,
  isEvmCoin,
  networksForCoin,
  type Coin,
  type EvmNetwork,
} from "./pay";

const addressPattern = /^0x[0-9a-f]{40}$/i;
export function isTokenContract(address: string) {
  return evmNetworkIds.some((net) =>
    Object.values(evmNetworks[net].contracts).some(
      (token) => token.toLowerCase() === address.toLowerCase(),
    ),
  );
}

// Interpret explicit chain identifiers only. Never fetch a pasted URL or infer
// ownership from account activity on a chain.
export function readReceiver(
  coin: Coin,
  raw: string,
): { address: string; network?: EvmNetwork; error?: string } {
  const value = raw.trim();
  if (!isEvmCoin(coin) || !value) return { address: value };
  let address = value;
  let network: EvmNetwork | undefined;
  const invalid = (error: string) => ({ address: "", error });
  if (/^https:/i.test(value)) {
    if (!URL.canParse(value)) return invalid("Check the block explorer link.");
    const link = new URL(value);
    network = evmNetworkIds.find(
      (net) => new URL(evmNetworks[net].explorer).origin === link.origin,
    );
    const match = link.pathname.match(/^\/address\/(0x[0-9a-f]{40})\/?$/i);
    if (!network || !match || link.username || link.password)
      return invalid("Paste an address page from a supported block explorer.");
    address = match[1];
  } else if (value.includes(":")) {
    const uri = value.match(
      /^ethereum:(?:pay-)?(0x[0-9a-f]{40})@(\d+)(\/transfer)?(?:\?([^#]*))?$/i,
    );
    if (uri) {
      network = evmNetworkIds.find(
        (n) => String(evmNetworks[n].chainId) === uri[2],
      );
      if (!network) return invalid("This chain isn’t supported.");
      address = uri[1];
      if (uri[3]) {
        if (
          coin === "ETH" ||
          evmNetworks[network].contracts[coin].toLowerCase() !==
            address.toLowerCase()
        )
          return invalid("This link is for a different token.");
        const recipients = new URLSearchParams(uri[4]).getAll("address");
        if (recipients.length !== 1)
          return invalid("The link must have one recipient.");
        address = recipients[0];
      }
    } else {
      const prefix = value.match(/^([a-z]+):(0x[0-9a-f]{40})$/i);
      const aliases: Record<EvmNetwork, string[]> = {
        base: ["base"],
        ethereum: ["eth"],
        arbitrum: ["arb", "arbitrum"],
        optimism: ["oeth", "op", "optimism"],
        polygon: ["matic", "polygon"],
      };
      network = prefix
        ? evmNetworkIds.find((n) =>
            aliases[n].includes(prefix[1].toLowerCase()),
          )
        : undefined;
      if (!network || !prefix)
        return invalid(
          "Paste a supported link or the receiving address itself.",
        );
      address = prefix[2];
    }
  }
  if (network && !networksForCoin(coin, evmNetworkIds).includes(network))
    return invalid("That network isn’t supported for " + coin + ".");
  if (!addressPattern.test(address))
    return invalid("Enter a full 0x address or a network link.");
  if (isTokenContract(address))
    return invalid(
      "Use your wallet’s receiving address, not the token contract.",
    );
  return { address, network };
}
