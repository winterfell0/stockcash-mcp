import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SERVER_NAME, SERVER_VERSION } from './config.js';
import { registerTools } from './tools.js';

export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        'stockcash-mcp turns a seller\'s own inventory and order CSV exports into cash decisions. ' +
        'Exactly 4 tools exist: cash_summary (one-screen cash picture, brief by default, detail:"full" for the markdown ladder), ' +
        'dead_stock_report (what is dead/slow and how to free the cash), reorder_plan (what and when to reorder), ' +
        'and weekly_digest (what changed since the last digest run — saves a snapshot each run, so run it weekly). ' +
        'Do not call any other tool name; nothing else is registered. ' +
        'Hosted tools cannot read local file paths: pass inventoryCsv/ordersCsv as CSV text, ' +
        'or pass datasetId (a token from the stockcash upload page) and reuse the same datasetId for weekly_digest. ' +
        'Inventory exports may include an inbound/on-order column; it is subtracted from reorder quantities. ' +
        'Pass availableCash to make the reorder plan respect a budget. ' +
        'Every number is arithmetic on their own data: no scraping, no API keys, no network calls.',
    },
  );

  registerTools(server);
  return server;
}
