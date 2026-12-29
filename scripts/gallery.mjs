import { writeFileSync } from "node:fs";
const root = process.cwd() + "/shots/";
const sets = [
  [
    "Start",
    [
      "Home",
      "Mobile",
      "Guide",
      "Privacy",
      "Claim",
      "Signup",
      "Login",
      "Verification",
    ],
  ],
  [
    "Dashboard",
    [
      "Profile",
      "Wallets",
      "Transactions",
      "Account",
      "MobileAccount",
      "Release",
      "Released",
      "Unavailable",
    ],
  ],
  ["Design", ["Design", "Dusk", "Sakura", "Mist", "Midnight"]],
  [
    "Payment",
    [
      "Public",
      "MobilePay",
      "Network",
      "Amount",
      "Wallet",
      "Note",
      "Detected",
      "Thanks",
    ],
  ],
];
for (const [title, items] of sets) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;color:var(--foreground,#202329);font:14px var(--font-sans,sans-serif)}nav{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}button{font:inherit;border:1px solid var(--border,#ddd);border-radius:20px;padding:7px 12px;color:inherit;background:transparent;cursor:pointer}button.active{background:var(--foreground,#202329);color:var(--background,#fff)}img{display:block;width:100%;max-height:550px;object-fit:contain;object-position:center top}img[hidden]{display:none}main{height:550px}</style></head><body><nav>${items.map((s, i) => '<button class="' + (i ? "" : "active") + '" onclick="showShot(' + i + ')">' + s + "</button>").join("")}</nav><main>${items.map((s, i) => "<img " + (i ? "hidden" : "") + ' src="' + root + s + '.png" alt="' + s + '">').join("")}</main><script>function showShot(i){document.querySelectorAll('img').forEach((el,j)=>el.hidden=i!==j);document.querySelectorAll('button').forEach((el,j)=>el.classList.toggle('active',i===j))}</script></body></html>`;
  writeFileSync(root + title + ".html", html);
}
