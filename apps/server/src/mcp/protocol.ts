/**
 * Núcleo do protocolo MCP (Model Context Protocol) do conector do Archivist (`docs/MCP.md`):
 * JSON-RPC 2.0 sem estado, só com o que o conector usa (`initialize`, `ping`, `tools/list`,
 * `tools/call` e notificações). Sem dependências: a superfície é pequena e coberta por testes.
 *
 * Erros de argumento de uma ferramenta voltam como resultado com `isError` (o modelo lê e
 * corrige a chamada), como pede a especificação; ferramenta inexistente é erro JSON-RPC.
 */

/** Versões da especificação aceitas, da mais nova para a mais antiga. */
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

export const JSONRPC_PARSE_ERROR = -32700;
export const JSONRPC_INVALID_REQUEST = -32600;
export const JSONRPC_METHOD_NOT_FOUND = -32601;
export const JSONRPC_INVALID_PARAMS = -32602;
export const JSONRPC_INTERNAL_ERROR = -32603;

export type JsonSchema = Readonly<Record<string, unknown>>;

export interface ToolResult {
  readonly text: string;
  readonly isError?: boolean;
}

export interface McpTool<C> {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  run(args: Readonly<Record<string, unknown>>, context: C): Promise<ToolResult>;
}

export interface McpServerInfo {
  readonly name: string;
  readonly title: string;
  readonly version: string;
  readonly instructions: string;
}

/** Argumento inválido: vira resultado com `isError`, com a mensagem para o modelo. */
export class ToolInputError extends Error {}

export interface JsonRpcResponse {
  readonly jsonrpc: '2.0';
  readonly id: string | number | null;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const rpcError = (
  id: string | number | null,
  code: number,
  message: string,
): JsonRpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } });

/** Versão a responder no `initialize`: a pedida, se aceita; senão a mais nova. */
export function negotiateVersion(requested: unknown): string {
  return typeof requested === 'string' &&
    (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : LATEST_PROTOCOL_VERSION;
}

/**
 * Trata UMA mensagem JSON-RPC. Devolve `null` para notificações e respostas do cliente
 * (o HTTP responde 202 sem corpo).
 */
export async function handleRpcMessage<C>(
  message: unknown,
  server: McpServerInfo,
  tools: readonly McpTool<C>[],
  context: C,
  logger?: Pick<Console, 'error'>,
): Promise<JsonRpcResponse | null> {
  if (!isObject(message) || message['jsonrpc'] !== '2.0') {
    return rpcError(null, JSONRPC_INVALID_REQUEST, 'Invalid JSON-RPC 2.0 message.');
  }
  const rawId = message['id'];
  const hasId = 'id' in message && rawId !== undefined;
  const method = message['method'];
  if (typeof method !== 'string') {
    // Resposta do cliente a um pedido nosso (não fazemos nenhum) ou mensagem inválida.
    return hasId && ('result' in message || 'error' in message)
      ? null
      : rpcError(null, JSONRPC_INVALID_REQUEST, 'Missing method.');
  }
  if (!hasId) return null; // notificação (`notifications/initialized`, `…/cancelled`…)
  if (typeof rawId !== 'string' && typeof rawId !== 'number') {
    return rpcError(null, JSONRPC_INVALID_REQUEST, 'Invalid id.');
  }
  const id = rawId;
  const params = message['params'] === undefined ? {} : message['params'];
  if (!isObject(params)) return rpcError(id, JSONRPC_INVALID_PARAMS, 'params must be an object.');

  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiateVersion(params['protocolVersion']),
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: server.name, title: server.title, version: server.version },
          instructions: server.instructions,
        },
      };
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: tools.map((tool) => ({
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: {
              title: tool.title,
              readOnlyHint: true,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: false,
            },
          })),
        },
      };
    case 'tools/call': {
      const name = params['name'];
      const tool = tools.find((t) => t.name === name);
      if (!tool) return rpcError(id, JSONRPC_INVALID_PARAMS, `Unknown tool: ${String(name)}`);
      const args = params['arguments'] === undefined ? {} : params['arguments'];
      if (!isObject(args)) {
        return toolResponse(id, { text: 'arguments must be an object.', isError: true });
      }
      try {
        return toolResponse(id, await tool.run(args, context));
      } catch (error) {
        if (error instanceof ToolInputError) {
          return toolResponse(id, { text: error.message, isError: true });
        }
        logger?.error(`mcp: tool ${tool.name} failed`, error);
        return toolResponse(id, {
          text: 'Archivist could not complete this request right now. Try again in a moment.',
          isError: true,
        });
      }
    }
    default:
      return rpcError(id, JSONRPC_METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

function toolResponse(id: string | number, result: ToolResult): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [{ type: 'text', text: result.text }],
      ...(result.isError ? { isError: true } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Leitura dos argumentos (sem biblioteca de esquema)
// ---------------------------------------------------------------------------

export function optionalString(
  args: Readonly<Record<string, unknown>>,
  key: string,
  maxLength = 200,
): string | null {
  const value = args[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new ToolInputError(`"${key}" must be a string.`);
  if (value.length > maxLength) {
    throw new ToolInputError(`"${key}" is too long (max ${maxLength} characters).`);
  }
  return value;
}

export function requiredString(
  args: Readonly<Record<string, unknown>>,
  key: string,
  maxLength = 200,
): string {
  const value = optionalString(args, key, maxLength);
  if (value === null || value.trim() === '') throw new ToolInputError(`"${key}" is required.`);
  return value;
}

export function optionalBoolean(
  args: Readonly<Record<string, unknown>>,
  key: string,
  fallback: boolean,
): boolean {
  const value = args[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') throw new ToolInputError(`"${key}" must be true or false.`);
  return value;
}

export function optionalInteger(
  args: Readonly<Record<string, unknown>>,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const value = args[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ToolInputError(`"${key}" must be an integer from ${min} to ${max}.`);
  }
  return value;
}

export function optionalStringList(
  args: Readonly<Record<string, unknown>>,
  key: string,
  maxItems = 50,
): readonly string[] {
  const value = args[key];
  if (value === undefined || value === null) return [];
  const list = typeof value === 'string' ? [value] : value;
  if (
    !Array.isArray(list) ||
    list.length > maxItems ||
    list.some((item) => typeof item !== 'string' || item.length > 200)
  ) {
    throw new ToolInputError(`"${key}" must be a list of up to ${maxItems} strings.`);
  }
  return list as string[];
}
