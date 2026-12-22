// Package launchers can install dependencies before an MCP server starts.
export function isLocalMcpCommand(command: string | undefined): boolean {
  return Boolean(command && !/(?:^|[\\/])(?:npx|npm|pnpm|yarn|bunx|bun|deno|uvx|uv)(?:\.cmd|\.exe)?$/i.test(command.trim()));
}

export function isLocalServer(server?: { transportType?: string; registryId?: string | null; command?: string }): boolean {
  return server?.transportType === 'stdio' && !server.registryId && isLocalMcpCommand(server.command);
}
