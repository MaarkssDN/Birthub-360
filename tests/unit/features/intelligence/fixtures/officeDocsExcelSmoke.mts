// Executado em Node ESM REAL (via tsx), sem mocks: o vitest transforma módulos e escondia que
// `import * as ExcelJS from 'exceljs'` (CJS) não expõe `Workbook` no namespace ESM do Node.
import { universalOfficeDocsTool } from '../../../../../src/features/intelligence/tools/universalOfficeDocsTool.ts';
import { runWithContext } from '../../../../../src/lib/context.ts';

const raw = await runWithContext({ organizationId: 'org-smoke', userId: 'u-smoke' }, () =>
  universalOfficeDocsTool.invoke({
    docType: 'excel_or_gsheet',
    title: 'Planilha',
    sheetColumns: ['A', 'B'],
    sheetRows: [['1', '2']],
    syncCloud: 'none',
  } as never),
);
const parsed = JSON.parse(String(raw));
process.stdout.write(`RESULT:${JSON.stringify({ success: parsed.success, error: parsed.error, details: parsed.details, bytes: parsed.formatMetadata?.xlsxByteLength })}\n`);
process.exit(0);
