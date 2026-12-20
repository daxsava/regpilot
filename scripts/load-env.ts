import { config } from "dotenv";

/** Load .env.local then .env for CLI scripts (Next.js loads these itself for the app). */
export function loadEnv() {
  config({ path: ".env.local", quiet: true });
  config({ path: ".env", quiet: true });
}
