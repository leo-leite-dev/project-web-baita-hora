# Etapa 6 da Agenda: idempotência e confirmação

O QA verificou a integração local da Agenda com o Worker separado do Baita Hora WhatsApp. A entrada padrão do Worker permaneceu desligada. A entrada opt-in exigiu configuração e assinatura válidas; rejeitou divergências e desligou sem efeitos.

Em ambiente descartável, a reentrega não duplicou reserva nem confirmação simulada. Uma confirmação inequivocamente não enviada pôde ser retomada sem nova reserva; um resultado de envio incerto não foi reenviado às cegas.

Na revisão aceita dessa etapa, a tipagem e 88 testes do Worker passaram em simulação isolada. Esta nota versiona o resultado na Agenda. Não inclui o código do projeto irmão, não confirma que ele esteja no GitHub e não valida Meta, banco remoto, envio real ou publicação.
