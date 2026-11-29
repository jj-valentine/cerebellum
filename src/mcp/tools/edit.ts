import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { editThought } from '../../capture.js';

export function registerEdit(server: McpServer) {
  server.registerTool(
    'edit',
    {
      description:
        'Replace the text of a stored thought. The new text is re-embedded and re-classified so search reflects it; ' +
        'id, creation date, source and type stay the same (an axiom stays an axiom). ' +
        'Pass the full id or the 8-character id prefix shown by semantic_search or list_recent. ' +
        'Returns the text before and after.',
      inputSchema: {
        id: z.string().describe('Full thought id or unique id prefix, e.g. "891896d9"'),
        content: z.string().min(3).describe('The complete replacement text'),
      },
      annotations: { destructiveHint: true },
    },
    async ({ id, content }) => {
      try {
        const { before, after } = await editThought(id, content);
        return {
          content: [{
            type: 'text' as const,
            text: `✓ Edited ${after.id} (${after.metadata.type})\n\nBefore:\n  ${before.content}\n\nAfter:\n  ${after.content}`,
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
