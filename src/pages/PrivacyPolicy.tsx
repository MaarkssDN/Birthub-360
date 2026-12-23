import { useEffect } from 'react';
import { SkipLink } from '../components/a11y/index.js';
import { DsrRequestForm } from '../features/lgpd/pages/DsrRequestForm.js';

export default function PrivacyPolicy() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Política de Privacidade | Birth Hub 360°';
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <div className="min-h-screen bg-bg py-12 px-4 sm:px-6 lg:px-8 font-sans text-ink">
      <SkipLink />
      <main
        id="main-content"
        tabIndex={-1}
        className="max-w-3xl mx-auto vancouver-card p-8 md:p-10 shadow-vancouver"
      >
        <h1 className="text-3xl font-bold mb-6 font-display">
          <span className="vancouver-gradient-text">Política de Privacidade</span>
        </h1>
        <p className="mb-6 text-sm text-ink-2">
          <strong>Última atualização:</strong> 25 de Setembro de 2026
        </p>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">
            1. Categorias de Dados e Finalidade
          </h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            O Birth Hub 360° processa dados pessoais de leads, contatos e clientes, que podem incluir
            nome, e-mail, telefone, cargo e dados corporativos, com a finalidade exclusiva de gestão
            comercial, prospecção e relacionamento (CRM) para o Birth Hub 360°.
          </p>
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">2. Base Legal (LGPD)</h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            O tratamento de dados pessoais é realizado com fundamento no legítimo interesse (Art.
            7º, IX) para prospecção B2B corporativa, no consentimento (Art. 7º, I) para contatos
            opt-in, e na execução de contrato (Art. 7º, V) para clientes ativos, nos termos da Lei
            13.709/2018.
          </p>
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">3. Retenção e Exclusão</h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            Os dados serão retidos apenas pelo tempo necessário para cumprir sua finalidade
            comercial. Solicitações de exclusão e anonimização podem ser feitas através dos canais
            de contato. Contatos que realizem opt-out são bloqueados imediatamente nas campanhas
            futuras.
          </p>
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">
            4. Compartilhamento e Subprocessadores
          </h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            Não vendemos dados pessoais. Compartilhamos dados apenas com provedores estritamente
            necessários (nuvem, IA, provedores de comunicação corporativa), resguardados por
            cláusulas de sigilo e adequação legal. Inclui serviços de Inteligência Artificial para
            enriquecimento e transcrição que não utilizam os dados dos clientes para treinar modelos
            fundacionais abertos.
          </p>
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">5. Direitos do Titular</h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            O titular possui direito a acesso, correção, anonimização, bloqueio ou eliminação de
            dados desnecessários ou tratados em desconformidade, além de portabilidade e revogação
            de consentimento.
          </p>
        </section>

        <section className="mb-6 space-y-3">
          <h2 className="text-xl font-semibold font-display text-ink">
            5.1 Exercer seus direitos (LGPD, art. 18)
          </h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            Você pode solicitar o exercício dos seus direitos pelo formulário abaixo. Enviaremos um
            link de confirmação ao e-mail cadastrado — nenhuma alteração é feita sem essa
            confirmação. O prazo de resposta é de até 15 dias (art. 19). Se você já recebeu um
            e-mail com link de verificação ou acompanhamento, use os links enviados — eles abrem as
            páginas de confirmação e status do pedido.
          </p>
          <DsrRequestForm />
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">6. Contato (DPO)</h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            Dúvidas sobre proteção de dados ou solicitações do titular devem ser direcionadas ao
            nosso Encarregado de Dados (DPO): marcelo.nascimento@birthub360.com.
          </p>
        </section>
      </main>
    </div>
  );
}
