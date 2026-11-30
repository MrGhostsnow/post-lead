export const metadata = { title: "Exclusão de dados · Post Lead" };

const CONTACT_EMAIL = "techsnow99@gmail.com";

export default function DataDeletionPage() {
  return (
    <main className="legal">
      <article className="card legal-card">
        <h1>Como pedir a exclusão dos seus dados</h1>

        <h2>Se você conversou com uma empresa pelo WhatsApp</h2>
        <p>
          Envie um e-mail para <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> com o assunto “Exclusão de
          dados” e informe o número de telefone usado no WhatsApp (com DDD). Se souber, diga também o nome da empresa
          com quem conversou.
        </p>
        <p>
          Excluímos o seu contato, as mensagens e o histórico de atendimento ligados a esse número em até 15 dias e
          confirmamos por e-mail. Você também pode pedir a exclusão diretamente à empresa com quem conversou.
        </p>

        <h2>Se você é cliente do Post Lead</h2>
        <ul>
          <li>Para desconectar o WhatsApp, fale com a gente pelo mesmo e-mail.</li>
          <li>
            Para excluir todos os dados da sua empresa (leads, conversas, equipe e relatórios), envie o pedido do
            e-mail cadastrado como administrador. A exclusão é feita em até 15 dias, salvo o que a lei exigir que
            seja mantido.
          </li>
        </ul>

        <h2>Login com Facebook</h2>
        <p>
          O Post Lead usa o login da Meta apenas para o cliente conectar o número de WhatsApp. Se quiser remover essa
          conexão, vá em Configurações do Facebook → Segurança e login → Apps e sites, remova o “Post Lead” e envie
          o pedido de exclusão por e-mail como descrito acima.
        </p>

        <p className="muted">
          Mais detalhes na nossa <a href="/privacy">Política de Privacidade</a>.
        </p>
      </article>
    </main>
  );
}
