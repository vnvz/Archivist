// Função da Vercel: conector MCP do Archivist (POST /mcp e metadados em /.well-known/…;
// reescritas no vercel.json). A implementação e os testes ficam em apps/server/src/mcp/.
export { DELETE, GET, HEAD, OPTIONS, POST } from '../apps/server/src/mcp/vercel';
