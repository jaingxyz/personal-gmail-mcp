// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 jaingxyz
import { describe, it, expect, vi } from "vitest";
import fc from "fast-check";

vi.mock("@napi-rs/keyring", () => ({
  AsyncEntry: class {
    async getPassword(): Promise<string | null> {
      return null;
    }
    async setPassword(_value: string): Promise<void> {}
    async deletePassword(): Promise<void> {}
  },
}));

import {
  buildRawMessage,
  encodeHeaderValue,
  stripCrlf,
  truncate,
} from "../src/tools/helpers.js";
import { extractEmail, splitAddresses } from "../src/tools/send.js";
import { escapeHtml, sanitizeLogValue } from "../src/auth.js";

describe("property-based fuzzing (fast-check)", () => {
  it("stripCrlf never leaves CR or LF characters", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const out = stripCrlf(s);
        expect(out).not.toMatch(/[\r\n]/);
      }),
      { numRuns: 200 },
    );
  });

  it("encodeHeaderValue never emits raw CR/LF and round-trips UTF-8", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const encoded = encodeHeaderValue(s);
        expect(encoded).not.toMatch(/[\r\n]/);
        if (encoded.startsWith("=?UTF-8?B?")) {
          const payload = encoded.slice("=?UTF-8?B?".length, -2);
          expect(Buffer.from(payload, "base64").toString("utf8")).toBe(
            stripCrlf(s),
          );
        } else {
          expect(encoded).toBe(stripCrlf(s));
        }
      }),
      { numRuns: 200 },
    );
  });

  it("buildRawMessage prevents MIME header injection across all header inputs", () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 3 }),
        fc.array(fc.string({ minLength: 1 }), { maxLength: 3 }),
        fc.array(fc.string({ minLength: 1 }), { maxLength: 3 }),
        fc.string(),
        fc.string(),
        fc.string(),
        fc.string(),
        (to, cc, bcc, subject, body, inReplyTo, references) => {
          const raw = buildRawMessage({
            to,
            cc,
            bcc,
            subject,
            body,
            inReplyTo,
            references,
          });
          const decoded = Buffer.from(raw, "base64url").toString("utf8");
          const sepIdx = decoded.indexOf("\r\n\r\n");
          expect(sepIdx).toBeGreaterThan(0);
          const headerBlock = decoded.slice(0, sepIdx);
          const headerLines = headerBlock.split("\r\n");
          const allowedPrefixes = [
            "To: ",
            "Cc: ",
            "Bcc: ",
            "Subject: ",
            "MIME-Version: ",
            "In-Reply-To: ",
            "References: ",
            "Content-Type: ",
            "Content-Transfer-Encoding: ",
          ];
          for (const line of headerLines) {
            expect(
              allowedPrefixes.some((prefix) => line.startsWith(prefix)),
            ).toBe(true);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("truncate respects cap and never leaves a dangling high surrogate", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "grapheme" }),
        fc.integer({ min: 0, max: 100 }),
        (text, max) => {
          const res = truncate(text, max);
          if (max === 0 || text.length <= max) {
            expect(res.truncated).toBe(false);
            expect(res.text).toBe(text);
          } else {
            expect(res.truncated).toBe(true);
            const prefix = res.text.slice(0, -"\n…[truncated]".length);
            expect(prefix.length).toBeLessThanOrEqual(max);
            if (prefix.length > 0) {
              const last = prefix.charCodeAt(prefix.length - 1);
              expect(last < 0xd800 || last > 0xdbff).toBe(true);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("extractEmail and splitAddresses never emit CR/LF", () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        expect(extractEmail(raw)).not.toMatch(/[\r\n]/);
        for (const item of splitAddresses(raw)) {
          expect(extractEmail(item)).not.toMatch(/[\r\n]/);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("escapeHtml neutralizes HTML metacharacters and sanitizeLogValue strips control chars", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const html = escapeHtml(s);
        expect(html).not.toMatch(/[<>"']/);
        const logSafe = sanitizeLogValue(s);
        // eslint-disable-next-line no-control-regex
        expect(logSafe).not.toMatch(/[\r\n\x00-\x1f\x7f]/);
        expect(logSafe.length).toBeLessThanOrEqual(200);
      }),
      { numRuns: 200 },
    );
  });
});
