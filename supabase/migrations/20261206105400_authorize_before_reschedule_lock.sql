-- Scope the initial appointment lookup before locking the row.
CREATE OR REPLACE FUNCTION public.reschedule_appointment(
  p_appointment_id uuid,
  p_starts_at timestamptz,
  p_professional_id uuid DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_appointment public.appointments%ROWTYPE;
  v_professional_id uuid;
  v_ends_at timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF p_starts_at IS NULL THEN
    RAISE EXCEPTION 'Horario do agendamento invalido';
  END IF;

  IF p_starts_at <= now() THEN
    RAISE EXCEPTION 'Horario do agendamento ja passou';
  END IF;

  -- O bloqueio serializa reagendamento x cancelamento: se o cancelamento
  -- confirmar primeiro, o reagendamento revalida e falha (e vice-versa).
  SELECT * INTO v_appointment
  FROM public.appointments a
  WHERE a.id = p_appointment_id
    AND agenda_flow_private.can_manage_appointments(a.establishment_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento nao encontrado';
  END IF;

  IF NOT agenda_flow_private.can_manage_appointments(v_appointment.establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar agendamentos';
  END IF;

  IF v_appointment.status NOT IN ('scheduled', 'confirmed') THEN
    RAISE EXCEPTION 'Somente agendamentos ativos podem ser reagendados';
  END IF;

  v_professional_id := COALESCE(p_professional_id, v_appointment.professional_id);

  -- O servico do agendamento e preservado mesmo se tiver sido desativado
  -- depois da reserva; a habilitacao do novo profissional e revalidada.
  IF NOT agenda_flow_private.is_professional_eligible(
    v_appointment.establishment_id,
    v_professional_id,
    v_appointment.service_id,
    false
  ) THEN
    RAISE EXCEPTION 'Profissional indisponivel para este servico';
  END IF;

  v_ends_at := p_starts_at
    + (v_appointment.duration_minutes * interval '1 minute');

  IF NOT agenda_flow_private.is_professional_available(
    v_appointment.establishment_id,
    v_professional_id,
    p_starts_at,
    v_ends_at,
    p_appointment_id
  ) THEN
    RAISE EXCEPTION 'Horario indisponivel para o profissional selecionado';
  END IF;

  UPDATE public.appointments
  SET starts_at = p_starts_at,
      ends_at = v_ends_at,
      professional_id = v_professional_id
  WHERE id = p_appointment_id
    AND status IN ('scheduled', 'confirmed')
  RETURNING * INTO v_appointment;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Somente agendamentos ativos podem ser reagendados';
  END IF;

  RETURN v_appointment;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'Horario indisponivel para o profissional selecionado';
END;
$$;
