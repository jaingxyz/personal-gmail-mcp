// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 jaingxyz

// Integration test: spawns the compiled MCP server as a child process and
// exercises it over stdio with real JSON-RPC messages. No Google API calls —
// `tools/list` is auth-free and self-contained.

import { describe, it, expect } from "vitest";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST_PATH = resolve(HERE, "..", "dist", "index.js");
const describeIfBuilt = existsSync(DIST_PATH) ? describe : describe.skip;

describeIfBuilt("MCP server stdio protocol", () => {
  it("responds to initialize and tools/list with the expected tool surface", async () => {
    const responses = await runServer([
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "integration-test", version: "0" },
        },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ]);

    const init = responses.find((r) => r.id === 1);
    expect(init?.result?.serverInfo?.name).toBe("personal-gmail-mcp");
    expect(init?.result?.protocolVersion).toBe("2024-11-05");

    const list = responses.find((r) => r.id === 2);
    const tools = list?.result?.tools as Array<{
      name: string;
      inputSchema: unknown;
    }>;
    expect(Array.isArray(tools)).toBe(true);

    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [
        "gmail_calendar_cancel_event",
        "gmail_calendar_create_event",
        "gmail_calendar_list_calendars",
        "gmail_calendar_list_events",
        "gmail_calendar_read_event",
        "gmail_calendar_respond_to_invite",
        "gmail_calendar_update_event",
        "gmail_create_draft",
        "gmail_delete",
        "gmail_list_labels",
        "gmail_list_recent",
        "gmail_mark_read",
        "gmail_modify_labels",
        "gmail_read",
        "gmail_reply",
        "gmail_search",
        "gmail_send",
        "gmail_send_draft",
        "gmail_untrash",
        "gmail_whoami",
      ].sort(),
    );

    for (const t of tools) {
      expect(t.inputSchema).toBeTypeOf("object");
    }
  }, 15000);
});

interface RpcMessage {
  jsonrpc: string;
  id?: number;
  method?: string;
  params?: unknown;
  result?: any;
  error?: unknown;
}

async function runServer(messages: object[]): Promise<RpcMessage[]> {
  const child = spawn(process.execPath, [DIST_PATH], {
    env: {
      ...process.env,
      GOOGLE_CLIENT_ID: "integration-test-client-id",
      GOOGLE_CLIENT_SECRET: "integration-test-client-secret",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  for (const m of messages) {
    child.stdin.write(JSON.stringify(m) + "\n");
  }

  let stdout = "";
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });

  await new Promise((r) => setTimeout(r, 1500));
  child.stdin.end();

  await new Promise<void>((resolvePromise) => {
    child.on("exit", () => resolvePromise());
    setTimeout(() => {
      child.kill();
      resolvePromise();
    }, 5000);
  });

  return stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as RpcMessage;
      } catch {
        return null;
      }
    })
    .filter((m): m is RpcMessage => m !== null);
}
