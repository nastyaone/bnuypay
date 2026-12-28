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
  plugins: [tailwindcss(), sveltekit({ adapter: adapter() })],
  ssr: {
    external: [
      "@napi-rs/canvas",
      "better-auth",
      "@better-auth/passkey",
      "multicoin-address-validator",
    ],
  },
});
