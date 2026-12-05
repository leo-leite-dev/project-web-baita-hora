# Agenda Flow

Sistema de gerenciamento de agenda, clientes e finanças para cabeleireiros, barbearias e salões de beleza.

![Estado do projeto](https://img.shields.io/badge/estado-em%20desenvolvimento-orange)
![Licença](https://img.shields.io/badge/licença-privativa-lightgrey)

---

## Apresentação

O **Agenda Flow** é uma plataforma SaaS de gestão para **barbearias e salões de beleza**. A aplicação centraliza em um único painel administrativo o controle da agenda de atendimentos, o cadastro de clientes, a equipe e o acompanhamento financeiro do negócio.

Cada estabelecimento é um **tenant** independente: possui seus próprios dados, funcionários e vínculos de usuários, com isolamento garantido no banco de dados por **Row Level Security (RLS)** — a arquitetura é **multi-tenant**, com um único banco PostgreSQL compartilhado e políticas que impedem o acesso cruzado entre estabelecimentos.

> **Status atual:** autenticação (Google e e-mail/senha), cadastro e seleção de estabelecimentos, dashboard administrativo, catálogo de serviços, gestão de equipe/convites, gestão de profissionais, **habilitação automática de profissionais no aceite do convite**, **escalas de trabalho com registro de presença** e **disponibilidade operacional atual** estão implementados. Os módulos de agenda de atendimentos, clientes e financeiro constam do roadmap.

---

## Objetivo

Reduzir a dependência de planilhas, cadernos e mensagens dispersas ao oferecer um ambiente digital seguro e acessível para:

- Organizar a agenda de atendimentos.
- Manter um cadastro atualizado de clientes.
- Acompanhar a saúde financeira do negócio.
- Melhorar a experiência do profissional e do cliente final.

---

## Funcionalidades implementadas

| Funcionalidade | Descrição |
| --- | --- |
| Autenticação com Google | Login via `signInWithOAuth({ provider: 'google' })` com callback dedicado e processamento do fluxo implícito. |
| Autenticação com e-mail e senha | Login e cadastro tradicionais, com confirmação de e-mail no Supabase. |
| Gerenciamento de sessão | Contexto de autenticação (`AuthProvider`), hook `useAuth`, proteção de rotas e logout. |
| Cadastro de estabelecimentos | Formulário para cadastrar barbearias/salões (nome, tipo, contato, endereço) com criação atômica do vínculo de proprietário. |
| Seleção de estabelecimento | Tela de seleção quando o usuário possui mais de um vínculo; cada estabelecimento aparece **uma única vez**, a listagem vem **exclusivamente dos vínculos do usuário autenticado** e a escolha é gravada no navegador (sobrevive à atualização da página). |
| Identificação do estabelecimento ativo | Cabeçalho e visão geral exibem o nome, tipo e papel do estabelecimento ativo, sempre a partir dos dados reais da sessão. |
| Dashboard administrativo | Área administrativa com sidebar (Visão geral, Agenda, Serviços, Equipe, Clientes, Financeiro e Configurações), boas-vindas personalizada, checklist de configuração e indicadores em estados vazios honestos. |
| Gestão de serviços (Etapa 5) | Catálogo por estabelecimento: cadastro em modal, edição, ativação/desativação lógica com confirmação, busca por nome, filtros por categoria e status, preços em centavos formatados em R$. Escritas por RPCs que validam autenticação e papel de proprietário no banco. |
| Gestão de equipe e convites (Etapa 6) | Equipe do estabelecimento com cargo, situação do vínculo, data de entrada e permissões refinadas; convites por e-mail com link seguro (compartilhamento manual por e-mail ou WhatsApp), aceite autenticado, cancelamento e regras de cargo no banco. |
| Gestão de Profissionais (Etapa 7) | Aba "Profissionais" na Gestão de Equipe: habilita/pausa membros para atendimentos (qualquer cargo), associa serviços ao profissional (N:N) com catálogo real do estabelecimento e quantidades reais no dashboard. Convites aceitos com cargo `professional` habilitam o profissional automaticamente; recepcionistas, gerentes e proprietários continuam com habilitação manual. Exibe disponibilidade operacional atual por profissional. Escritas por RPCs exclusivas do proprietário; integridade entre tenants garantida por FKs compostas. Leitura por consultas separadas filtradas pelo estabelecimento (correção do PGRST200). **Migration 00009 aplicada no remoto; migration 00013 criada e validada localmente, pendente de aplicação.** |
| Escalas e Presença (Etapa 8) | Aba "Escalas e Presença" na Equipe: escala semanal por membro (todos os cargos), entrada/saída individuais com horário do servidor, ausências e exceções, histórico de presença e correções administrativas auditáveis. Suporta turnos noturnos, preserva históricos e restringe a leitura ao próprio funcionário ou ao proprietário. Mostra o estado operacional de cada membro (disponível, em atendimento, em intervalo, fora do expediente, ausente, pausado ou não habilitado) com atualização automática. **Migration 00011 aplicada no remoto.** |
| Tradução de cargos e permissões (pt-BR) | Rótulos de apresentação centralizados em `src/lib/labels.ts`: cargos ("Proprietário", "Gerente"...) e as 17 chaves de permissão descritas em português nas modais de convite e de cargo/permissões (com `aria-label` acessíveis). As chaves técnicas seguem inalteradas para o banco. |
| Navegação responsiva | Layout adaptativo: sidebar fixa no desktop e drawer com backdrop em tablets e smartphones. |
| Logout | Encerramento de sessão pelo menu do perfil do dashboard. |
| Roteamento protegido | Rotas públicas e protegidas com React Router e `ProtectedRoute`. |
| Integração com Supabase | Cliente `@supabase/supabase-js` configurado com tipagens do banco de dados. |
| Banco de dados multi-tenant | Schema PostgreSQL com isolamento por estabelecimento (`profiles`, `establishments`, `establishment_members`, `member_permissions`, `establishment_invitations`). |
| Row Level Security (RLS) | Políticas de segurança em todas as tabelas de dados, com funções auxiliares `SECURITY DEFINER`. |
| Provisionamento de perfis | Trigger em `auth.users` cria o perfil público de todo usuário autenticado (Google e e-mail/senha), com backfill idempotente dos perfis ausentes e função `ensure_profile()` de autocorreção. |
| Permissões versionadas | Privilégio mínimo registrado em migration: `authenticated` com leitura apenas, `anon` sem acesso, matriz de `EXECUTE` explícita por função e verificação automatizada do estado. |
| Estrutura de convites de funcionários | Tabelas e RPCs de convites com token hasheado, prazo de validade, verificação de identidade e controle de utilização única (interface em desenvolvimento). |
| Testes de integração do banco | Runner com PostgreSQL real (PGlite) que aplica as migrations e executa as asserções de RLS, multi-tenant e integridade de perfis (`npm run test:db`). |
| Auditoria do banco | Script somente leitura (`supabase/tests/verify_remote.sql`) que valida perfis, trigger, permissões, RLS, default privileges e a **integridade dos vínculos** (unicidade por usuário e estabelecimento). |
| Auditoria de vínculos | Script somente leitura (`supabase/tests/audit_membership_links.sql`) que lista todos os vínculos, os **vínculos duplicados**, os estabelecimentos sem proprietário e as permissões que apontam para cada vínculo — base para a correção segura dos dados. |

> Mecanismos de autorização e isolamento: o acesso a cada linha é decidido pelas políticas RLS (papéis `owner`, `manager`, `professional`, `receptionist`), as escritas passam por RPCs `SECURITY DEFINER` com validações atômicas e o role `authenticated` tem somente leitura nas tabelas de dados.

---

### Gestão de serviços — uso e regras

- Acesse **Serviços** na sidebar do Dashboard do estabelecimento ativo. Os dados são consultados com filtro por `establishment_id` e novamente limitados pela RLS.
- Use **Novo serviço** ou **Editar**: nome (até 120 caracteres), descrição opcional (até 500), categorias **Cabelo, Barba, Estética, Unhas e Outros**, duração inteira de **1 a 1440 minutos**, preço não negativo e status ativo/inativo.
- O preço usa máscara de centavos: digitar `3550` representa **R$ 35,50**, persistidos como o inteiro `3550`. Não há exclusão definitiva; desativar preserva o registro.
- Membros ativos podem consultar o catálogo. **Somente proprietários** podem gerenciá-lo, conforme validação PostgreSQL nas RPCs `create_establishment_service`, `update_establishment_service` e `set_establishment_service_active`. `authenticated` não recebe escrita direta.
- A etapa de serviços do checklist fica concluída quando há **pelo menos um serviço ativo**. Sem serviços ativos, o link permite cadastrá-los; as demais etapas permanecem futuras.
- Para testar localmente: configure as variáveis do Supabase, execute `npm install` e `npm run dev`, autentique-se e selecione um estabelecimento. `npm run test:db` usa um banco isolado em memória; ele não popula o Supabase configurado na interface.
- Os testes de interface usam mocks; os testes SQL usam PGlite com Auth e funções criptográficas auxiliares de teste. A consulta ao histórico remoto confirma aplicação, **não substitui testes funcionais autenticados no Supabase nem valida o pgcrypto de produção**.

### Gestão de equipe, convites e permissões — uso e regras

- Acesse **Equipe** na sidebar. O proprietário vê e administra a equipe; demais cargos apenas visualizam.
- **Cargos** (valores reais do schema): `owner` (Proprietário), `manager` (Gerente), `professional` (Profissional), `receptionist` (Recepcionista). O cargo `owner` **não** é atribuível por esta etapa — não há transferência de propriedade.
- **Convites** são vinculados ao **e-mail** do funcionário: a autenticação por telefone não está habilitada no projeto, portanto um convite só por telefone não seria aceito com segurança. O token tem 32 bytes aleatórios, **apenas o hash é gravado** no banco, vale por 7 dias e é de uso único.
- O Agenda Flow **não envia e-mails**: o link é exibido ao proprietário, que o compartilha manualmente por e-mail (`mailto:`) ou WhatsApp (`wa.me`). Como o token bruto não pode ser recuperado do hash, um novo link é gerado cancelando o convite anterior.
- **Aceite**: o convidado abre `/convite/<token>`, entra ou cria a conta (o link é preservado pelo fluxo de login, inclusive no OAuth do Google) e confirma. O banco valida a identidade do e-mail, a expiração e o uso único; o aceite concorrente é serializado com bloqueio de linha.
- **Vínculos**: o proprietário altera cargo e permissões, desativa e reativa. A desativação é lógica — a conta global e os vínculos com outros estabelecimentos são preservados, e o funcionário desativado perde o acesso aos dados do estabelecimento.
- O proprietário não altera o próprio cargo nem desativa o próprio vínculo, e o estabelecimento sempre conserva um proprietário ativo.
- **Permissões**: cargo, permissões refinadas (chaves já previstas no schema) e autorização real são coisas distintas — a garantia está nas políticas RLS e nas RPCs, não na interface.
- **Onboarding**: quem tem convite pendente (para o e-mail confirmado) é levado ao aceite do convite, nunca a criar um estabelecimento. Quem não tem vínculo nem convite pode criar o próprio estabelecimento. O contexto do convite sobrevive ao cadastro, à confirmação de e-mail, ao login e à atualização da página.
- **Cargos concedidos por convite**: apenas `manager`, `professional` e `receptionist`. A transferência de propriedade **não faz parte desta etapa** — o cargo `owner` nunca é concedido por convite (nem pelo próprio proprietário), e o proprietário é definido em `establishments.owner_id` e pelo trigger de criação do estabelecimento. O frontend nunca oferece `owner` na lista de cargos do convite, e o banco recusa a tentativa.
- **Quem pode conceder o quê**: somente o proprietário convida administradores (`manager`); um gerente convida apenas funcionários (`professional`, `receptionist`). Um gerente também **não convida em outro estabelecimento**.
- **Permissões do convite**: validadas **no PostgreSQL** (nunca apenas no frontend). Só são aceitas chaves da matriz do projeto (18 chaves de `appointments`, `clients`, `finances`, `services`, `staff` e `settings`) e um gerente concede **apenas as permissões que possui** (delegação); o proprietário pode conceder qualquer chave válida. Permissão desconhecida ou não autorizada é recusada com mensagem explícita.
- **Convites já existentes**: são **revalidados no aceite** — um convite antigo (criado fora do fluxo atual) não consegue conceder cargo de proprietário nem permissões acima das do concedente.

### Gestão de Profissionais — uso e regras

- **Aba "Profissionais"** dentro do módulo **Equipe** (sem página duplicada de funcionários). O proprietário habilita, pausa e associa; os demais cargos apenas acompanham.
- **Cargo ≠ habilitação**: a habilitação de um membro como profissional de atendimento é um conceito independente do cargo (tabela `establishment_professionals`). Qualquer membro ativo — `owner`, `manager`, `professional` ou `receptionist` — pode ser habilitado; o cargo continua governando as permissões administrativas.
- **Habilitação automática no aceite**: convite aceito com cargo `professional` cria o registro em `establishment_professionals` na mesma transação. A regra não reativa pausas manuais, não duplica habilitações e não associa serviços; a regularização de profissionais ativos sem registro ocorre uma única vez na migration `00013`.
- **Habilitação e pausa**: `set_establishment_professional` (RPC do banco, somente proprietário) cria/atualiza a habilitação com `accepts_appointments`. Pausar NÃO desativa o vínculo, NÃO altera o cargo nem as permissões; pausado, o profissional deixa de ser elegível para novos agendamentos (futuros).
- **Disponibilidade atual**: o estado exibido considera vínculo ativo, habilitação, pausa manual, relógio do servidor, escala semanal, exceções, serviços ativos e atendimentos `scheduled`/`confirmed` em andamento. Turnos noturnos e exceções na data de origem do turno são considerados; a atualização é automática a cada 60 segundos. A indisponibilidade momentânea não bloqueia reservas futuras.
- **Associação de serviços**: N:N em `establishment_professional_services` (sem duplicidade — `UNIQUE (professional_id, service_id)`). O mesmo serviço pode ter vários profissionais; um profissional pode ter vários serviços. O preço e a duração continuam definidos apenas no cadastro do serviço.
- **Modal "Serviços do profissional"**: exibe o catálogo REAL do estabelecimento ativo; marcar/desmarcar salva no banco por RPC com feedback de sucesso/erro e salvamento único por clique. Cada alternância chama `add_establishment_professional_service` ou `remove_establishment_professional_service`.
- **Serviços inativos**: não recebem NOVAS associações (recusados no PostgreSQL); associações que já existam são **preservadas** e continuam visíveis com a etiqueta "Inativo" até o serviço ser reativado.
- **Vínculos desativados**: membro com vínculo desativado não recebe nova habilitação nem novas associações; os registros existentes são preservados (nada é excluído) e a elegibilidade volta quando o vínculo é reativado.
- **Isolamento entre tenants ao nível do banco**: as FKs COMPOSTAS `(member_id, establishment_id)`, `(professional_id, establishment_id)` e `(service_id, establishment_id)` recusam qualquer associação que cruze estabelecimentos, mesmo contornando a aplicação; `authenticated` tem somente leitura nessas tabelas e `anon` não tem acesso.
- **Leitura sem ambiguidade no PostgREST**: a listagem usa consultas separadas, simples e filtradas por `establishment_id` (profissionais, vínculos, associações de serviços e catálogo), combinadas no frontend. Isso elimina dependência de joins aninhados e evita `PGRST200`/`PGRST201` quando existem FKs simples e compostas entre as mesmas tabelas.
- **Dashboard**: o indicador "Profissionais" usa dados reais (habilitados e sem serviços) e a etapa "Adicionar profissionais à equipe" do checklist fica concluída quando existe ao menos um membro habilitado.
- **Preparação para a agenda**: a estrutura pronta (`establishment_professional_services`) já permite um futuro agendamento identificar estabelecimento, serviço e profissional habilitado; calendário, horários e reservas NÃO fazem parte desta etapa.

### Escalas e Presença — uso e regras

- **Aba "Escalas e Presença"** dentro do módulo **Equipe**. O proprietário configura escalas e registra exceções/correções; **todos os cargos** registram a própria entrada e saída.
- **Escala ≠ presença ≠ atendimento**: `establishment_schedules` é a escala prevista, `attendance_records` é a entrada/saída efetivamente registrada e ambos são independentes de agendamentos de clientes. A presença nunca é apresentada como atendimento em andamento.
- **Escala semanal**: um registro por membro e dia da semana (`weekday` de 0 a 6), com folga opcional, início/fim de expediente e intervalo. **Turnos noturnos são permitidos** (ex.: 22:00→02:00) e o intervalo também pode cruzar a meia-noite (ex.: 23:00→01:00); o banco só recusa intervalo com início igual ao fim. A validação do frontend (`validateScheduleDrafts`) espelha as constraints do PostgreSQL.
- **Check-in e check-out**: o horário vem sempre de `now()` no servidor, no fuso IANA do estabelecimento (`establishments.timezone`, padrão `America/Sao_Paulo`). A identidade vem de `auth.uid()` — ninguém registra presença em nome de outra pessoa. Se o vínculo estiver inativo, os registros são recusados.
- **Saída em turno noturno**: o check-out fecha o registro **em aberto** mais recente, inclusive o iniciado no dia anterior (22h→02h). Há guarda atômica contra duas saídas simultâneas sobrescreverem o horário.
- **Uma entrada aberta por membro**: garantida pelo índice único parcial `attendance_records_one_open_per_member (member_id) WHERE check_out_at IS NULL`, mesmo em escrita direta na tabela. Uma saída esquecida **não** é contornada com outro check-in: o proprietário fecha o registro pela correção administrativa auditável.
- **Ausências e exceções** (somente proprietário): falta, atraso justificado, saída antecipada, folga excepcional, férias e ajuste de escala, com período de datas validado no banco.
- **Histórico**: existe um registro por membro por dia (`UNIQUE (member_id, work_date)`) — **limitação atual**: não há múltiplos turnos no mesmo dia para o mesmo membro.
- **Correções administrativas** (somente proprietário): alteram entrada/saída com justificativa obrigatória, registram a auditoria integral em `attendance_corrections` (valores anteriores e novos, autor e motivo) e recusam horários em que a entrada não precede a saída.
- **Privacidade**: pela RLS, um funcionário lê somente os próprios registros, escalas e exceções; colegas não veem a presença uns dos outros; o proprietário lê a equipe inteira do tenant. A leitura é sempre limitada ao estabelecimento ativo.
- **Preservação de histórico**: excluir um vínculo ou um estabelecimento **não** apaga presença, ausências ou correções (FKs `ON DELETE RESTRICT`). O desligamento comum é lógico (`set_establishment_member_active`); uma exclusão definitiva exigirá rotina explícita de arquivamento/expurgo.
- **Sem processos em segundo plano**: o status exibido (em expediente, atrasado, em intervalo, ausente, saiu etc.) é calculado pela aplicação a partir da escala, dos registros, das exceções e do relógio do servidor.

### Vínculos do usuário e seleção de estabelecimento — regras

- **Um vínculo por estabelecimento**: um usuário possui **no máximo um vínculo efetivo** com determinado estabelecimento, com um cargo definido nesse vínculo. O mesmo usuário pode ter vínculos em **empresas diferentes**. A unicidade é garantida no banco pela constraint `UNIQUE (establishment_id, user_id)`.
- **A listagem usa somente os vínculos do usuário autenticado**: a consulta de estabelecimentos filtra por `user_id` e por vínculo ativo. A RLS permite que um membro leia os vínculos dos colegas do mesmo tenant (necessário para a tela de equipe), por isso o filtro da aplicação é indispensável — sem ele, a mesma empresa apareceria uma vez por membro.
- **Sem duplicidade visual**: a interface ainda deduplica por `establishment_id` como proteção adicional, sem esconder inconsistências do banco (o diagnóstico e a correção ficam no banco).
- **Escolha do estabelecimento**: o clique valida o vínculo do usuário, ativa o estabelecimento, reconhece o cargo daquele vínculo e redireciona para o dashboard. Usuários com um único estabelecimento entram direto; usuários com vários escolhem entre eles e a escolha é preservada após a atualização da página.
- **Vínculo inativo ou conta sem vínculo**: o vínculo desativado não aparece na listagem e não concede acesso ao estabelecimento; a reativação é feita pelo proprietário na tela de equipe.
- **Proteção do proprietário**: um convite para uma empresa da qual a pessoa **já faz parte** é recusado na origem (`create_establishment_invitation`), e o aceite nunca cria um segundo vínculo nem substitui/rebaixa o cargo existente. A alteração de cargo de um funcionário continua sendo exclusiva do fluxo administrativo.
- **Convites não transferem propriedade**: apenas `manager`, `professional` e `receptionist` são concedidos por convite; `owner` é recusado pelo banco. Convites antigos são revalidados no aceite.

## Roadmap

Funcionalidades planejadas para as próximas etapas (ainda não implementadas):

- **Evolução do catálogo de serviços** — categorias personalizadas e paginação (o cadastro, edição e controle de status já estão implementados).
- **Gestão de equipe** — invitation por telefone com verificação de telefone, permissões por módulo mais refinadas e auditoria de alterações. *(A gestão de equipe por e-mail está implementada na etapa 6.)*
- **Horário de funcionamento do estabelecimento** — dias e horários de abertura (as escalas individuais dos membros já estão implementadas na etapa 8).
- **Agenda de atendimentos** — visualização diária, semanal e mensal, com registro por profissional e serviço (a estrutura de profissionais e serviços já está pronta na etapa 7).
- **Cadastro de clientes** — histórico de atendimentos, preferências e contato.
- **Gestão financeira** — receitas, despesas e relatórios.
- **Permissões administrativas mais completas** — gestão de permissões granulares por membro.
- **Área administrativa global da plataforma** — visão operacional entre estabelecimentos.
- **Notificações** — lembretes por e-mail ou WhatsApp.

---

## Tecnologias utilizadas

### Core

| Tecnologia | Versão | Finalidade |
| --- | --- | --- |
| [React](https://react.dev/) | ^19.3.1 | Biblioteca para construção da interface. |
| [React DOM](https://react.dev/) | ^19.3.1 | Renderização dos componentes no navegador. |
| [TypeScript](https://www.typescriptlang.org/) | ~6.0.3 | Tipagem estática e segurança no desenvolvimento. |
| [Vite](https://vitejs.dev/) | ^8.3.4 | Build tool e servidor de desenvolvimento. |
| [React Router](https://reactrouter.com/) | ^7.x | Roteamento e navegação entre páginas. |
| [Supabase](https://supabase.com/) | — | Backend-as-a-Service: PostgreSQL, Auth, Storage e Edge Functions. |
| [@supabase/supabase-js](https://github.com/supabase/supabase-js) | ^2.x | Cliente oficial do Supabase para React/TypeScript. |

### Qualidade de código

| Tecnologia | Versão | Finalidade |
| --- | --- | --- |
| [Oxlint](https://oxc.rs/docs/guide/usage/linter.html) | ^1.88.0 | Linter rápido para React e TypeScript. |
| [Vitest](https://vitest.dev/) | ^3.2.7 | Testes unitários (React/TypeScript). |
| [PGlite](https://github.com/electric-sql/pglite) | ^0.3.7 | PostgreSQL real para os testes de integração do banco. |

### Tipagens

| Tecnologia | Versão | Finalidade |
| --- | --- | --- |
| @types/node | ^24.19.2 | Tipagens para APIs do Node.js. |
| @types/react | ^19.3.0 | Tipagens para o React. |
| @types/react-dom | ^19.3.0 | Tipagens para o React DOM. |

### Infraestrutura

| Tecnologia | Finalidade |
| --- | --- |
| [Supabase](https://supabase.com/) | Backend-as-a-Service: PostgreSQL, Auth, Storage e Edge Functions. |
| [Supabase Auth](https://supabase.com/docs/guides/auth) | Autenticação com Google e e-mail/senha (GoTrue). |
| [PostgreSQL](https://www.postgresql.org/) | Banco relacional com Row Level Security (versão 17). |
| [GitHub](https://github.com/) | Controle de versão (repositório `leo-leite-dev/project-agenda-flow`). |
| [Cloudflare Pages](https://pages.cloudflare.com/) | Hospedagem estática com deploy automático a partir do GitHub. |

---

## Estrutura de diretórios

```text
agenda-flow/
├── .env.example          # Exemplo de variáveis de ambiente
├── .env.local            # Variáveis locais (não versionado)
├── .gitignore            # Arquivos e diretórios ignorados pelo Git
├── .oxlintrc.json        # Configuração do linter Oxlint
├── CHANGELOG.md          # Histórico de mudanças do projeto
├── index.html            # Entrada HTML da aplicação
├── package.json          # Dependências e scripts do projeto
├── README.md             # Documentação principal
├── supabase/             # Configuração e migrations do Supabase
│   ├── config.toml       # Configuração do Supabase CLI
│   ├── seed.sql          # Seed de testes para ambiente local
│   ├── migrations/       # Migrations versionadas do PostgreSQL
│   │   ├── 20250127000000_initial_schema.sql
│   │   ├── 20250127000001_rls_policies.sql
│   │   ├── 20250127000002_add_establishment_type.sql
│   │   ├── 20250127000003_ensure_user_profiles.sql
│   │   ├── 20250127000004_grants_and_rls_review.sql
│   │   ├── 20250127000005_establishment_services.sql
│   │   ├── 20250127000006_team_management.sql
│   │   ├── 20250127000007_pending_invitations.sql
│   │   ├── 20250127000008_membership_integrity.sql
│   │   ├── 20250127000009_professionals.sql
│   │   ├── 20250127000010_profile_deletion_safety.sql
│   │   └── 20250127000011_schedules_presence.sql
│   └── tests/            # Testes e auditoria do banco
│       ├── verify_remote.sql         # Auditoria somente leitura (SQL Editor)
│       ├── audit_membership_links.sql # Auditoria somente leitura dos vínculos
│       └── pglite/
│           ├── bootstrap.sql    # Emulação do ambiente Supabase
│           ├── run.mjs         # Runner de integração (npm run test:db)
│           └── inspect.mjs     # Diagnóstico de privilégios (npm run test:db:inspect)
├── tsconfig.app.json     # Configuração do TypeScript para a aplicação
├── tsconfig.json         # Configuração raiz do TypeScript
├── tsconfig.node.json    # Configuração do TypeScript para o Vite
├── vite.config.ts        # Configuração do Vite
├── public/               # Arquivos estáticos públicos
│   ├── favicon.svg
│   └── icons.svg
└── src/                  # Código-fonte da aplicação
    ├── components/       # Componentes reutilizáveis
    │   ├── ProtectedRoute.tsx
    │   ├── dashboard/    # Componentes do dashboard administrativo
    │   │   ├── DashboardHeader.tsx
    │   │   ├── DashboardLayout.tsx
    │   │   ├── DashboardSidebar.tsx
    │   │   ├── ModulePlaceholder.tsx
    │   │   ├── icons.tsx
    │   │   └── navigation.ts
    │   ├── services/     # Componentes da gestão de serviços
    │   │   ├── ConfirmDialog.tsx
    │   │   └── ServiceFormModal.tsx
    │   └── team/         # Componentes da gestão de equipe, profissionais e presença
    │       ├── AttendanceExceptionModal.tsx
    │       ├── AttendanceHistoryModal.tsx
    │       ├── InviteMemberModal.tsx
    │       ├── MemberPermissionsModal.tsx
    │       ├── ProfessionalServicesModal.tsx
    │       ├── SchedulesPresenceTab.tsx
    │       └── WorkScheduleModal.tsx
    ├── contexts/         # Contextos React
    │   ├── AuthContext.ts
    │   └── AuthProvider.tsx
    ├── env.d.ts          # Tipagens das variáveis de ambiente Vite
    ├── hooks/            # Hooks customizados
    │   ├── useAuth.ts
    │   ├── useActiveEstablishment.ts
    │   └── usePendingInvitation.ts
    ├── lib/              # Utilitários e integrações
    │   ├── database.types.ts
    │   ├── establishments.ts
    │   ├── labels.ts        # Rótulos de apresentação (cargos e permissões em pt-BR)
    │   ├── professionals.ts # Gestão de profissionais e serviços associados
    │   ├── schedules.ts     # Escalas, presença, exceções e correções auditáveis
    │   ├── services.ts      # Catálogo de serviços do estabelecimento
    │   ├── team.ts          # Equipe, convites e matriz de permissões
    │   ├── onboarding.ts    # Decisão de primeiro acesso
    │   ├── authRedirect.ts  # Redirecionamentos de autenticação
    │   ├── supabase.ts
    │   └── utils.ts
    ├── pages/            # Páginas da aplicação
    │   ├── AcceptInvitationPage.tsx
    │   ├── AuthCallbackPage.tsx
    │   ├── CreateEstablishmentPage.tsx
    │   ├── DashboardModulePage.tsx
    │   ├── DashboardPage.tsx
    │   ├── HomePage.tsx
    │   ├── LoginPage.tsx
    │   ├── SelectEstablishmentPage.tsx
    │   ├── ServicesPage.tsx
    │   ├── TeamPage.tsx
    │   └── WelcomePage.tsx
    ├── App.css           # Estilos da aplicação
    ├── App.tsx           # Configuração de rotas
    ├── index.css         # Estilos globais e variáveis
    ├── main.tsx          # Ponto de entrada da aplicação React
    └── assets/           # Imagens e recursos
        ├── hero.png
        ├── react.svg
        └── vite.svg
```

---

## Instruções de instalação e execução local

### Pré-requisitos

- [Node.js](https://nodejs.org/) na versão recomendada pelo ecossistema do projeto.
- Gerenciador de pacotes `npm` (instalado junto com o Node.js).

### Passo a passo

1. Clone o repositório:

   ```bash
   git clone <url-do-repositorio>
   cd agenda-flow
   ```

2. Instale as dependências:

   ```bash
   npm install
   ```

3. Configure as variáveis de ambiente (veja a seção abaixo).

4. Inicie o servidor de desenvolvimento:

   ```bash
   npm run dev
   ```

5. Acesse a aplicação no navegador:

   ```text
   http://localhost:5173
   ```

---

## Configuração de variáveis de ambiente

O projeto utiliza um arquivo `.env.local` para armazenar configurações sensíveis e específicas do ambiente local. O repositório inclui o arquivo `.env.example` como modelo seguro, sem valores reais.

> **Atenção:** nunca commite arquivos `.env.local`, `.env` ou similares contendo credenciais. Eles já estão listados no `.gitignore`.

1. Copie o arquivo de exemplo:

   ```bash
   cp .env.example .env.local
   ```

2. Preencha os valores conforme o ambiente:

   | Variável | Descrição | Exemplo |
   | --- | --- | --- |
   | `VITE_SUPABASE_URL` | URL do projeto Supabase. | `https://xxxx.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Chave pública (`anon`) do Supabase. | `eyJhbG...` |

   > A URL pública da aplicação é detectada automaticamente via `window.location.origin`, portanto não é necessário configurar `VITE_APP_URL`.

   > Apenas a chave **publishable/anon** pode ser exposta no navegador. Nunca use `service_role` ou outras chaves privadas em variáveis `VITE_`.

### Obtendo as credenciais do Supabase

1. Acesse o painel do projeto no [Supabase Dashboard](https://supabase.com/dashboard).
2. Vá em **Project Settings > API**.
3. Copie:
   - **Project URL** → `VITE_SUPABASE_URL`
   - **anon / public** key → `VITE_SUPABASE_PUBLISHABLE_KEY`

### Configurações obrigatórias de segurança no Supabase

Para que os convites de funcionários sejam seguros, ative a confirmação dos canais de contato usados nos convites:

| Canal | Configuração no Dashboard | Local no `config.toml` |
| --- | --- | --- |
| E-mail | **Authentication > Providers > Email > Confirm email** habilitado. | `[auth.email] enable_confirmations = true` |
| Telefone | **Authentication > Providers > Phone** habilitado com provedor (Twilio, etc.) e confirmação ativa. | `[auth.sms] enable_confirmations = true` |

> Sem essas confirmações, qualquer pessoa pode criar uma conta com o e-mail/telefone de outra pessoa e aceitar o convite em seu lugar.

### Configuração do Google OAuth

1. No Supabase Dashboard, vá em **Authentication > Providers > Google**.
2. Insira o **Client ID** e **Client Secret** obtidos no Google Cloud Console.
3. Em **Authorized Redirect URIs** do Google Cloud Console, adicione:
   - `http://localhost:5173/auth/callback`
   - `https://<sua-url-de-producao>/auth/callback`
4. Em **Authentication > URL Configuration** no Supabase, adicione as mesmas URLs em **Redirect URLs**.

> **Atenção:** o Vite está configurado para usar a porta `5173` de forma fixa (`strictPort: true`). Se outro processo estiver usando essa porta, o servidor não iniciará em outra porta automaticamente. Certifique-se de que a URL local autorizada no Supabase seja exatamente `http://localhost:5173/auth/callback`.

> O Client Secret do Google nunca deve ser incluído no código ou em variáveis `VITE_`. Ele deve permanecer apenas no painel seguro do Supabase.

### Alinhamento de versão do PostgreSQL

Verifique a versão do PostgreSQL do projeto remoto em **Project Settings > Database** e atualize o `supabase/config.toml` se necessário:

```toml
[db]
major_version = 17  # ajuste para a versão do seu projeto Supabase
```

---

## Arquitetura do banco de dados

O Agenda Flow adota uma arquitetura **SaaS multi-tenant** com um único banco PostgreSQL compartilhado. Cada estabelecimento é um *tenant* e o isolamento dos dados é garantido por **Row Level Security (RLS)**.

### Diagrama de relacionamentos

```text
auth.users
    │
    ▼
profiles (1:1)
    │
    ├──< establishment_members >── establishments
    │       (N:N com papel)
    │
    ├──< member_permissions >────── establishment_members
    │       (permissões granulares)
    │
    └──< establishment_invitations >── establishments
            (convites de acesso)
```

### Tabelas principais

| Tabela | Propósito |
| --- | --- |
| `profiles` | Extensão dos usuários autenticados (`auth.users`). |
| `establishments` | Dados de cada estabelecimento (barbearia/salão). |
| `establishment_members` | Vínculo entre usuário e estabelecimento, com papel. |
| `member_permissions` | Permissões granulares opcionais por vínculo. |
| `establishment_invitations` | Convites individuais, com token hasheado e validade. |
| `establishment_services` | Catálogo de serviços de cada estabelecimento (preço em centavos). |
| `establishment_professionals` | Habilitação de um membro como profissional de atendimento (incl. pausa de atendimentos). |
| `establishment_professional_services` | Associação N:N entre profissionais e serviços, por estabelecimento. |
| `establishment_schedules` | Escala semanal esperada por membro (folga, expediente e intervalo). |
| `attendance_records` | Entrada/saída registradas com horário do servidor (um registro por membro/dia). |
| `attendance_exceptions` | Ausências, folgas excepcionais, férias e ajustes de escala registrados pelo proprietário. |
| `attendance_corrections` | Trilha de auditoria imutável das correções administrativas de presença. |

### Arquitetura de permissões

| Schema | Conteúdo | Exposto ao PostgREST |
| --- | --- | --- |
| `public` | RPCs chamadas pelo frontend (`create_establishment`, `ensure_profile`, convites) e auxiliares de leitura usadas pelas políticas RLS. | Sim |
| `agenda_flow_private` | Funções de trigger e helper interno de provisionamento de perfil. | Não |

| Papel | Tabelas de dados | RPCs de negócio | Auxiliares de leitura |
| --- | --- | --- | --- |
| `anon` | sem acesso | sem acesso | leitura (somente do próprio chamador) |
| `authenticated` | `SELECT` | `EXECUTE` | leitura (somente do próprio tenant) |
| `service_role` | inalterado (ignora RLS) | inalterado | inalterado |

### Papéis (roles)

| Papel | Descrição |
| --- | --- |
| `owner` | Proprietário do estabelecimento. Controle total, incluindo gestão de administradores. |
| `manager` | Gestor operacional. Não pode criar outros gestores ou proprietários. |
| `professional` | Profissional de atendimento. Acesso à agenda e clientes, conforme permissões. |
| `receptionist` | Recepcionista. Acesso limitado à agenda e clientes. |

> Qualquer um desses papéis pode ser **habilitado como profissional de atendimento** (etapa 7): o cargo governa as permissões administrativas, e a habilitação governa a elegibilidade para receber serviços/atendimentos.

### Princípios de segurança

- RLS ativado em todas as tabelas de dados.
- Acesso negado por padrão.
- O role `authenticated` tem **somente leitura** (`SELECT`) nas tabelas de dados; nenhuma escrita direta é concedida. Todas as escritas passam por RPCs `SECURITY DEFINER` que aplicam as regras de negócio de forma atômica.
- O role `anon` não possui nenhum privilégio sobre as tabelas do projeto.
- Nenhuma função do schema `public` mantém o `EXECUTE` implícito herdado de `PUBLIC`: cada função tem sua matriz de `EXECUTE` explicitamente definida (verificada por migration e por auditoria). Exceção justificada: funções `RETURNS event_trigger` vinculadas a `pg_event_trigger` (caso real: `public.rls_auto_enable`), que só executam como event trigger e não são chamáveis por SQL nem expostas pelo PostgREST.
- Funções internas (triggers e helper de provisionamento) vivem no schema privado `agenda_flow_private`, que não é exposto ao PostgREST e não tem `USAGE` para os papéis da API.
- Funções `SECURITY DEFINER` são criadas com `search_path` vazio e referências totalmente qualificadas (`schema.objeto`), eliminando dependência de search_path manipulável.
- A criação de um estabelecimento sempre cria, de forma atômica, o vínculo do proprietário.
- **Um vínculo por estabelecimento**: `public.establishment_members` garante `UNIQUE (establishment_id, user_id)` — o mesmo usuário não pode ter dois vínculos na mesma empresa, mas pode ter vínculos em empresas diferentes.
- A listagem de estabelecimentos do usuário é sempre filtrada pelo `user_id` da sessão: vínculos de outras pessoas nunca chegam à interface, ainda que a RLS permita a leitura dos colegas do mesmo tenant.
- Convites para pessoas que já pertencem ao estabelecimento são recusados na origem; o aceite de convite nunca cria um segundo vínculo nem rebaixa um proprietário.
- O fluxo de convites **não transfere propriedade**: o cargo `owner` não é concedível por convite, `establishments.owner_id` é preservado e o vínculo do proprietário continua único.
- As permissões concedidas por convite são validadas no PostgreSQL (matriz do projeto + delegação): chave desconhecida, permissão acima dos poderes do concedente ou convite de administrador por gerente são recusados.
- Apenas proprietários podem promover/cadastrar outros proprietários ou gestores.
- **Profissionais (etapa 7)**: as tabelas `establishment_professionals` e `establishment_professional_services` têm apenas leitura via RLS para membros do tenant; as escritas são RPCs exclusivas do proprietário, e as FKs compostas `(member_id, establishment_id)`, `(professional_id, establishment_id)` e `(service_id, establishment_id)` recusam associações que cruzem estabelecimentos no nível do banco.
- Convites armazenam hash SHA-256 do token; a identidade do destinatário é verificada no aceite.
- Nenhuma chave privada do Supabase é armazenada no código ou exposta ao navegador.
- `public.profiles` não aceita `INSERT`/`DELETE` direto do role `authenticated`: perfis só são criados pelo trigger, pelo backfill ou por `ensure_profile()`.
- A migration `20250127000010_profile_deletion_safety.sql` substitui cascatas de exclusão em `establishments.owner_id`, `establishment_members.user_id` e `establishment_invitations.invited_by` por `RESTRICT`, protegendo empresas, vínculos e histórico de convites contra exclusão acidental de perfil. **Aplicação confirmada no Supabase remoto.**
- **Presença (etapa 8)**: a migration `20250127000011_schedules_presence.sql` cria as tabelas de escalas/presença com RLS. Um funcionário só lê os próprios registros; colegas não leem a presença uns dos outros; o proprietário lê a equipe do tenant. Apenas `authenticated` recebe `SELECT` nas tabelas e `EXECUTE` nas seis RPCs; `anon` não tem acesso. O check-in/check-out usa a identidade de `auth.uid()` e o horário `now()` do servidor, no fuso IANA do estabelecimento.
- **Uma entrada aberta por membro**: índice único parcial `attendance_records_one_open_per_member` em `member_id` quando `check_out_at IS NULL`, garantindo no PostgreSQL que nem escrita direta nem concorrência criem duas entradas abertas (inclusive atravessando a meia-noite).
- **Histórico de presença preservado**: as FKs de `attendance_records`, `attendance_exceptions` e `attendance_corrections` usam `ON DELETE RESTRICT`; excluir vínculo ou estabelecimento com histórico é bloqueado e o desligamento comum permanece lógico. Exclusões definitivas exigirão arquivamento/expurgo explícito.
- **Auditoria de correções**: toda correção administrativa exige justificativa, grava valores anteriores/novos e autor em `attendance_corrections`; nenhuma RPC de presença aceita horário informado pelo navegador.
- Concessões automáticas (`ALTER DEFAULT PRIVILEGES`) foram **neutralizadas para os objetos do projeto**: as default privileges do role `postgres` (que cria as tabelas e funções do Agenda Flow) para `PUBLIC`/`anon`/`authenticated` são revogadas — incluindo `TRUNCATE`, `REFERENCES`, `TRIGGER` e `MAINTAIN`. As default privileges de papéis internos da plataforma (ex.: `supabase_admin`) **não são alteráveis** pelo role `postgres` e, por isso, são preservadas e apenas reportadas na auditoria.

---

## Scripts disponíveis

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Inicia o servidor de desenvolvimento com hot reload. |
| `npm run build` | Executa a checagem de tipos e gera a build de produção na pasta `dist/`. |
| `npm run preview` | Visualiza localmente a build de produção. |
| `npm run lint` | Executa o linter Oxlint para verificar padrões de código. |
| `npm run test` | Executa a suíte de testes unitários (Vitest). |
| `npm run test:db` | Executa os testes de integração do banco (PostgreSQL real via PGlite, sem Docker). |
| `npm run test:db:inspect` | Imprime o estado de privilégios (pg_default_acl, tabelas e matriz EXECUTE) após aplicar as migrations. |
| `npm run test:db:state` | Resume o estado final das default privileges (por proprietário) e o resultado dos helpers de auditoria. |

---

## Instruções de build e publicação

### Build de produção

```bash
npm run build
```

O comando acima executa duas etapas:

1. `tsc -b` — verifica a consistência dos tipos TypeScript.
2. `vite build` — gera os arquivos otimizados no diretório `dist/`.

### Preview local da build

```bash
npm run preview
```

### Publicação (Cloudflare Pages)

O Agenda Flow é publicado no **Cloudflare Pages**, integrado ao repositório do GitHub:

| Configuração | Valor |
| --- | --- |
| Repositório | `leo-leite-dev/project-agenda-flow` |
| Branch de produção | `main` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Endereço de produção | `https://project-agenda-flow.pages.dev` |

Fluxo de publicação:

1. As alterações são enviadas para a branch `main` do GitHub.
2. A integração do Cloudflare Pages detecta o push e inicia o deployment automaticamente.
3. O build (`tsc -b && vite build`) é executado e o conteúdo de `dist/` é publicado.

Procedimento para futuras atualizações:

```bash
# 1. Validar localmente
npm run lint
npm run test
npm run build

# 2. Enviar para a branch de produção
git push origin main
```

**Variáveis de ambiente no Cloudflare Pages:** as variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` precisam estar configuradas no projeto do Cloudflare Pages (*Settings > Environment variables*), com os mesmos valores do `.env.local` — apenas a chave pública (anon/publishable).

> Antes de publicar, certifique-se de que as variáveis de ambiente de produção estão configuradas corretamente e de que nenhum arquivo sensível foi incluído no pacote.

---

## Aplicação das migrations no Supabase

As migrations estão versionadas em `supabase/migrations/`. O comando somente leitura `npx supabase migration list --linked`, executado em **28/10/2026**, confirmou as migrations **00000 a 00011 registradas como aplicadas no Supabase remoto**. As migrations **00009 (profissionais)**, **00010 (proteção contra exclusões acidentais)** e **00011 (escalas e presença)** estão aplicadas no remoto. As migrations **00012 (agendamentos)** e **00013 (habilitação automática de profissionais)** estão implementadas e validadas localmente, mas **ainda não foram aplicadas ao remoto**.

Todas as migrations são **idempotentes**: podem ser executadas mais de uma vez sem duplicar dados, sem sobrescrever perfis existentes e sem alterar credenciais em `auth.users`.

> A verificação automatizada do banco remoto (`supabase/tests/verify_remote.sql`, somente leitura) deve ser executada pelo SQL Editor após aplicações de migration. Nesta entrega, a auditoria remota foi parcial: o histórico de migrations, as tabelas e o índice único parcial foram confirmados por comandos da CLI e por chamadas REST somente leitura; como o ambiente não disponibilizou conexão SQL direta (sem `psql`/Docker), a checagem integral de políticas, FKs e matriz de `EXECUTE` foi validada localmente pelo `npm run test:db` (PGlite) e permanece recomendada no SQL Editor.

### Ordem de aplicação

| Ordem | Migration | Conteúdo |
| --- | --- | --- |
| 1 | `20250127000000_initial_schema.sql` | Tabelas, índices, funções e trigger de criação de perfis. |
| 2 | `20250127000001_rls_policies.sql` | Políticas RLS de todas as tabelas. |
| 3 | `20250127000002_add_establishment_type.sql` | Coluna `type` e `create_establishment` com tipo. |
| 4 | `20250127000003_ensure_user_profiles.sql` | Provisionamento garantido de perfis, backfill idempotente, `ensure_profile()`, autocorreção em `create_establishment`, schema privado para as funções internas, hardening do `search_path` e matriz de `EXECUTE`. |
| 5 | `20250127000004_grants_and_rls_review.sql` | Privilégio mínimo nas tabelas (somente `SELECT` para `authenticated`), neutralização dos privilégios padrão herdados (`pg_default_acl`), revisão do RLS e verificação explícita de todo o estado de privilégios. |
| 6 | `20250127000005_establishment_services.sql` | Catálogo de serviços por estabelecimento: tabela com preço em centavos, constraints, índices, RLS e RPCs de escrita exclusivas do proprietário. **Aplicação confirmada pelo histórico remoto.** |
| 7 | `20250127000006_team_management.sql` | Gestão de equipe: RPCs de cargo, situação de vínculo e permissões (somente proprietário), bloqueio de convites duplicados, aceite de convite serializado com `FOR UPDATE`, isolamento do vínculo desativado e privilégio mínimo nas tabelas administrativas. **Aplicação confirmada pelo histórico remoto.** |
| 8 | `20250127000007_pending_invitations.sql` | RPC `get_my_pending_invitations` (somente leitura) para priorizar o aceite do convite no onboarding. **Aplicação confirmada pelo histórico remoto.** |
| 9 | `20250127000008_membership_integrity.sql` | Integridade dos vínculos: garante a constraint `UNIQUE (establishment_id, user_id)` (detectada por colunas, não por nome), recusa convite para contato que já pertence ao estabelecimento, **restringe o convite aos cargos de funcionário** (`manager`, `professional`, `receptionist` — sem transferência de propriedade), **valida as permissões concedidas no PostgreSQL** (chaves da matriz do projeto e delegação limitada aos próprios poderes do gerente) e revalida o convite no aceite contra escalonamento de privilégios. **Aplicação confirmada pelo histórico remoto.** |
| 10 | `20250127000009_professionals.sql` | Etapa 7: habilitação de profissionais de atendimento (`establishment_professionals`, com `accepts_appointments` para pausa) e associação N:N com serviços (`establishment_professional_services`, unicidade por par). RLS de leitura para membros do tenant, RPCs exclusivas do proprietário (habilitar/pausar, associar/remover) e **FKs compostas** que impedem associação entre estabelecimentos no nível do banco. **Aplicação confirmada pelo histórico remoto em 27/10/2026.** |
| 11 | `20250127000010_profile_deletion_safety.sql` | Troca cascatas de exclusão de perfil por `RESTRICT` nas relações de proprietário, funcionário e convite, preservando dados de tenant e exigindo operação administrativa explícita para exclusões definitivas. **Aplicação confirmada pelo histórico remoto.** |
| 12 | `20250127000011_schedules_presence.sql` | Etapa 8: escalas semanais, registros de presença, exceções e correções auditáveis. Fuso horário por estabelecimento, turnos noturnos, índice único parcial de entrada aberta, RLS self-or-owner e FKs `RESTRICT` que preservam o histórico. **Aplicação confirmada pelo histórico remoto em 28/10/2026.** |
| 13 | `20250127000012_appointments.sql` | Etapa 9A: clientes e agendamentos isolados por estabelecimento, telefone canônico, snapshots de serviço, histórico de cancelamento, RPCs transacionais, relógio do servidor, turnos noturnos e constraint de exclusão temporal contra sobreposição. **Implementada e validada localmente; pendente de aplicação no remoto.** |
| 14 | `20250127000013_auto_professional_on_acceptance.sql` | Habilitação automática no aceite de convite com cargo `professional`, sem duplicidade, sem reativar pausas e sem associar serviços; regularização única de profissionais ativos sem registro. **Implementada e validada localmente; pendente de aplicação no remoto.** |

### Opção 1: Supabase CLI (recomendado)

```bash
# Login na CLI (se ainda não estiver autenticado)
npx supabase login

# Vincular o projeto local
npx supabase link --project-ref <project-ref>

# Aplicar migrations no banco remoto
npx supabase db push
```

> O histórico remoto já contém 00000–00011. Não é necessário `migration repair` nem reaplicar arquivos SQL desta entrega. Para futuras migrations, confira primeiro `npx supabase migration list --linked`; alterações no banco exigem autorização específica.

### Opção 2: SQL Editor no Dashboard

1. Acesse o [SQL Editor](https://supabase.com/dashboard/project/_/sql) do projeto.
2. Execute o conteúdo dos arquivos de migration **em ordem crescente**.
3. Ao final, execute `supabase/tests/verify_remote.sql` (somente leitura) para validar perfis, trigger, permissões e RLS.

### Verificação após a aplicação

```text
supabase/tests/verify_remote.sql
```

O script é somente leitura e falha com uma mensagem explícita caso exista:

- usuário autenticado sem perfil;
- perfil duplicado ou órfão;
- trigger `on_auth_user_created` ausente ou desabilitado;
- assinatura divergente de `create_establishment` / ausência de `ensure_profile`;
- coluna `type` ou constraint `valid_establishment_type` ausentes;
- GRANTs faltando (ou permissões de escrita em `profiles` indevidas);
- tabela pública com RLS desabilitado;
- profissional ou associação de serviços cruzando estabelecimentos (etapa 7);
- escala/presença/exceção cruzando estabelecimentos, índice único de entrada aberta ausente ou FKs de histórico em cascata (etapa 8);
- matriz de `EXECUTE` incorreta nas RPCs de profissionais.

### Testes locais

```bash
# Testes unitários (Vitest)
npm run test

# Testes de integração do banco — PostgreSQL real via PGlite (sem Docker)
npm run test:db
```

O runner `npm run test:db` (`supabase/tests/pglite/run.mjs`) aplica as migrations em ordem, executa o seed de asserções e roda a auditoria `verify_remote.sql` dentro de um PostgreSQL real (PGlite). O ambiente de teste emula o Supabase: schema `auth`, `auth.users`, `auth.uid()`, `auth.role()`, roles `anon`/`authenticated`/`service_role` e o `pgcrypto` no schema `extensions`.

O arquivo `supabase/seed.sql` cria usuários e dados sintéticos e executa asserções que validam:

| Cenário | Validação |
| --- | --- |
| Login social (Google) | Trigger cria o perfil com os metadados `name`/`picture`. |
| Login e-mail/senha | Trigger cria o perfil com o metadado `full_name`. |
| Recuperação de usuário sem perfil | `ensure_profile()` e `create_establishment` recriam o perfil. |
| Cadastro de estabelecimento | Vínculo de proprietário e de membro `owner` criados atomicamente. |
| Prevenção de duplicações | Perfil e `slug` únicos garantidos. |
| Isolamento entre tenants | Membro de um estabelecimento não enxerga outro (estabelecimento, membros, permissões e perfis). |
| Escalonamento de privilégios | `manager` não cria/promove `owner`; `authenticated` não escreve perfis, vínculos nem permissões. |
| Gestão de serviços | Cadastro e edição persistidos, ativação/desativação lógica, valores inválidos recusados, isolamento entre estabelecimentos, bloqueio de gestor/profissional/outro proprietário e recusa de escrita direta. Os testes negativos não capturam a própria falha de asserção. |
| Gestão de Profissionais (etapa 7) | Habilitação de membros com cargos distintos, pausa sem desativar o vínculo, associações N:N persistidas, duplicado e cross-tenant recusados (RPC + FK composta), serviço inativo sem nova associação (associação antiga preservada), vínculo desativado inelegível com histórico preservado, autenticação obrigatória, recusa de escrita direta e leitura isolada por RLS. As asserções são vacuidade-prova (mutações das guardas provocam falha). |
| Escalas e Presença (etapa 8) | Escala com todos os dias, turno e intervalo noturnos, recusa de dias duplicados e de intervalo vazio; check-in/check-out com identidade do autenticado e horário do servidor; bloqueio de entrada duplicada e de segunda entrada aberta; check-out que fecha registro iniciado no dia anterior; exceções e datas inválidas; correção auditada, cronologia e recusa de correção cross-tenant; saída esquecida liberada apenas pela correção do proprietário; RLS self-or-owner (colega não lê presença alheia); exclusão de vínculo/estabelecimento com histórico bloqueada; fuso IANA inválido recusado. |
| Habilitação automática (etapa 9B) | Convite profissional aceito cria a habilitação sem duplicar; aceite repetido não duplica; cargo `receptionist` não habilita; pausa manual é preservada; regularização única de profissionais ativos sem registro e execução transacional/idempotente. |
| Tradução de rótulos | A matriz `PERMISSION_LABELS` cobre exatamente as 17 chaves do CHECK do banco; chaves desconhecidas caem para o valor técnico (sem tradução inventada); cargos recebem rótulo pt-BR centralizado. |
| Concessões herdadas de `PUBLIC` | Nenhuma função ou tabela do schema `public` mantém privilégio padrão implícito. |

> Os cenários rodam com `SET LOCAL ROLE authenticated` e claims JWT simuladas — ou seja, com o papel e a identidade equivalentes aos de um usuário real. O dono das tabelas ignora RLS e, portanto, não serviria como teste. Um papel sonda (`agenda_flow_probe`), que recebe temporariamente as permissões de escrita, é usado para provar que as **políticas** — e não apenas o `GRANT` — bloqueiam o escalonamento.
>
> Alternativa com o stack completo do Supabase (requer Docker):
>
> ```bash
> npx supabase start
> npx supabase db reset      # aplica migrations + seed com as asserções
> ```

---

## Estado atual do desenvolvimento

- ✅ Estrutura base do projeto criada com Vite, React e TypeScript.
- ✅ Página inicial de apresentação implementada.
- ✅ Sistema de estilos inicial com identidade visual definida.
- ✅ Configuração de linting ativa.
- ✅ Integração com Supabase (`@supabase/supabase-js`) e tipagens do schema.
- ✅ Schema multi-tenant versionado em migrations.
- ✅ Row Level Security (RLS) implementado em todas as tabelas de dados.
- ✅ Estrutura de convites de funcionários com hash de token e verificação de identidade (RPCs).
- ✅ Seed e testes de integração locais para validar isolamento e permissões.
- ✅ Roteamento com React Router.
- ✅ Autenticação com Google OAuth e gerenciamento de sessão.
- ✅ Autenticação tradicional com e-mail e senha.
- ✅ Proteção de rotas e página de callback OAuth.
- ✅ Cadastro de estabelecimentos (barbearias/salões) com vínculo atômico do proprietário.
- ✅ Seleção de estabelecimento e fluxo de primeiro acesso.
- ✅ Listagem de estabelecimentos restrita aos vínculos do usuário autenticado (sem empresa duplicada), seleção que navega para o dashboard e escolha preservada após a atualização da página.
- ✅ Integridade dos vínculos no banco (`UNIQUE (establishment_id, user_id)`), proteção do proprietário contra convites duplicados e auditoria somente leitura dos vínculos (`supabase/tests/audit_membership_links.sql`).
- ✅ Dashboard administrativo (Visão geral) com navegação por módulos, checklist de configuração e indicadores futuros em estados vazios.
- ✅ Provisionamento garantido de `public.profiles` para usuários Google e e-mail/senha (trigger, backfill idempotente e `ensure_profile()`).
- ✅ Permissões do role `authenticated` versionadas em migration, com isolamento multi-tenant preservado.
- ✅ Testes de integração do banco executados em PostgreSQL real (`npm run test:db`, **33/33** no estado atual), com papéis e identidades equivalentes aos de usuários reais; suíte unitária com **204 testes** aprovados.
- ✅ Migrations 00000–00011 registradas como aplicadas no Supabase remoto (histórico consultado em 28/10/2026).
- ✅ Etapa 6 (gestão de equipe, convites e integridade dos vínculos) aplicada no remoto e publicada no GitHub/Cloudflare Pages.
- ✅ Gestão de serviços (Etapa 5): tela funcional, RPCs, migration 00005 e testes automatizados.
- ✅ Gestão de Profissionais (Etapa 7): aba "Profissionais" na Equipe, habilitação/pausa de atendimentos, associação serviço↔profissional e habilitação automática de convites com cargo `professional`; migration 00009 aplicada no Supabase remoto e migration 00013 validada localmente; leitura corrigida com consultas separadas por tenant (PGRST200).
- ✅ Escalas e Presença (Etapa 8): aba própria na Equipe, escala semanal por membro, check-in/check-out com horário do servidor, exceções, histórico e correções auditáveis; turnos noturnos, RLS self-or-owner, histórico preservado, disponibilidade operacional atual e migration 00011 aplicada no Supabase remoto.
- ✅ Rótulos de cargos e permissões em português centralizados (`src/lib/labels.ts`), sem alterar chaves técnicas do banco.
- ✅ Publicação no Cloudflare Pages integrada ao GitHub (branch `main` → `https://project-agenda-flow.pages.dev`).
- As variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` devem estar configuradas no ambiente de produção do Cloudflare Pages; a validação manual autenticada continua necessária após cada publicação.
- ✅ Auditoria remota parcial nesta entrega: histórico de migrations, tabelas e índice único parcial confirmados por CLI/REST somente leitura; a auditoria SQL integral (`verify_remote.sql`) permanece recomendada no SQL Editor, pois o ambiente não ofereceu conexão direta ao Postgres.
- ⏳ Módulos de agenda de atendimentos, clientes, financeiro e configurações ainda não iniciados (estrutura de navegação já preparada; profissionais, serviços e escalas estão prontos para a agenda).
- ⏳ Próxima etapa: horário de funcionamento do estabelecimento e agenda de atendimentos (as escalas individuais já estão implementadas).
- ⏳ Painel de funcionários e envio real de convites ainda não implementados (RPCs já existem no banco).

Consulte o arquivo [`CHANGELOG.md`](./CHANGELOG.md) para acompanhar as mudanças realizadas.

---

## Contribuição

Este é um projeto privativo. Qualquer alteração deve ser revisada e autorizada antes de ser publicada. Consulte o arquivo [`AGENTS.md`](./AGENTS.md) para as regras de documentação, commits e publicação adotadas no projeto.

---

## Licença

Projeto privativo — todos os direitos reservados.
