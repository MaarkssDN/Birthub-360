import { SkipLink } from '../components/a11y/index.js';

export default function TermsOfUse() {
  return (
    <div className="min-h-screen bg-bg py-12 px-4 sm:px-6 lg:px-8 font-sans text-ink">
      <SkipLink />
      <main
        id="main-content"
        tabIndex={-1}
        className="max-w-3xl mx-auto vancouver-card p-8 md:p-10 shadow-vancouver"
      >
        <h1 className="text-3xl font-bold mb-6 font-display">
          <span className="vancouver-gradient-text">Termos de Uso</span>
        </h1>
        <p className="mb-6 text-sm text-ink-2">
          <strong>Última atualização:</strong> 25 de Setembro de 2026
        </p>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">1. Aceitação</h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            Ao utilizar a plataforma Birth Hub 360, você concorda em se vincular aos presentes
            Termos de Uso. Se não concordar, não utilize os serviços.
          </p>
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">2. Uso da Plataforma</h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            O Birth Hub 360 é um sistema de CRM e prospecção corporativa licenciado para Birthub
            360º. O uso restringe-se a funcionários e prestadores autorizados.
          </p>
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">3. Responsabilidades</h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            O usuário é responsável pela manutenção do sigilo de suas credenciais de acesso. O mau
            uso do sistema, incluindo extração em massa indevida ou uso comercial não autorizado das
            informações, configura violação passível de bloqueio e medidas legais.
          </p>
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">
            4. Propriedade Intelectual
          </h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            Todos os direitos sobre a plataforma, software, marcas, logotipos e conteúdos
            proprietários pertencem à Birthub 360º e seus licenciadores.
          </p>
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">5. Modificações</h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            Estes termos poderão ser modificados a qualquer tempo, sendo as alterações comunicadas
            no acesso à plataforma.
          </p>
        </section>

        <section className="mb-6 space-y-2">
          <h2 className="text-xl font-semibold font-display text-ink">6. Foro</h2>
          <p className="text-sm text-ink-2 leading-relaxed">
            As partes elegem o foro da Comarca de Ribeirão Preto - São Paulo para dirimir eventuais
            litígios.
          </p>
        </section>
      </main>
    </div>
  );
}
