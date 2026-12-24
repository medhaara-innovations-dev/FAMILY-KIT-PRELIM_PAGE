import test from "node:test";
import assert from "node:assert/strict";
import { createIdentity, fingerprintOf, openVaultKey, safetyCode, sealVaultKey } from "./emergencyCrypto.js";
import { createVault, decryptItem, encryptItem, exportVaultKeyBytes } from "./vaultCrypto.js";

test("an owner's vault key sealed to a contact opens only with that contact's key", async () => {
  const owner = await createVault("owner passphrase", { iterations: 100_000 });
  const ciphertext = await encryptItem(owner.key, "item-1", { kind: "password", title: "Bank" });
  const contact = await createIdentity();
  const fingerprint = await fingerprintOf(contact.publicKey);
  const raw = await exportVaultKeyBytes(owner.header, "owner passphrase");
  const envelope = await sealVaultKey(raw, contact.publicKey, fingerprint);

  const opened = await openVaultKey(envelope, contact.privateKey, fingerprint);
  assert.deepEqual(await decryptItem(opened, "item-1", ciphertext), { kind: "password", title: "Bank" });

  const other = await createIdentity();
  await assert.rejects(openVaultKey(envelope, other.privateKey, fingerprint));
  await assert.rejects(openVaultKey(envelope, contact.privateKey, "0".repeat(64)));
});

test("sealing refuses a key that does not match the checked fingerprint", async () => {
  const contact = await createIdentity();
  await assert.rejects(sealVaultKey(new Uint8Array(32), contact.publicKey, "f".repeat(64)));
});

test("exporting the vault key needs the right passphrase", async () => {
  const owner = await createVault("owner passphrase", { iterations: 100_000 });
  await assert.rejects(exportVaultKeyBytes(owner.header, "wrong passphrase"));
});

test("safety codes are six digits", () => {
  assert.match(safetyCode("ab".repeat(32)), /^\d{3} \d{3}$/);
  assert.equal(safetyCode("000000000000"), "000 000");
});
