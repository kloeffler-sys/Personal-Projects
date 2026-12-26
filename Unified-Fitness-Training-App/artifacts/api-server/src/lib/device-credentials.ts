import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { link, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { localDevelopment } from "./origin";
import type { Credentials } from "./device-providers";
import type { GoogleTokens } from "./google-client";
import type { DeviceProvider } from "@workspace/devices";

export class KeyUnavailable extends Error {
  constructor() { super("Set UFT_CREDENTIAL_KEY to 32 random bytes encoded as base64 to enable watch connections."); }
}

export async function credentialKey(directory = join(homedir(), ".config", "unified-fitness")) {
  let encoded = process.env.UFT_CREDENTIAL_KEY;
  if (encoded == null) {
    if (!localDevelopment()) throw new KeyUnavailable();
    const file = join(directory, "credential-key");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    try { await stat(file); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      // Publish a complete key atomically, including when two processes start together.
      const temp = file + "." + randomBytes(12).toString("hex");
      await writeFile(temp, randomBytes(32).toString("base64"), { flag: "wx", mode: 0o600 });
      try { await link(temp, file); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
      finally { await rm(temp); }
    }
    if ((await stat(file)).mode & 0o077) throw new KeyUnavailable();
    encoded = (await readFile(file, "utf8")).trim();
  }
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded) throw new KeyUnavailable();
  return key;
}

type Provider = DeviceProvider | "google";
type Secret<P extends Provider> = P extends "google" ? GoogleTokens : Credentials;

const context = (id: number, provider: Provider) => Buffer.from("uft:v1:" + id + ":" + provider);

export async function seal<P extends Provider>(id: number, provider: P, credentials: Secret<P>) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await credentialKey(), iv);
  cipher.setAAD(context(id, provider));
  const data = Buffer.concat([cipher.update(JSON.stringify(credentials), "utf8"), cipher.final()]);
  return "v1." + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export async function unseal<P extends Provider>(id: number, provider: P, value: string): Promise<Secret<P>> {
  if (!value.startsWith("v1.")) throw new Error("Unrecognized credential version");
  const data = Buffer.from(value.slice(3), "base64");
  if (data.length < 29 || data.toString("base64") !== value.slice(3)) throw new Error("Invalid credential data");
  const decipher = createDecipheriv("aes-256-gcm", await credentialKey(), data.subarray(0, 12));
  decipher.setAAD(context(id, provider));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
}
