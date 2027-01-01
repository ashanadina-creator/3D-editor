import type { ModelingApi } from './modelingApi';
import type { ApiResult } from './types';

/** MCP-compatible tool descriptors. Pass these to the host MCP SDK's server.tool(). */
export const MODELING_MCP_TOOLS = [
  {
    name: 'select_elements',
    description: 'Select scene objects or mesh vertices, edges, and faces in the existing 3D editor.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['object', 'group', 'bone', 'vertex', 'edge', 'face'] },
        objectIds: { type: 'array', items: { type: 'string' } },
        activeObjectId: { type: ['string', 'null'] },
        vertexIds: { type: 'array', items: { type: 'number' } },
        edgeKeys: { type: 'array', items: { type: 'string' }, description: 'Canonical edge keys, e.g. "2:7".' },
        faceIds: { type: 'array', items: { type: 'number' } },
        additive: { type: 'boolean', default: false },
      },
      required: ['mode'],
      additionalProperties: false,
    },
  },
  {
    name: 'extrude',
    description: 'Extrude the currently selected mesh faces or edges using the editor mesh operation.',
    inputSchema: {
      type: 'object',
      properties: {
        objectId: { type: 'string', description: 'Defaults to the active object.' },
        distance: { type: 'number', default: 0.45 },
        inset: { type: 'number', default: 0, minimum: -0.5, maximum: 0.85 },
      },
      additionalProperties: false,
    },
  },
] as const;

/** Small transport-neutral dispatcher for MCP tool handlers. */
export function callModelingTool(
  api: ModelingApi,
  name: string,
  args: Record<string, unknown>
): ApiResult {
  if (name === 'select_elements') return api.select(args as Parameters<ModelingApi['select']>[0]);
  if (name === 'extrude') return api.extrude(args as Parameters<ModelingApi['extrude']>[0]);
  return { ok: false, error: `Unknown modeling tool: ${name}` };
}
