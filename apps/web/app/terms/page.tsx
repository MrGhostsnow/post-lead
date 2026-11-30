export const metadata = { title: "Termos de Uso · Post Lead" };

const COMPANY = "SNOW TECH DESENVOLVIMENTO DE SOFTWARES LTDA";
const CONTACT_EMAIL = "techsnow99@gmail.com";
const UPDATED_AT = "30 de novembro de 2026";

export default function TermsPage() {
  return (
    <main className="legal">
      <article className="card legal-card">
        <h1>Termos de Uso do Post Lead</h1>
        <p className="muted">Última atualização: {UPDATED_AT}</p>

        <h2>1. O serviço</h2>
        <p>
          O Post Lead é uma ferramenta de atendimento de leads pelo WhatsApp, operada por {COMPANY} (“nós”). Ela
          conecta o número de WhatsApp de uma empresa cliente (“Cliente”) à WhatsApp Business Platform da Meta para
          responder leads, encaminhá-los à equipe de vendas, enviar lembretes e gerar relatórios.
        </p>

        <h2>2. Contratação e acesso</h2>
        <p>
          O acesso é concedido a Clientes com contrato ativo. O Cliente é responsável pelas pessoas que autoriza a
          usar o painel e por manter a segurança do login delas.
        </p>

        <h2>3. Conexão com o WhatsApp</h2>
        <ul>
          <li>
            Ao conectar o número, o Cliente autoriza o Post Lead a enviar e receber mensagens em nome dele pela
            WhatsApp Business Platform.
          </li>
          <li>
            O Cliente deve cumprir as{" "}
            <a href="https://www.whatsapp.com/legal/business-policy" target="_blank" rel="noreferrer">
              políticas do WhatsApp Business
            </a>{" "}
            e os{" "}
            <a href="https://www.whatsapp.com/legal/business-terms" target="_blank" rel="noreferrer">
              termos da WhatsApp Business Solution
            </a>
            , incluindo obter o consentimento das pessoas antes de enviar mensagens a elas.
          </li>
          <li>
            Cobranças da Meta por conversas ou mensagens são de responsabilidade do Cliente, salvo acordo diferente
            em contrato.
          </li>
          <li>O Cliente pode desconectar o número a qualquer momento.</li>
        </ul>

        <h2>4. Uso permitido</h2>
        <p>O Cliente não pode usar o Post Lead para:</p>
        <ul>
          <li>enviar spam ou mensagens a quem não pediu para recebê-las;</li>
          <li>conteúdo ilegal, enganoso ou que viole direitos de terceiros;</li>
          <li>tentar acessar dados de outros Clientes ou prejudicar o funcionamento da ferramenta.</li>
        </ul>
        <p>Podemos suspender o acesso em caso de violação destes termos ou das políticas da Meta.</p>

        <h2>5. Respostas automáticas e inteligência artificial</h2>
        <p>
          O pré-atendimento pode usar inteligência artificial para responder leads com base nas informações que o
          Cliente cadastra. O Cliente é responsável por manter essas informações corretas e por revisar o
          atendimento. As respostas automáticas podem conter erros e não substituem o atendimento humano.
        </p>

        <h2>6. Dados pessoais</h2>
        <p>
          O tratamento de dados segue a nossa <a href="/privacy">Política de Privacidade</a>. Para pedir a exclusão
          de dados, veja <a href="/data-deletion">Exclusão de dados</a>.
        </p>

        <h2>7. Disponibilidade</h2>
        <p>
          Buscamos manter o serviço disponível, mas ele depende de fornecedores como a Meta e pode ter interrupções.
          Não respondemos por falhas causadas por esses fornecedores ou por mudanças nas regras deles.
        </p>

        <h2>8. Encerramento</h2>
        <p>
          O Cliente pode encerrar o uso conforme o contrato. Ao final, o número é desconectado e os dados do Cliente
          são excluídos, salvo o que a lei exigir que seja mantido.
        </p>

        <h2>9. Alterações</h2>
        <p>Podemos atualizar estes termos. Mudanças relevantes serão avisadas aos Clientes.</p>

        <h2>10. Contato e foro</h2>
        <p>
          {COMPANY} · <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Estes termos seguem a lei brasileira.
        </p>
      </article>
    </main>
  );
}
