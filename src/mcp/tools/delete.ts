import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getThoughtByIdOrPrefix, deleteById } from '../../db.js';

export function registerDelete(server: McpServer) {
  server.registerTool(
    'delete',
    {
      description:
        'Permanently delete a stored thought. ' +
        'Pass the full id or the 8-character id prefix shown by semantic_search or list_recent. ' +
        'A prefix that matches more than one thought is refused. Returns the deleted text.',
      inputSchema: {
        id: z.string().describe('Full thought id or unique id prefix, e.g. "891896d9"'),
      },
      annotations: { destructiveHint: true },
    },
    async ({ id }) => {
      try {
        const thought = await getThoughtByIdOrPrefix(id);
        await deleteById(thought.id);
        return {
          content: [{
            type: 'text' as const,
            text: `✓ Deleted ${thought.id} (${thought.metadata.type}, ${new Date(thought.created_at).toLocaleDateString()})\n  ${thought.content}`,
          }],
        };
      } catch (err) {
        return {
          content: [{ type: 'text' as const, text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
          isError: true,
        };
      }
    },
  );
}
