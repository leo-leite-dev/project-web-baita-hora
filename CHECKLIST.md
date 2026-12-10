# Baita Hora (Agenda Flow) — Checklist

Auditoria em 05/12/2026 no checkout do card ativo. Cada caixa marcada corresponde somente à evidência descrita. **Local/simulado não é aceite em produção.** O [Desenvolvimento](ROADMAP.md) explica os critérios de avanço. Tarefas de implementação e correção são da Normandy; tarefas de verificação, teste e aceite técnico são da Infinity.

## Etapa 1/8 — Base administrativa

**Objetivo:** entrar no sistema e abrir o estabelecimento correto.
**Status:** implementada; testes de frontend locais.

- [x] Login, provisionamento de perfil, onboarding, seleção de estabelecimento e dashboard têm implementação e testes locais.
- [x] Confirmar no histórico a base administrativa e o registro anterior das migrations 00000–00011 no remoto; sem reconsulta nesta auditoria.
- [ ] Validar no ambiente de teste o login real autorizado e a troca entre dois estabelecimentos fictícios sem vazamento de contexto.

## Etapa 2/8 — Serviços, equipe e convites

**Objetivo:** montar uma equipe com catálogo e permissões coerentes.
**Status:** implementação e cobertura automatizada local.

- [x] Catálogo por estabelecimento contempla listagem, criação/edição, ativação e filtros.
- [x] Equipe e convites têm cobertura de papéis, aceite e integridade dos vínculos; o banco tem verificações de isolamento por estabelecimento.
- [ ] Testar pela interface autenticada o circuito catálogo → convite → aceite → associação de serviço, com contas fictícias de papéis distintos.

## Etapa 3/8 — Profissionais, escalas e disponibilidade

**Objetivo:** distinguir presença, disponibilidade atual e elegibilidade para reservas.
**Status:** horários e presença implementados; habilitação automática e estado operacional exercitados localmente.

- [x] Escalas, entrada e saída, ausências, exceções e turnos noturnos têm implementação e testes locais.
- [x] Testar disponibilidade atual, pausa manual e distinção entre presença imediata e janela futura.
- [x] Validar localmente a migration 00013: aceitar cargo profissional habilita sem duplicar, não reativa pausa manual e não atribui serviços automaticamente.
- [ ] Validar a interface autenticada com profissional pausado, atendimento em curso, intervalo e turno que atravessa a meia-noite.

## Etapa 4/8 — Banco de clientes e agendamentos

**Objetivo:** persistir uma reserva única, válida e isolada por estabelecimento.
**Status:** fundação e migrações verificadas no PostgreSQL descartável; não comprova Supabase remoto.

- [x] Aplicar localmente as migrations até 00015 e conferir a suíte do banco, incluindo bootstrap, seed e reaplicação.
- [x] Verificar clientes e reservas por estabelecimento, telefone canônico, histórico de cancelamento, reagendamento, horários em turnos noturnos e proteção contra sobreposição.
- [ ] Verificar a compatibilidade das migrations 00012–00015 com o Supabase de teste autorizado; a reexecução local de verify_remote.sql não constitui leitura do remoto.
- [ ] Testar em ambiente autorizado o isolamento e as transições de reserva com contas fictícias, sem usar clientes reais.

## Etapa 5/8 — Agenda web e atendimento manual

**Objetivo:** realizar o ciclo completo no painel, sem depender do WhatsApp.
**Status:** concluída em QA local com navegador e banco descartável.

- [x] Implementar visão diária, filtros e listagem por profissional, incluindo estados vazios e erros.
- [x] Integrar o cadastro/seleção de cliente fictício e as operações de criar, reagendar e cancelar às funções do banco.
- [x] Testar no navegador com dois papéis, horário já ocupado e recarga de página, verificando histórico e isolamento.

## Etapa 6/8 — WhatsApp: idempotência e confirmação

**Objetivo:** impedir dupla reserva e deixar claro o estado do envio de confirmação.
**Status:** QA local concluído. Contrato de idempotência e confirmação validado em PostgreSQL descartável; entrada opt-in e regressão verificadas no Worker separado, sem integração real.

- [x] Assinatura inválida do webhook recebe 401 e não grava; assinatura válida só confirma após gravar.
- [x] Dois pedidos simultâneos pelo mesmo horário geram uma reserva e uma confirmação simulada.
- [x] Reentregar o mesmo identificador após confirmed devolve duplicate, sem segunda reserva nem segunda confirmação.
- [x] Forçar falha inequívoca depois de reservar deixa a mensagem pendente; recuperar envia só a confirmação.
- [x] Testar reenvios concorrentes, entrega incerta sem reenvio cego e reentrega adicional sem nova confirmação.
- [x] Implementar a ativação controlada do consumidor no Worker separado, desligada por padrão e sem integração real por padrão.
- [x] Validar regressão do ponto de entrada configurado em simulação isolada. Ver [registro de QA da etapa 6](docs/qa/agenda-etapa-6.md).

## Etapa 7/8 — Piloto Twilio Sandbox e Agenda de teste

**Objetivo:** provar o circuito externo com uma conta/número de teste, sem atender clientes.
**Status:** aprovado no Twilio Sandbox com a Agenda em banco descartável. A rota temporária foi revertida e o ambiente descartado.

- [x] Com um estabelecimento, número e remetente fictícios autorizados, o piloto local gravou uma reserva e enviou uma confirmação simulada.
- [x] Número, remetente e estabelecimento divergentes foram bloqueados; desligar impediu novos efeitos.
- [x] Verificar o escopo autorizado para o Twilio Sandbox e a rota HTTPS temporária. Meta, Supabase remoto, produção e clientes ficaram fora.
- [x] Verificar rejeição sem assinatura e validar eventos assinados no Sandbox. Reentrega, recuperação e desligamento foram comprovados em teste controlado; a confirmação de saída foi simulada.
- [x] Confirmar o participante de teste e o vínculo ao banco isolado. Dois eventos do piloto produziram uma única reserva, um recibo e uma confirmação simulada. Ver [registro de QA da etapa 7](docs/qa/agenda-etapa-7.md).

## Etapa 8/8 — Aceite e operação

**Objetivo:** liberar somente o que estiver aprovado e puder ser desativado.
**Status:** futura.

- [ ] Implementar registro operacional sem dados pessoais, filtros de ativação e documentação de reversão.
- [ ] Validar com Leonardo o resultado do piloto, as limitações e o retorno à operação manual.
- [ ] Confirmar autorização explícita de publicação/atendimento antes de qualquer ação real.

**Evidência da auditoria:** 204/204 testes de frontend em 21 arquivos e 33/33 verificações de PostgreSQL local em PGlite, ambas com código de saída 0. A suíte de frontend usou configuração fictícia. Houve avisos de `act(...)` em testes de presença e mensagens de caminho do ambiente durante o bootstrap do banco; não impediram a aprovação. Os registros anteriores do fluxo WhatsApp simulado documentam 44 testes na deduplicação, 47 na recuperação e 52 no piloto, incluindo TypeScript; a suíte anterior do banco reportou 33/33. O projeto irmão foi lido como dependência, sem editar/executar seu Worker. Nenhuma reserva real, consulta a serviço remoto ou publicação foi feita.
