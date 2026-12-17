import { Router, type Request, type Response } from 'express';
import { getDatabase } from '../db.js';
import { formatLeadRow } from '../utils/formatLead.js';
import { requireTenantScope, tenantCompany } from '../auth.js';
import { normalizeCompany } from './auth.routes.js';

export const campaignsRouter = Router();

// Handoff 12→05 (F2): TODAS as rotas deste router passam pelo guard de
// tenant (sessão + company) — defesa em profundidade caso o router seja
// montado fora do apiRouter. As queries abaixo filtram por `company` da
// sessão; sem esse filtro qualquer autenticado lia campanhas/leads de
// todas as empresas (cross-tenant/LGPD).
campaignsRouter.use(requireTenantScope);

// Comparação case-insensitive e tolerante a espaços — o valor gravado em
// `company` vem do cadastro legado e pode divergir em caixa do valor da
// sessão (ambos passam por normalizeCompany no login).
function companyClause(column: string): string {
  return `LOWER(TRIM(COALESCE(${column}, ''))) = ?`;
}

function sameCompany(a: unknown, b: string): boolean {
  return (
    (normalizeCompany(a) ??
      String(a ?? '')
        .trim()
        .toLowerCase()) === b
  );
}

// 4. Campaigns API
// Paginado (limit/offset opcionais) para não carregar a tabela inteira conforme a
// base cresce; sem os parâmetros, mantém um teto razoável em vez de "tudo".
campaignsRouter.get('/campaigns', async (req: Request, res: Response) => {
  try {
    const db = await getDatabase();
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 50), 200);
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const company = tenantCompany(req);
    const result = await db.exec(
      `
      SELECT c.*,
        (SELECT COUNT(*) FROM leads l WHERE l.campaign_id = c.id AND ${companyClause('l.company')}) as leads_count,
        (SELECT COUNT(*) FROM messages m WHERE m.campaign_id = c.id) as messages_count
      FROM campaigns c
      WHERE ${companyClause('c.company')}
      ORDER BY c.created_at DESC
      LIMIT ? OFFSET ?
    `,
      [company, company, limit, offset],
    );

    if (result.length === 0) {
      return res.json([]);
    }

    const cols = result[0].columns;
    const campaigns = result[0].values.map((row) => {
      const obj: any = {};
      cols.forEach((col, idx) => {
        obj[col] = row[idx];
      });
      return obj;
    });

    res.json(campaigns);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get Leads assigned to a specific user (limit/offset opcionais; teto alto por
// padrão porque a tela do vendedor precisa da carteira inteira dele para o Kanban)
campaignsRouter.get('/users/:userId/leads', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const db = await getDatabase();
    // O vendedor alvo precisa pertencer à MESMA company da sessão — sem isso,
    // qualquer usuário autenticado lia a carteira de leads de outro tenant.
    const userRes = await db.exec(`SELECT company FROM users WHERE id = ?`, [userId]);
    if (userRes.length === 0 || userRes[0].values.length === 0) {
      return res.status(404).json({ error: 'Vendedor não encontrado.' });
    }
    const company = tenantCompany(req);
    // 404 (não 403): não revelar a existência de um userId de outro tenant —
    // mesma política adotada nas rotas de leads.
    if (!sameCompany(userRes[0].values[0][0], company)) {
      return res.status(404).json({ error: 'Vendedor não encontrado.' });
    }
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 500), 2000);
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const leadsRes = await db.exec(
      `SELECT * FROM leads WHERE assigned_to = ? AND ${companyClause('company')} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [userId, company, limit, offset],
    );
    const leads: any[] = [];
    if (leadsRes.length > 0) {
      const lCols = leadsRes[0].columns;
      for (const row of leadsRes[0].values) {
        const leadObj: any = {};
        lCols.forEach((col, idx) => {
          leadObj[col] = row[idx];
        });

        const msgRes = await db.exec(
          `SELECT * FROM messages WHERE lead_id = ? ORDER BY created_at ASC`,
          [leadObj.id],
        );
        const messages: any[] = [];
        if (msgRes.length > 0) {
          const mCols = msgRes[0].columns;
          msgRes[0].values.forEach((mRow) => {
            const msgObj: any = {};
            mCols.forEach((col, idx) => {
              msgObj[col] = mRow[idx];
            });
            messages.push(msgObj);
          });
        }

        leads.push(formatLeadRow(leadObj, messages));
      }
    }
    res.json(leads);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});


export interface DistributionSeller {
  id: string;
  company?: string | null;
  [key: string]: unknown;
}

export interface DistributionLeadRow {
  assigned_to: string;
  total_leads: number | string;
  [key: string]: unknown;
}

/**
 * Agrupa as linhas da query única de distribuição por vendedor.
 * `total_leads` vem do COUNT(*) OVER (PARTITION BY assigned_to) — total real,
 * mesmo com a lista limitada a 200 por vendedor no SQL.
 */
export function buildLeadDistribution(
  sellers: DistributionSeller[],
  rows: DistributionLeadRow[],
): Record<string, { sellers: any[]; totalLeads: number }> {
  const leadsBySeller = new Map<string, any[]>();
  const totalBySeller = new Map<string, number>();
  for (const row of rows) {
    const { assigned_to, total_leads, ...lead } = row;
    totalBySeller.set(assigned_to, Number(total_leads) || 0);
    const list = leadsBySeller.get(assigned_to) ?? [];
    list.push({ ...lead, stage: lead.stage || 'prospecto' });
    leadsBySeller.set(assigned_to, list);
  }

  const groups: Record<string, { sellers: any[]; totalLeads: number }> = {
    birthhub360: { sellers: [], totalLeads: 0 },
  };
  for (const seller of sellers) {
    const totalLeads = totalBySeller.get(seller.id) ?? 0;
    const groupKey = seller.company || 'birthhub360';
    if (!groups[groupKey]) {
      groups[groupKey] = { sellers: [], totalLeads: 0 };
    }
    groups[groupKey].sellers.push({
      user: seller,
      leads: leadsBySeller.get(seller.id) ?? [],
      totalLeads,
    });
    groups[groupKey].totalLeads += totalLeads;
  }
  return groups;
}

// Distribuição: leads atribuídos, agrupados por vendedor (para o painel do admin)
campaignsRouter.get('/leads/distribution', async (req: Request, res: Response) => {
  try {
    const db = await getDatabase();
    const company = tenantCompany(req);

    // 'gestor' não é vendedor (não entra no rodízio de leads em /api/prospect) — só
    // role='user' representa um vendedor de verdade nessa visão de distribuição.
    // Escopo: somente vendedores da MESMA company da sessão (antes listava todos).
    const usersRes = await db.exec(
      `SELECT id, email, name, role, company FROM users WHERE role = 'user' AND ${companyClause('company')} ORDER BY name ASC`,
      [company],
    );
    const sellers: any[] = (usersRes[0]?.values || []).map((row) => ({
      id: row[0],
      email: row[1],
      name: row[2],
      role: row[3],
      company: row[4] || 'birthhub360',
    }));

    // Query única (antes: 2 queries por vendedor — COUNT + lista).
    // ROW_NUMBER limita a 200 leads por vendedor; COUNT(*) OVER traz o
    // total real por vendedor sem subestimar o painel do gestor.
    const leadsRes = await db.exec(
      `SELECT assigned_to, id, name, segment, company_type, stage, domain, created_at, total_leads
       FROM (
         SELECT assigned_to, id, name, segment, company_type, stage, domain, created_at,
           COUNT(*) OVER (PARTITION BY assigned_to) AS total_leads,
           ROW_NUMBER() OVER (PARTITION BY assigned_to ORDER BY created_at DESC) AS rn
         FROM leads
         WHERE assigned_to IS NOT NULL AND ${companyClause('company')}
       ) ranked
       WHERE rn <= 200
       ORDER BY assigned_to, created_at DESC`,
      [company],
    );
    const rows: DistributionLeadRow[] = [];
    if (leadsRes.length > 0) {
      const cols = leadsRes[0].columns;
      for (const values of leadsRes[0].values) {
        const obj: any = {};
        cols.forEach((col, idx) => {
          obj[col] = values[idx];
        });
        rows.push(obj);
      }
    }

    const groups = buildLeadDistribution(sellers, rows);

    res.json(groups);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

campaignsRouter.get('/campaigns/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const db = await getDatabase();
    const company = tenantCompany(req);

    const campRes = await db.exec(
      `SELECT * FROM campaigns WHERE id = ? AND ${companyClause('company')}`,
      [id, company],
    );
    if (campRes.length === 0 || campRes[0].values.length === 0) {
      return res.status(404).json({ error: 'Campanha não encontrada.' });
    }

    const campCols = campRes[0].columns;
    const campObj: any = {};
    campCols.forEach((col, idx) => {
      campObj[col] = campRes[0].values[0][idx];
    });

    // Get leads (mesma company da campanha/sessão)
    const leadsRes = await db.exec(
      `SELECT * FROM leads WHERE campaign_id = ? AND ${companyClause('company')} ORDER BY created_at ASC`,
      [id, company],
    );
    const leads: any[] = [];
    if (leadsRes.length > 0) {
      const lCols = leadsRes[0].columns;
      for (const row of leadsRes[0].values) {
        const leadObj: any = {};
        lCols.forEach((col, idx) => {
          leadObj[col] = row[idx];
        });

        // Get messages for this lead
        const msgRes = await db.exec(
          `SELECT * FROM messages WHERE lead_id = ? ORDER BY created_at ASC`,
          [leadObj.id],
        );
        const messages: any[] = [];
        if (msgRes.length > 0) {
          const mCols = msgRes[0].columns;
          msgRes[0].values.forEach((mRow) => {
            const msgObj: any = {};
            mCols.forEach((col, idx) => {
              msgObj[col] = mRow[idx];
            });
            messages.push(msgObj);
          });
        }

        leads.push(formatLeadRow(leadObj, messages));
      }
    }

    campObj.leads = leads;
    res.json(campObj);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
