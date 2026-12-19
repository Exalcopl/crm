import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";
import { Scrypt } from "lucia";
import type { DataModel, Id } from "./_generated/dataModel";

const PBKDF2_PREFIX = "pbkdf2$";
const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) return null;
    out[i] = byte;
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(password: string, salt: Uint8Array): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

/**
 * Szybkie hashowanie haseł/PIN przez natywny WebCrypto PBKDF2 (~2 ms zamiast >1 s czystego JS Scrypt,
 * który przekracza limit 1 s wykonania mutacji `auth:store` w Convex).
 * Zachowuje wsteczną kompatybilność weryfikacji ze starszymi hashami Scrypt.
 */
const fastPasswordCrypto = {
  async hashSecret(password: string): Promise<string> {
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const derived = await derivePbkdf2Hex(password, salt);
    return `${PBKDF2_PREFIX}${bytesToHex(salt)}$${derived}`;
  },
  async verifySecret(password: string, hash: string): Promise<boolean> {
    if (hash.startsWith(PBKDF2_PREFIX)) {
      const rest = hash.slice(PBKDF2_PREFIX.length);
      const parts = rest.split("$");
      if (parts.length !== 2) return false;
      const [saltHex, expectedHex] = parts;
      if (!saltHex || !expectedHex) return false;
      const salt = hexToBytes(saltHex);
      if (!salt) return false;
      const actualHex = await derivePbkdf2Hex(password, salt);
      return constantTimeEqual(actualHex, expectedHex);
    }
    return await new Scrypt().verify(hash, password);
  },
};

const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const signInAttempts = new Map<string, { count: number; resetAt: number }>();

function checkAndIncrementRateLimit(email: string) {
  const now = Date.now();
  const key = email.toLowerCase();
  const entry = signInAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    signInAttempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return;
  }
  if (entry.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    const secs = Math.ceil((entry.resetAt - now) / 1000);
    throw new Error(
      `Zbyt wiele prób logowania. Spróbuj ponownie za ${Math.ceil(secs / 60)} min.`,
    );
  }
  entry.count++;
}

const PasswordProvider = Password<DataModel>({
  profile(params) {
    try {
      const email = (params.email as string | undefined)?.trim().toLowerCase();
      if (!email) throw new Error("Email jest wymagany");

      const flow = params.flow as string | undefined;
      if (flow === "signIn") {
        checkAndIncrementRateLimit(email);
      }

      const name = (params.name as string | undefined)?.trim();
      const roleId = (params.roleId as unknown as Id<"roles"> | undefined);
      return {
        email,
        ...(name ? { name } : {}),
        isActive: true,
        mustChangePassword: false,
        ...(roleId ? { roleId } : {}),
      };
    } catch (err) {
      console.error("Password provider profile error:", err);
      throw err;
    }
  },
  validatePasswordRequirements(password) {
    if (password.length < 8) {
      throw new Error("Hasło musi mieć co najmniej 8 znaków");
    }
  },
  crypto: fastPasswordCrypto,
});

const PinProvider = Password<DataModel>({
  id: "pin",
  profile(params) {
    try {
      const email = (params.email as string | undefined)?.trim().toLowerCase();
      if (!email) throw new Error("Email jest wymagany");

      const flow = params.flow as string | undefined;
      if (flow === "signIn") {
        checkAndIncrementRateLimit(email);
      }

      return {
        email,
      };
    } catch (err) {
      console.error("PIN provider profile error:", err);
      throw err;
    }
  },
  validatePasswordRequirements(pin) {
    if (!/^\d{4,6}$/.test(pin)) {
      throw new Error("Kod PIN musi składać się z 4 do 6 cyfr");
    }
  },
  crypto: fastPasswordCrypto,
});

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [PasswordProvider, PinProvider],
});
