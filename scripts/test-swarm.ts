import dotenv from 'dotenv';

dotenv.config();

// Tenant explícito e fail-closed (71 Clara): a simulação nunca roda sem
// organização nomeada — sem tenant, o supervisor recusa a missão (Lote 1).
// Guarda antes dos imports do runtime: a cadeia valida env ao importar.
const organizationId = process.env.SWARM_TEST_ORGANIZATION_ID?.trim();
if (!organizationId) {
  console.error(
    '❌ Defina SWARM_TEST_ORGANIZATION_ID com o id de uma organização sintética/de teste. ' +
      'A simulação não executa sem tenant explícito.',
  );
  process.exit(1);
}

async function runSimulation() {
  const { SwarmOrchestrator } = await import(
    '../src/features/intelligence/agents/supervisor.agent.js'
  );
  const { requestContext } = await import('../src/lib/async-context.js');
  console.log('🐝 INICIANDO SIMULAÇÃO DO ENXAME (SWARM) 🐝');

  const swarm = new SwarmOrchestrator();

  // Um cenário complexo para a IA decidir o que fazer
  const mission = `Acabei de importar um lead da empresa "TransLogística Express" (ID: 999123).
Eles têm frota de 50 caminhões e faturamento alto, mas não sei como abordá-los e precisamos qualificar o risco e sugerir um quebra-gelo B2B.`;

  console.log(`👤 USUÁRIO: "${mission}"\n`);
  console.log('🔄 SUPERVISOR: Analisando missão e invocando agentes...\n');

  try {
    const messages = await requestContext.run({ tenantId: organizationId }, () =>
      swarm.executeMission(mission, 'simulation-123'),
    );

    console.log('📜 TRILHA DE EXECUÇÃO DOS AGENTES');

    messages.forEach((m: any, i: number) => {
      const role = m._getType().toUpperCase();
      const content = m.content;

      // Highlight the routing and sub-agent results
      if (
        content.startsWith('Encaminhando para') ||
        content.startsWith('Missão avaliada') ||
        content.startsWith('Encerrando o roteamento')
      ) {
        console.log(`\n👑 SUPERVISOR DECIDIU:`);
        console.log(`   ${content}`);
      } else if (i === messages.length - 1) {
        console.log(`\n🏁 SÍNTESE FINAL:`);
        console.log(`   ${content}`);
      } else {
        if (i === 0) return; // Skip user message
        console.log(`\n🤖 AGENTE ESPECIALISTA RETORNOU [${role}]:`);
        console.log(`   ${content}`);
      }
    });

    console.log('\n✅ SIMULAÇÃO CONCLUÍDA.');
  } catch (error) {
    console.error('❌ ERRO NA SIMULAÇÃO:', error);
  }
}

runSimulation().catch((error) => {
  console.error('❌ ERRO NA SIMULAÇÃO:', error);
  process.exit(1);
});
