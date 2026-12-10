# Etapa 7 da Agenda: piloto do Twilio Sandbox

O aceite vale para um piloto restrito do Twilio Sandbox, com participante autorizado, rota HTTPS temporária autenticada e vínculo a uma cópia descartável da Agenda. A configuração do piloto e a implementação do adaptador temporário não fazem parte deste repositório.

O receptor recusou requisições sem assinatura. Um evento real de proposta e um de confirmação chegaram pelo Sandbox; ambos retornaram HTTP 200. O banco descartável registrou exatamente uma reserva, um recibo e uma confirmação simulada, separados da prova sintética local.

Em teste local controlado, uma falha antes da gravação não criou reserva. A reentrega do mesmo evento retomou a proposta, criou a reserva uma vez e não duplicou a confirmação simulada.

Ao encerrar o piloto, o destino anterior do Sandbox foi restaurado, o receptor foi fechado e a cópia usada no ensaio foi removida. A base de referência foi preservada.

Não foi enviado WhatsApp de saída. Não houve Meta, acesso ao Supabase remoto, clientes reais, publicação de produção nem autorização para operação contínua.
