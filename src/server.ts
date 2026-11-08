import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SERVER_NAME, SERVER_VERSION } from './config.js';
import { registerTools } from './tools.js';

export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        'stockcash-mcp turns a seller\'s own inventory and order CSV exports into cash decisions. ' +
        'Typical flow: validate_exports once, then store_profile {action:"save"} to remember the files, ' +
        'then snapshot to set a baseline, then weekly_digest every week to see what changed. ' +
        'Use cash_summary for a one-screen number, analyze_inventory for the full picture, ' +
        'trend_report to separate "just stopped selling" from "dead for a year", ' +
        'portfolio_digest to see every saved store at once, and demo_report if the user has no files yet. ' +
        'Inventory exports may include an inbound/on-order column; it is subtracted from reorder quantities. ' +
        'Pass availableCash to make the reorder plan respect a budget. ' +
        'Every number is arithmetic on their own data: no scraping, no API keys, no network calls.',
    },
  );

  registerTools(server);
  return server;
}
