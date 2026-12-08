// Runtime polyfills required before any app module initializes.
//
// The BIP39 mnemonic helpers use Node's Buffer, which does not exist on web
// or Hermes. Without this, key provisioning (and therefore onboarding) fails
// on every real client. Must be imported first in app/_layout.tsx.
import { Buffer } from "buffer";

if (typeof globalThis.Buffer === "undefined") {
  (globalThis as { Buffer: typeof Buffer }).Buffer = Buffer;
}
