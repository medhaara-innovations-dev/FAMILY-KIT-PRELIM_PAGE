// Run: node --test src/vault/vaultCrypto.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changePassphrase, createVault, decryptBytes, decryptItem, encryptBytes, encryptItem, blobContext,
  formatRecoveryKey, parseRecoveryKey, unlockWithPassphrase, unlockWithRecoveryKey,
} from "./vaultCrypto.js";

const fast = { iterations: 100_000 };
const card = { kind: "card", bank: "Test Bank", number: "4111111111111111", expiry: "12/30", cvv: "123" };

test("recovery key formats and parses back to the same bytes", () => {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const text = formatRecoveryKey(bytes);
  assert.match(text, /^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
  assert.deepEqual(parseRecoveryKey(text.toLowerCase()), bytes);
  assert.throws(() => parseRecoveryKey("too-short"), /32-character/);
});

test("passphrase unlock round-trips an item", async () => {
  const vault = await createVault("correct horse", fast);
  const sealed = await encryptItem(vault.key, "item-1", card);
  assert.ok(!sealed.includes("4111"), "ciphertext must not contain the card number");
  const key = await unlockWithPassphrase(vault.header, "correct horse");
  assert.deepEqual(await decryptItem(key, "item-1", sealed), card);
});

test("session keys cannot be exported", async () => {
  const vault = await createVault("correct horse", fast);
  await assert.rejects(crypto.subtle.exportKey("raw", vault.key));
  const key = await unlockWithPassphrase(vault.header, "correct horse");
  await assert.rejects(crypto.subtle.exportKey("raw", key));
});

test("wrong passphrase is rejected", async () => {
  const vault = await createVault("correct horse", fast);
  await assert.rejects(unlockWithPassphrase(vault.header, "wrong horse"), /not correct/);
});

test("short passphrases are refused", async () => {
  await assert.rejects(createVault("short", fast), /at least 8/);
});

test("ciphertext is bound to its item id and detects tampering", async () => {
  const vault = await createVault("correct horse", fast);
  const sealed = await encryptItem(vault.key, "item-1", card);
  await assert.rejects(decryptItem(vault.key, "item-2", sealed), /could not be opened/);
  const bytes = Buffer.from(sealed, "base64");
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(decryptItem(vault.key, "item-1", bytes.toString("base64")), /could not be opened/);
});

test("images are bound to item and side", async () => {
  const vault = await createVault("correct horse", fast);
  const image = crypto.getRandomValues(new Uint8Array(5000));
  const sealed = await encryptBytes(vault.key, image, blobContext("item-1", "front"));
  assert.deepEqual(await decryptBytes(vault.key, sealed, blobContext("item-1", "front")), image);
  await assert.rejects(decryptBytes(vault.key, sealed, blobContext("item-1", "back")));
});

test("recovery key unlocks and can set a new passphrase", async () => {
  const vault = await createVault("correct horse", fast);
  const sealed = await encryptItem(vault.key, "item-1", card);
  const recovered = await unlockWithRecoveryKey(vault.header, vault.recoveryKey);
  assert.deepEqual(await decryptItem(recovered, "item-1", sealed), card);

  const changed = await changePassphrase(vault.header, { recoveryKey: vault.recoveryKey }, "battery staple", fast);
  await assert.rejects(unlockWithPassphrase(changed.header, "correct horse"));
  const key = await unlockWithPassphrase(changed.header, "battery staple");
  assert.deepEqual(await decryptItem(key, "item-1", sealed), card);
  // The recovery key keeps working after a passphrase change.
  assert.deepEqual(await decryptItem(await unlockWithRecoveryKey(changed.header, vault.recoveryKey), "item-1", sealed), card);
});

test("wrong recovery key is rejected", async () => {
  const vault = await createVault("correct horse", fast);
  const other = formatRecoveryKey(crypto.getRandomValues(new Uint8Array(20)));
  await assert.rejects(unlockWithRecoveryKey(vault.header, other), /not correct/);
});
