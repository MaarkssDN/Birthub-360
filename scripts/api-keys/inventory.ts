// scripts/api-keys/inventory.ts
//
// CLI SOMENTE LEITURA do inventário de chaves de API (G4 Silas, R1).
// Lê um JSON local de metadados (array) e imprime o inventário por organização
// e por escopo. NÃO conecta em banco, NÃO usa rede, NÃO liga nenhuma trava e
// recusa entrada com campo de segredo (keyHash/key/token...).
//
//   npx tsx scripts/api-keys/inventory.ts scripts/api-keys/inventory.sample.json
//
// O arquivo de exemplo é 100% sintético. Rodar sobre dado REAL (export da
// tabela "APIKey" sem keyHash/name) é decisão do Marcelo — ver
// docs/api/GUIA-API-V1.md, "Pré-condição da ativação".

import { readFileSync } from 'node:fs';
import {
  type ApiKeyInventoryInput,
  buildApiKeyInventory,
  findSecretFieldsInInventoryInput,
} from '../../src/features/api-keys/apiKey.inventory.js';

const file = process.argv[2];
if (!file) {
  console.error('uso: tsx scripts/api-keys/inventory.ts <metadados.json>');
  process.exit(2);
}
const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
if (!Array.isArray(parsed)) {
  console.error('entrada inválida: esperado um array JSON de chaves (metadados).');
  process.exit(2);
}
const secretFields = findSecretFieldsInInventoryInput(parsed as object[]);
if (secretFields.length > 0) {
  console.error('entrada recusada: contém campo(s) de segredo: ' + secretFields.join(', ') + '.');
  process.exit(3);
}
console.log(JSON.stringify(buildApiKeyInventory(parsed as ApiKeyInventoryInput[]), null, 2));
