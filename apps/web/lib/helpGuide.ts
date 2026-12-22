/**
 * What the help assistant knows about the panel. Written from the screens as
 * they are; update it when a screen changes, or the assistant will describe
 * the old one.
 */
export const HELP_GUIDE = `
# Post Lead — guia do painel

O Post Lead recebe os leads que chegam pelo WhatsApp dos clientes da agência, mede o tempo de resposta da equipe, faz o pré-atendimento com IA, avalia a qualidade do atendimento e envia campanhas. O painel é usado pela equipe da agência.

## Barra lateral (à esquerda)
- "Visão geral": a tela inicial, com a saúde de todos os clientes.
- Lista de clientes: cada um mostra quantos leads estão atrasados (número vermelho) ou aguardando resposta (número amarelo), ou "sem WhatsApp" se ainda não conectou. "+ Novo cliente" cadastra outro.
- "Modelos de mensagem": modelos do WhatsApp (os da agência e os do sistema).
- "Sandbox": simula mensagens recebidas para testar sem um WhatsApp real.
- No pé da barra: o e-mail de quem está logado, o botão de lua/sol que alterna entre modo escuro e claro (fica salvo neste navegador) e "Sair".
- Botão "Ajuda" (canto inferior direito): este assistente.
- No celular, a barra lateral vira uma barra no topo.

## Visão geral (tela inicial)
- Um cartão por cliente, com os que precisam de atenção primeiro: atrasados, depois aguardando, depois sem WhatsApp.
- Cada cartão mostra leads em 7 dias, o tempo de resposta da equipe (mediana), quantos estão em aberto e uma barra com atrasados, aguardando e em dia. Clique para abrir o cliente.

## Cadastrar um cliente (Clientes → Novo cliente)
- Nome: como o cliente aparece no painel.
- Quem atende: "O próprio dono" (o dono recebe todos os leads, lembretes e relatório) ou "Equipe de vendedores" (vendedores recebem os leads em rodízio; o gestor recebe alertas de atraso e o relatório semanal).
- Pessoas que recebem avisos: nome, WhatsApp e função (Vendedor ou Gestor).
- Atendimento automático:
  - Primeira resposta ao lead: sai em segundos, como texto livre. Deve ser neutra, porque um número que não é lead pode recebê-la.
  - Prazo para responder (X, minutos): depois disso o lead fica Atrasado e o responsável é avisado.
  - Conversa parada (Y, dias): depois disso o vendedor é avisado com um botão Cancelar; sem cancelamento em 2 horas, a mensagem de retomada vai para o lead. No máximo duas vezes por lead.
  - Retornos para quem parou de responder: "depois de N minutos/horas/dias, enviar Retorno padrão 1, 2 ou Retomada padrão". Contados a partir da primeira resposta; param se o lead responder ou alguém da equipe falar com ele.
  - Mensagem fora do horário e horários de seg a sex e sábado.
- Avaliação do atendimento: o que vende, formas de pagamento e crediário, entrega e montagem, campanhas ativas, tom de voz e quais critérios avaliar. Desligue o que não faz sentido (ex.: "cidade do cliente" numa loja só online). Saudação, sondagem, tempo de resposta e escrita valem sempre.
- Para mudar depois: página do cliente → "Configurar".

## Conectar o WhatsApp do cliente (página do cliente, em "Cliente e conta")
- Botão "Conectar WhatsApp": abre o cadastro da Meta.
- Quem deve fazer: o próprio cliente, logado no Facebook dele, escolhendo o portfólio empresarial da empresa dele. O número fica em nome do cliente; a agência entra como parceira. Não use o Facebook da agência para conectar clientes: o número ficaria no portfólio errado e há limite de portfólios por conta.
- Se o número já usa o app WhatsApp Business no celular: escolha conectar o app existente e escaneie o QR code no app. O número continua funcionando no app (coexistência). Contatos e histórico de até 180 dias só podem ser importados nas primeiras 24 horas.
- O app WhatsApp Business precisa ser aberto pelo menos a cada 13 dias, senão a Meta desliga a conexão.
- "Número sem WhatsApp no celular? Conectar só pela API": confirma por SMS e o número deixa de funcionar no app.
- Depois de conectar, a página mostra uma lista de verificações (autorização, mensagens chegando, número, contatos, histórico, modelos). Todas devem ficar marcadas.
- Um número só pode estar em um cliente. Para reconectar: "Reconectar WhatsApp".
- A Meta cobra as mensagens iniciadas pela empresa (modelos) no cartão do portfólio do cliente. A agência pode cadastrar o cartão dela no portfólio do cliente, se for ela quem paga.

## Página do cliente
- No topo: botões "IA de atendimento", "Campanhas", "Qualidade do atendimento" e "Configurar" (edita o cadastro).
- Números da semana: leads em 7 dias, % respondidos em até 1 minuto, tempo de resposta da equipe (mediana), quantos ficaram sem resposta, atrasados agora, vendas.
- Fila de leads, à esquerda:
  - "Precisam de resposta agora": leads esperando a equipe, quem espera há mais tempo primeiro, com o tempo de espera em números grandes. Vermelho = além do prazo; amarelo = ainda dentro do prazo.
  - "Com a IA agora": leads que a IA ainda está atendendo.
  - "Em atendimento": leads em andamento sem resposta pendente.
  - "Encerrados": os últimos ganhos, perdidos ou sem retorno.
  - Situação: Em dia, Aguardando resposta, Atrasado, Encerrado. Etapa: Novo, Em atendimento, Ganho, Perdido, Sem retorno.
- Clique num lead para abri-lo no painel da direita: situação e tempo de espera, telefone, origem, quando chegou, responsável, o que a IA coletou e as últimas mensagens (áudios aparecem com a transcrição). "Abrir conversa no WhatsApp" abre o número do lead no WhatsApp; a resposta deve sair pelo app WhatsApp Business do cliente. "Excluir" apaga o lead e o histórico dele (pede confirmação).
- Etapas Ganho e Perdido: registradas pelos botões "Ganhou" e "Perdeu" que o vendedor recebe nos avisos pelo WhatsApp.
- "Não é lead": botão no aviso de lead novo. Tira o contato da contagem.
- Mais abaixo, em "Cliente e conta": o WhatsApp do cliente (número, conexão, "Conectar WhatsApp"/"Reconectar WhatsApp"), quem recebe os avisos, o link de acompanhamento, o antes e depois e os relatórios semanais.
- Link de acompanhamento: o dono abre quando quiser para ver leads e números, só leitura e sem login. "Trocar o link" invalida o anterior.
- Antes e depois: compara o atendimento antes da ferramenta (pelo histórico importado) com o de agora.
- Relatório semanal: vai para o dono ou gestor toda segunda às 8h.

## IA de atendimento (página do cliente → "IA de atendimento")
- Liga e desliga para os próximos leads do cliente.
- Nome da assistente, nome da empresa na conversa e como chamar quem assume depois (vendedor, consultor, equipe).
- Duas aberturas (A e B): cada lead recebe uma; o painel mostra quantos responderam em cada uma. Precisam dizer que é a assistente virtual.
- Dados a coletar, um por linha: "Rótulo | como perguntar". No máximo 8. Com todos coletados, a IA passa o lead com um resumo. As perguntas são sugestões: a IA adapta ao que o lead procura.
- Informações da empresa e perguntas frequentes ("pergunta | resposta aprovada"). Fora disso a IA não inventa: passa para o vendedor.
- Instruções extras.
- A IA nunca informa preço, prazo de entrega ou estoque. Passa o lead na hora quando: pedem para falar com uma pessoa, reclamam, perguntam o preço pela segunda vez, perguntam algo que ela não sabe, ou a conversa fica longa.
- "Testar conversa": simula um lead sem enviar nada no WhatsApp. "Recomeçar conversa" zera o teste.
- Cada vez que salva, fica uma versão na lista; dá para voltar a uma versão anterior.
- "Perguntas do histórico": perguntas comuns lidas do histórico de 180 dias, para copiar para as perguntas frequentes.

## Qualidade do atendimento (página do cliente → "Qualidade do atendimento")
- Tempo de resposta das últimas 4 semanas, contando só o horário de atendimento. Só contam respostas de pessoas no WhatsApp Business; respostas automáticas e da IA não entram.
- Primeira resposta: Bom até 30 min, Moderado até 50, Ruim até 75, Horrível depois.
- Respostas seguintes: Bom até 36 min, Moderado até 60, Ruim até 90, Horrível depois. Esperas abertas além do limite contam como sem resposta.
- Avaliação da IA (nota de 0 a 10): a IA avalia cada conversa 6 horas depois da última mensagem, e de novo um dia depois para ver se houve follow-up. "Avaliar agora" pede na hora.
- Critérios: saudação, sondagem, primeira resposta, respostas seguintes, contorno de objeções, negociação, follow-up, foto e vídeo do produto, preço completo, cidade do cliente, pedido de ação após o orçamento, venda adicional e escrita. Cada critério traz o trecho da conversa, o que melhorar e um exemplo.
- Áudios são transcritos e entram na avaliação. Mensagens automáticas não contam como follow-up do vendedor.
- Uma venda ganha deixa objeções, negociação e follow-up como excelentes.

## Campanhas (página do cliente → "Campanhas")
- Mensagens de oferta ou retomada para vários leads de uma vez.
- Nova campanha: nome, modelo de mensagem aprovado, público (etapas do lead, só de anúncio ou só sem anúncio) e máximo por dia. "Atualizar público" recalcula.
- Antes de enviar, mostra quantos recebem, o custo estimado na Meta e quem fica de fora.
- Envio só dentro do horário de atendimento (sem horário cadastrado: 8h às 20h).
- Quem responder SAIR ou PARAR, ou tocar em sair, não recebe mais campanhas.
- A campanha pausa sozinha se mais de 5% saírem da lista ou se a Meta recusar o modelo. Dá para pausar, retomar e cancelar.
- O WhatsApp exige modelo aprovado pela Meta para mensagens iniciadas pela empresa.

## Modelos (menu Modelos)
- Modelos da agência: criados pela agência e enviados para a conta de cada cliente ao conectar.
- Modelos do sistema: usados automaticamente (retornos padrão, retomada, avisos à equipe e relatório). Não precisam ser editados.
- A Meta precisa aprovar cada modelo; isso pode levar de minutos a horas.

## Avisos à equipe
- Saem de um número de avisos da agência (não do número do cliente): lead novo, lead respondeu, lembrete de atraso, alerta ao gestor, conversa parada, pedido de resultado (Ganhou/Perdeu) e relatório semanal.

## Problemas comuns
- Lead não aparece: confira se a página do cliente mostra "WhatsApp conectado" e, em "Cliente e conta", todas as verificações marcadas; o app Business precisa ter sido aberto nos últimos 13 dias.
- Áudio sem transcrição: a transcrição roda a cada minuto; se continuar sem texto, avise o administrador.
- IA respondeu algo estranho: use "Testar conversa", ajuste perguntas, informações ou instruções extras e salve uma nova versão.
- Aviso não chegou para o dono ou vendedor: confira o WhatsApp cadastrado em "Pessoas que recebem avisos" (Configurar).
- "Seu acesso ainda não foi liberado": o e-mail não faz parte de nenhuma agência; peça a quem administra o Post Lead.
`.trim();
