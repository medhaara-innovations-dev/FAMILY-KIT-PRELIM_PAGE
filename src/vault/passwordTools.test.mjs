import test from "node:test";
import assert from "node:assert/strict";
import { generatePassword, matchesSearch, passwordStrength, safeWebsiteUrl } from "./passwordTools.js";

test("generated passwords have the requested length and every character set", () => {
  for (let run = 0; run < 50; run += 1) {
    const value = generatePassword({ length: 16, symbols: true });
    assert.equal(value.length, 16);
    assert.match(value, /[a-z]/);
    assert.match(value, /[A-Z]/);
    assert.match(value, /\d/);
    assert.match(value, /[^a-zA-Z\d]/);
    assert.doesNotMatch(value, /[0O1lI]/);
  }
});

test("symbols can be turned off and length is clamped", () => {
  assert.doesNotMatch(generatePassword({ length: 20, symbols: false }), /[^a-zA-Z\d]/);
  assert.equal(generatePassword({ length: 2 }).length, 8);
  assert.equal(generatePassword({ length: 500 }).length, 64);
});

test("strength labels", () => {
  assert.equal(passwordStrength(""), "");
  assert.equal(passwordStrength("abc123"), "Weak");
  assert.equal(passwordStrength("abcdef1234"), "Fair");
  assert.equal(passwordStrength("Abcdefgh12345!"), "Strong");
});

test("only http and https websites can be opened", () => {
  assert.equal(safeWebsiteUrl("netbanking.hdfcbank.com"), "https://netbanking.hdfcbank.com/");
  assert.equal(safeWebsiteUrl("https://mail.google.com"), "https://mail.google.com/");
  assert.equal(safeWebsiteUrl("javascript:alert(1)"), "");
  assert.equal(safeWebsiteUrl("data:text/html,hi"), "");
  assert.equal(safeWebsiteUrl(""), "");
});

test("search matches title, website and username", () => {
  const entry = { title: "HDFC NetBanking", website: "hdfcbank.com", username: "ravi.k" };
  assert.ok(matchesSearch(entry, "hdfc"));
  assert.ok(matchesSearch(entry, "RAVI"));
  assert.ok(!matchesSearch(entry, "gmail"));
  assert.ok(matchesSearch(entry, " "));
});
