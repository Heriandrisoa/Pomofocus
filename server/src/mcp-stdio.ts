// stdio ↔ HTTP bridge for MCP clients that launch a command instead of calling a URL.
// Forwards every message to the running Pomofocus server's /mcp endpoint.
//   node src/mcp-stdio.ts [http://localhost:47615/mcp]   (or POMOFOCUS_MCP_URL)

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = new URL(process.argv[2] ?? process.env.POMOFOCUS_MCP_URL ?? 'http://localhost:47615/mcp');

const local = new StdioServerTransport();
const remote = new StreamableHTTPClientTransport(url);

const log = (m: string) => process.stderr.write(`[pomofocus-mcp] ${m}\n`);

local.onmessage = (msg) => {
  remote.send(msg).catch((e: Error) => {
    log(`${url}: ${e.message}`);
    // Answer requests so the client does not wait forever when the server is down.
    if ('id' in msg && 'method' in msg) {
      void local.send({
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: -32603, message: `Pomofocus server unreachable at ${url} (${e.message})` },
      });
    }
  });
};
remote.onmessage = (msg) => void local.send(msg);
remote.onerror = (e) => log(e.message);
local.onclose = () => void remote.close().finally(() => process.exit(0));

await remote.start();
await local.start();
