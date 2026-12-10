# Baita Hora (Agenda Flow) — Desenvolvimento

Auditoria local de 05/12/2026. Base publicada no histórico local: `main` em `8168474`; a auditoria também considerou as alterações locais ainda não publicadas. O [Checklist](CHECKLIST.md) guarda a evidência e o critério de aceite de cada etapa.

O produto principal é a agenda web para salões e barbearias. Ele é a fonte de verdade dos serviços, profissionais, horários e reservas. O atendente `baita-hora-whatsapp` é um projeto separado e usa o mesmo contrato de agendamento. A aprovação em testes locais não autoriza implantação, migração remota, atendimento real ou contato com clientes.

**Divisão do trabalho:** Normandy implementa e corrige produto, banco e integrações; Infinity audita as evidências e valida a passagem de etapa. Testes têm contas e dados fictícios. Login Google real, Supabase aplicável ao ambiente de teste e Meta têm validações próprias.

## Etapa 1/8 — Base administrativa

**Estado:** implementada; regressões cobertas localmente.

Autenticação, recuperação/provisionamento de perfil, criação e seleção de estabelecimento e entrada no dashboard. O histórico anterior documenta publicação da base e migrations 00000–00011 no remoto; não foi feita conferência remota nesta auditoria.

**Passagem:** validar login, seleção de estabelecimento e bloqueio de leitura cruzada no ambiente isolado antes de usar a agenda web.

## Etapa 2/8 — Serviços, equipe e convites

**Estado:** implementada, com cobertura local.

Catálogo por estabelecimento, equipe, convites, cargos e permissões. A gestão de profissionais depende de vínculo ativo e associa somente serviços do estabelecimento.

**Passagem:** confirmar o circuito de convite e atendimento com dois usuários fictícios, mantendo acesso e dados restritos ao estabelecimento e ao papel correto.

## Etapa 3/8 — Profissionais, escalas e disponibilidade

**Estado:** escala e presença implementadas; disponibilidade e habilitação automática no checkout local.

Turnos, intervalos, exceções, presença e disponibilidade atual. Check-in e estado momentâneo não bloqueiam por si mesmos um horário futuro; pausa manual e regras de agenda têm efeitos próprios. A migration 00013 não foi tratada como aplicada remotamente.

**Passagem:** validar a interface autenticada em ambiente de teste, com exceções, turnos noturnos, pausa manual e aceite de convite sem reativar profissional pausado.

## Etapa 4/8 — Banco de clientes e agendamentos

**Estado:** fundação exercitada no PostgreSQL local descartável.

A migration 00012 define clientes, reservas, horários livres, cancelamento e reagendamento, preservando histórico e dados do serviço. O banco controla sobreposição e autorização; o frontend não simula reservas por conta própria.

**Passagem:** manter a suíte local verde e repetir as verificações pertinentes no Supabase de teste somente quando o ambiente e a ação forem autorizados. Não assumir que as migrations 00012–00015 já estão aplicadas nesse ambiente.

## Etapa 5/8 — Agenda web e atendimento manual

**Estado:** ciclo mínimo entregue e aprovado em QA local. A Agenda mantém o estabelecimento e a rota após recarregar; disponibilidade, reagendamento, cancelamento e histórico foram verificados com dados descartáveis.

Construir primeiro uma visão diária com filtro por profissional e ciclo criar → listar → reagendar/cancelar; conectar cliente fictício e horários às funções reais da agenda, sem expor contatos.

**Passagem:** provar o circuito pela interface com dois papéis e um estabelecimento fictício; confirmar horário ocupado, recarga com histórico persistido e segregação entre estabelecimentos.

## Etapa 6/8 — WhatsApp: idempotência e confirmação

**Estado:** aceite local do fluxo e da entrada controlada do projeto irmão. A Agenda versiona apenas a integração e o registro do aceite; o Worker não é parte deste repositório. Não houve ativação remota nesta etapa.

O teste local verifica assinatura, reserva única, reentrega, envio de confirmação pendente e tratamento de entrega incerta. O teste injeta o consumidor; a entrada padrão do Worker não cria reserva nem envia confirmação. Separar integração de produção da prova de conceito.

**Passagem:** manter o contrato e as provas de reserva única; preparar um ponto de entrada explícito, desligado por padrão, sem conexão remota por padrão e sem novo efeito em reentrega.

## Etapa 7/8 — Piloto Twilio Sandbox e Agenda de teste

**Estado:** piloto externo restrito aprovado no Twilio Sandbox, com dados descartáveis e confirmação de saída simulada. O destino anterior foi restaurado e o receptor de teste fechado.

A rota de teste temporária ficou restrita ao participante autorizado e a um estabelecimento isolado. Comprovar o recebimento autenticado não equivale a aprovar envio real.

**Passagem:** proposta e confirmação recebidas pelo Sandbox, reserva única no banco de QA e desligamento verificado. Recuperação e reentrega também foram testadas localmente. Não houve contato com clientes nem publicação de versão de produção.

## Etapa 8/8 — Aceite e operação

**Estado:** futura.

Revisar suporte, diagnóstico sem dados pessoais, plano de reversão e operação manual da agenda. Não misturar o primeiro piloto com financeiro ou expansão de atendimento.

**Passagem:** aceite explícito do Leonardo sobre o piloto e autorização separada para publicar ou abrir atendimento real. Se houver bloqueio, manter o canal desligado.

**Ordem recomendada:** entregar primeiro o ciclo mínimo da agenda web (etapa 5). Preparar o piloto externo em paralelo só no papel; conexão à Meta, Supabase remoto, envio, migração e publicação não fazem parte desta auditoria.
