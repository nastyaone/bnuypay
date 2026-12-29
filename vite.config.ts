import adapter from "@sveltejs/adapter-bun";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
export default defineConfig({
  optimizeDeps: {
    include: [
      "qrcode",
      "better-auth/client",
      "@better-auth/passkey/client",
      "motion",
    ],
  },
  plugins: [
    tailwindcss(),
    sveltekit({
      adapter: adapter(),
      csp: {
        mode: "hash",
        directives: {
          "default-src": ["self"],
          "base-uri": ["none"],
          "object-src": ["none"],
          "frame-ancestors": ["none"],
          "script-src": ["self", "https://challenges.cloudflare.com"],
          "frame-src": ["https://challenges.cloudflare.com"],
          "connect-src": ["self", "https://challenges.cloudflare.com"],
          "style-src": ["self", "unsafe-inline"],
          "img-src": ["self", "data:"],
          "media-src": ["self", "blob:"],
          "form-action": ["self"],
        },
      },
    }),
  ],
  ssr: {
    external: [
      "@napi-rs/canvas",
      "better-auth",
      "@better-auth/passkey",
      "multicoin-address-validator",
    ],
  },
});
