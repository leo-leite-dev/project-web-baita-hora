--------------------------------------------------------------------------------
-- Agenda Flow - entrega recuperavel da confirmacao WhatsApp
--------------------------------------------------------------------------------
-- A reserva e o recibo (pending) sao criados atomicamente na migration 00014.
-- O claim serializa envios concorrentes. Falha inequivoca libera retry;
-- resultado aceito encerra a entrega; timeout/resultado ambiguo nunca e reenviado
-- automaticamente, pois o provedor pode ter aceitado a mensagem.
--------------------------------------------------------------------------------

ALTER TABLE agenda_flow_private.whatsapp_booking_receipts
  ADD COLUMN confirmation_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN confirmation_claim_id uuid,
  ADD CONSTRAINT whatsapp_booking_receipts_confirmation_status_check
    CHECK (confirmation_status IN ('pending', 'sending', 'sent', 'ambiguous')),
  ADD CONSTRAINT whatsapp_booking_receipts_confirmation_claim_check
    CHECK (
      (confirmation_status = 'sending' AND confirmation_claim_id IS NOT NULL)
      OR
      (confirmation_status <> 'sending' AND confirmation_claim_id IS NULL)
    );

CREATE OR REPLACE FUNCTION public.claim_whatsapp_confirmation(
  p_establishment_id uuid,
  p_message_id text
)
RETURNS TABLE (
  appointment public.appointments,
  claim_token uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_appointment_id uuid;
  v_claim_id uuid;
  v_appointment public.appointments%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_manage_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar agendamentos';
  END IF;

  UPDATE agenda_flow_private.whatsapp_booking_receipts r
  SET confirmation_status = 'sending',
      confirmation_claim_id = gen_random_uuid()
  WHERE r.establishment_id = p_establishment_id
    AND r.message_id = p_message_id
    AND r.appointment_id IS NOT NULL
    AND r.confirmation_status = 'pending'
  RETURNING r.appointment_id, r.confirmation_claim_id
  INTO v_appointment_id, v_claim_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT a.*
  INTO v_appointment
  FROM public.appointments a
  WHERE a.id = v_appointment_id
    AND a.establishment_id = p_establishment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reserva da confirmacao nao encontrada';
  END IF;

  appointment := v_appointment;
  claim_token := v_claim_id;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_whatsapp_confirmation(
  p_establishment_id uuid,
  p_message_id text,
  p_claim_token uuid,
  p_outcome text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_next_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_manage_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar agendamentos';
  END IF;

  v_next_status := CASE p_outcome
    WHEN 'accepted' THEN 'sent'
    WHEN 'failed' THEN 'pending'
    WHEN 'ambiguous' THEN 'ambiguous'
    ELSE NULL
  END;

  IF v_next_status IS NULL THEN
    RAISE EXCEPTION 'Resultado da entrega invalido';
  END IF;

  UPDATE agenda_flow_private.whatsapp_booking_receipts
  SET confirmation_status = v_next_status,
      confirmation_claim_id = NULL
  WHERE establishment_id = p_establishment_id
    AND message_id = p_message_id
    AND confirmation_status = 'sending'
    AND confirmation_claim_id = p_claim_token;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_whatsapp_confirmation(uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_whatsapp_confirmation(
  uuid, text, uuid, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_whatsapp_confirmation(uuid, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.finish_whatsapp_confirmation(
  uuid, text, uuid, text
) TO authenticated;

COMMENT ON FUNCTION public.claim_whatsapp_confirmation(uuid, text) IS
  'Obtém exclusividade para enviar uma confirmação pendente; estados sending sem conclusão não são reenviados automaticamente.';
COMMENT ON FUNCTION public.finish_whatsapp_confirmation(
  uuid, text, uuid, text
) IS
  'Registra aceitação, falha inequívoca recuperável ou resultado ambíguo do envio WhatsApp.';
