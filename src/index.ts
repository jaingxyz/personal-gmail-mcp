#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 jaingxyz
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildServer } from "./server.js";

async function main(): Promise<void> {
  const server = buildServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Server runs until the client closes stdin.
}

main().catch((err: unknown) => {
  const raw = err instanceof Error ? err.message : String(err);
  console.error("[personal-gmail-mcp] fatal:", raw.replace(/[\r\n]+/g, ""));
  process.exit(1);
});
