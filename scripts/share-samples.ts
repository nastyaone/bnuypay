import { Database } from "bun:sqlite";
import { renderShare } from "../src/lib/server/share";
import { fresh } from "../src/lib/pay";
const db = new Database(process.env.DB_PATH || "bnuy.sqlite", {
  readonly: true,
});
const rows = db
  .query("SELECT profile FROM pages WHERE expires IS NULL")
  .all() as { profile: string }[];
const sample = {
  ...fresh("luna"),
  name: "Luna",
  theme: "Midnight" as const,
  bunny: true,
  wallets: { BTC: "demo", ETH: "demo", SOL: "demo", USDC: "demo" },
};
for (const p of [...rows.map((row) => JSON.parse(row.profile)), sample]) {
  for (const format of ["x", "og"] as const)
    await Bun.write(
      "shots/" + p.slug + "-" + format + ".png",
      await renderShare(p, format),
    );
}
