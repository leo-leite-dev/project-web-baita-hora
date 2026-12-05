--------------------------------------------------------------------------------
-- Agenda Flow - idempotencia de pedidos recebidos pelo WhatsApp
--------------------------------------------------------------------------------
-- O ID da mensagem e gravado na mesma transacao da reserva. Uma reentrega
-- posterior retorna o resultado anterior e nunca cria outra reserva.
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS agenda_flow_private.whatsapp_booking_receipts (
  establishment_id uuid NOT NULL
    REFERENCES public.establishments(id) ON DELETE CASCADE,
  message_id text NOT NULL,
  appointment_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT whatsapp_booking_receipts_pkey
    PRIMARY KEY (establishment_id, message_id),
  CONSTRAINT whatsapp_booking_receipts_message_id_length
    CHECK (char_length(btrim(message_id)) BETWEEN 1 AND 512),
  CONSTRAINT whatsapp_booking_receipts_appointment_fkey
    FOREIGN KEY (appointment_id, establishment_id)
    REFERENCES public.appointments(id, establishment_id)
    ON DELETE CASCADE
);

REVOKE ALL PRIVILEGES
  ON TABLE agenda_flow_private.whatsapp_booking_receipts
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_whatsapp_message_processed(
  p_establishment_id uuid,
  p_message_id text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_manage_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar agendamentos';
  END IF;

  IF p_message_id IS NULL
     OR char_length(btrim(p_message_id)) NOT BETWEEN 1 AND 512 THEN
    RAISE EXCEPTION 'Identificador da mensagem invalido';
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM agenda_flow_private.whatsapp_booking_receipts r
    WHERE r.establishment_id = p_establishment_id
      AND r.message_id = p_message_id
      AND r.appointment_id IS NOT NULL
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_whatsapp_appointment(
  p_establishment_id uuid,
  p_message_id text,
  p_client_id uuid,
  p_service_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_notes text DEFAULT NULL
)
RETURNS TABLE (
  appointment public.appointments,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_appointment public.appointments%ROWTYPE;
  v_inserted integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_manage_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar agendamentos';
  END IF;

  IF p_message_id IS NULL
     OR char_length(btrim(p_message_id)) NOT BETWEEN 1 AND 512 THEN
    RAISE EXCEPTION 'Identificador da mensagem invalido';
  END IF;

  INSERT INTO agenda_flow_private.whatsapp_booking_receipts (
    establishment_id,
    message_id
  )
  VALUES (p_establishment_id, p_message_id)
  ON CONFLICT (establishment_id, message_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 0 THEN
    SELECT a.*
    INTO v_appointment
    FROM agenda_flow_private.whatsapp_booking_receipts r
    JOIN public.appointments a
      ON a.id = r.appointment_id
     AND a.establishment_id = r.establishment_id
    WHERE r.establishment_id = p_establishment_id
      AND r.message_id = p_message_id
    FOR UPDATE OF r;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pedido WhatsApp ja esta em processamento';
    END IF;

    appointment := v_appointment;
    replayed := true;
    RETURN NEXT;
    RETURN;
  END IF;

  v_appointment := public.create_appointment(
    p_establishment_id,
    p_client_id,
    p_service_id,
    p_professional_id,
    p_starts_at,
    'whatsapp',
    p_notes
  );

  UPDATE agenda_flow_private.whatsapp_booking_receipts
  SET appointment_id = v_appointment.id
  WHERE establishment_id = p_establishment_id
    AND message_id = p_message_id;

  appointment := v_appointment;
  replayed := false;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.is_whatsapp_message_processed(uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_whatsapp_appointment(
  uuid, text, uuid, uuid, uuid, timestamptz, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.is_whatsapp_message_processed(uuid, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_whatsapp_appointment(
  uuid, text, uuid, uuid, uuid, timestamptz, text
) TO authenticated;

COMMENT ON FUNCTION public.create_whatsapp_appointment(
  uuid, text, uuid, uuid, uuid, timestamptz, text
) IS
  'Cria uma reserva WhatsApp atomicamente com sua chave de reentrega; replay retorna a reserva original.';
