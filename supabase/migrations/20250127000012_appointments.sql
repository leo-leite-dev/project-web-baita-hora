--------------------------------------------------------------------------------
-- Agenda Flow - etapa 9A: fundacao do sistema de agendamentos
--------------------------------------------------------------------------------
-- Esta migration cria a base de clientes e agendamentos, o motor de
-- disponibilidade (escalas, folgas, intervalos, excecoes e agendamentos
-- existentes) e as RPCs transacionais. Nenhuma interface e criada aqui.
--
-- Garantias principais:
--   * clientes sao isolados por estabelecimento e o telefone e unico por
--     tenant em formato canonico E.164 (DDI explicito);
--   * o mesmo profissional nao pode ter dois agendamentos ativos
--     sobrepostos, garantido pelo PostgreSQL (constraint de exclusao);
--   * cancelar NAO apaga o historico e libera o horario;
--   * novas reservas e reagendamentos exigem horario futuro (now());
--   * a disponibilidade depende da escala e das excecoes, NUNCA do
--     check-in/check-out (um agendamento futuro nao exige presenca);
--   * turnos que cruzam a meia-noite sao tratados no fuso do
--     estabelecimento; a listagem usa a data local do INICIO do horario;
--   * cancelamento e reagendamento bloqueiam a linha do agendamento
--     (SELECT ... FOR UPDATE) e revalidam o estado apos o bloqueio;
--   * escritas diretas em clients/appointments sao negadas ao papel
--     authenticated: apenas as RPCs SECURITY DEFINER gravam, revalidando as
--     regras de negocio.
--------------------------------------------------------------------------------

-- btree_gist fornece o operador de igualdade para uuid em indices GiST, usado
-- pela constraint de exclusao temporal. E uma extensao oficial do PostgreSQL
-- disponivel no Supabase.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

--------------------------------------------------------------------------------
-- 1. Funcoes internas
--------------------------------------------------------------------------------

-- Canoniza o telefone em E.164 (somente digitos, com DDI explicito):
--   * com "+", o DDI informado e preservado (8 a 15 digitos);
--   * sem "+", aceita apenas numero nacional brasileiro (10/11 digitos,
--     recebendo o DDI 55) ou o DDI 55 ja digitado (12/13 digitos);
--   * outros DDIs exigem o prefixo "+" para nao haver heuristica ambigua.
CREATE OR REPLACE FUNCTION agenda_flow_private.normalize_phone(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  WITH digits AS (
    SELECT NULLIF(regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g'), '') AS value
  )
  SELECT CASE
    WHEN digits.value IS NULL THEN NULL
    WHEN position('+' IN btrim(p_phone)) > 0 THEN
      CASE
        WHEN digits.value ~ '^[1-9][0-9]{7,14}$' THEN digits.value
      END
    WHEN digits.value ~ '^[1-9][0-9]{9,10}$' THEN '55' || digits.value
    WHEN digits.value ~ '^55[1-9][0-9]{9,10}$' THEN digits.value
  END
  FROM digits;
$$;

-- A matriz de permissoes e a fonte de verdade. has_permission ja concede
-- todas as chaves a proprietario/gerente e exige member_permissions dos
-- demais cargos. O cargo abaixo define apenas o ESCOPO de leitura (frente de
-- loja ve tudo; profissional ve os proprios agendamentos).
CREATE OR REPLACE FUNCTION agenda_flow_private.can_manage_appointments(p_establishment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_permission(p_establishment_id, 'appointments.write');
$$;

CREATE OR REPLACE FUNCTION agenda_flow_private.can_read_appointments(p_establishment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_permission(p_establishment_id, 'appointments.read');
$$;

CREATE OR REPLACE FUNCTION agenda_flow_private.can_manage_clients(p_establishment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_permission(p_establishment_id, 'clients.write');
$$;

CREATE OR REPLACE FUNCTION agenda_flow_private.can_read_clients(p_establishment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_permission(p_establishment_id, 'clients.read');
$$;

CREATE OR REPLACE FUNCTION agenda_flow_private.has_front_desk_role(p_establishment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.establishment_members em
    WHERE em.establishment_id = p_establishment_id
      AND em.user_id = auth.uid()
      AND em.is_active = true
      AND em.role IN ('owner', 'manager', 'receptionist')
  );
$$;

-- Janela de trabalho local de um profissional em uma data local. Datas sem
-- escala cadastrada NAO estao disponiveis. Turnos e intervalos que cruzam a
-- meia-noite sao convertidos para o dia seguinte no fuso do estabelecimento.
CREATE OR REPLACE FUNCTION agenda_flow_private.work_window(
  p_establishment_id uuid,
  p_professional_id uuid,
  p_local_date date
)
RETURNS TABLE (
  work_start timestamptz,
  work_end timestamptz,
  break_start timestamptz,
  break_end timestamptz,
  is_day_off boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_timezone text;
  v_schedule public.establishment_schedules%ROWTYPE;
  v_break_start timestamptz;
  v_break_end timestamptz;
BEGIN
  IF p_establishment_id IS NULL OR p_professional_id IS NULL OR p_local_date IS NULL THEN
    RETURN;
  END IF;

  SELECT e.timezone INTO v_timezone
  FROM public.establishments e
  WHERE e.id = p_establishment_id;

  IF v_timezone IS NULL THEN
    RETURN;
  END IF;

  SELECT s.* INTO v_schedule
  FROM public.establishment_schedules s
  JOIN public.establishment_professionals ep
    ON ep.member_id = s.member_id
   AND ep.establishment_id = s.establishment_id
  WHERE ep.id = p_professional_id
    AND ep.establishment_id = p_establishment_id
    AND s.weekday = EXTRACT(DOW FROM p_local_date)::smallint;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_schedule.is_day_off THEN
    is_day_off := true;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_schedule.start_time IS NULL OR v_schedule.end_time IS NULL THEN
    RETURN;
  END IF;

  work_start := (p_local_date + v_schedule.start_time) AT TIME ZONE v_timezone;
  work_end := (p_local_date + v_schedule.end_time) AT TIME ZONE v_timezone;

  IF v_schedule.end_time <= v_schedule.start_time THEN
    work_end := work_end + interval '1 day';
  END IF;

  IF v_schedule.break_start IS NOT NULL AND v_schedule.break_end IS NOT NULL THEN
    v_break_start := (p_local_date + v_schedule.break_start) AT TIME ZONE v_timezone;

    -- Intervalo no comeco do turno noturno (ex.: turno 22:00-02:00 e
    -- intervalo 00:30-01:30) pertence ao dia seguinte.
    IF v_break_start < work_start THEN
      v_break_start := v_break_start + interval '1 day';
    END IF;

    v_break_end := (p_local_date + v_schedule.break_end) AT TIME ZONE v_timezone;

    IF v_break_end < v_break_start THEN
      v_break_end := v_break_end + interval '1 day';
    END IF;

    break_start := v_break_start;
    break_end := v_break_end;
  END IF;

  RETURN NEXT;
END;
$$;

-- O profissional pode executar o servico? Exige vinculo ativo, habilitacao
-- ativa para atendimentos e a associacao profissional-servico do mesmo tenant.
CREATE OR REPLACE FUNCTION agenda_flow_private.is_professional_eligible(
  p_establishment_id uuid,
  p_professional_id uuid,
  p_service_id uuid,
  p_require_active_service boolean DEFAULT true
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.establishment_professionals ep
    JOIN public.establishment_members em
      ON em.id = ep.member_id
     AND em.establishment_id = ep.establishment_id
    JOIN public.establishment_services s
      ON s.id = p_service_id
     AND s.establishment_id = p_establishment_id
    JOIN public.establishment_professional_services eps
      ON eps.professional_id = ep.id
     AND eps.establishment_id = ep.establishment_id
     AND eps.service_id = s.id
    WHERE ep.id = p_professional_id
      AND ep.establishment_id = p_establishment_id
      AND ep.accepts_appointments = true
      AND em.is_active = true
      AND (p_require_active_service = false OR s.is_active = true)
  );
$$;

-- Regra central de disponibilidade: estabelecimento ativo, profissional
-- habilitado, ausencia de excecao bloqueante, horario inteiramente dentro da
-- janela de trabalho, sem sobrepor o intervalo e sem outro agendamento ativo.
CREATE OR REPLACE FUNCTION agenda_flow_private.is_professional_available(
  p_establishment_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_ignore_appointment_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_timezone text;
  v_local_date date;
  v_candidate_date date;
  v_window record;
BEGIN
  IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at THEN
    RETURN false;
  END IF;

  -- Horarios passados nunca sao disponiveis, mesmo que a escala ainda os
  -- cubra. O relogio oficial e o do PostgreSQL (now()), nao o do cliente.
  IF p_starts_at <= now() THEN
    RETURN false;
  END IF;

  SELECT e.timezone INTO v_timezone
  FROM public.establishments e
  WHERE e.id = p_establishment_id
    AND e.is_active = true;

  IF v_timezone IS NULL THEN
    RETURN false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.establishment_professionals ep
    JOIN public.establishment_members em
      ON em.id = ep.member_id
     AND em.establishment_id = ep.establishment_id
    WHERE ep.id = p_professional_id
      AND ep.establishment_id = p_establishment_id
      AND ep.accepts_appointments = true
      AND em.is_active = true
  ) THEN
    RETURN false;
  END IF;

  v_local_date := (p_starts_at AT TIME ZONE v_timezone)::date;

  -- Uma ausencia na data local bloqueia qualquer horario que COMECE nela,
  -- inclusive a continuacao de um turno iniciado na vespera.
  IF EXISTS (
    SELECT 1
    FROM public.attendance_exceptions x
    JOIN public.establishment_professionals ep
      ON ep.member_id = x.member_id
     AND ep.establishment_id = x.establishment_id
    WHERE ep.id = p_professional_id
      AND x.establishment_id = p_establishment_id
      AND x.exception_type IN ('absence', 'vacation', 'exceptional_day_off')
      AND v_local_date BETWEEN x.start_date AND x.end_date
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.appointments a
    WHERE a.establishment_id = p_establishment_id
      AND a.professional_id = p_professional_id
      AND a.status IN ('scheduled', 'confirmed')
      AND (p_ignore_appointment_id IS NULL OR a.id <> p_ignore_appointment_id)
      AND tstzrange(a.starts_at, a.ends_at, '[)')
          && tstzrange(p_starts_at, p_ends_at, '[)')
  ) THEN
    RETURN false;
  END IF;

  -- O horario pode pertencer a uma janela que comecou no dia local anterior
  -- (turno noturno 22:00 -> 02:00). Testamos as duas datas de inicio
  -- possiveis; a excecao e aplicada a data em que o turno comecou.
  FOR v_candidate_date IN
    SELECT unnest(ARRAY[v_local_date, v_local_date - 1])
  LOOP
    IF EXISTS (
      SELECT 1
      FROM public.attendance_exceptions x
      JOIN public.establishment_professionals ep
        ON ep.member_id = x.member_id
       AND ep.establishment_id = x.establishment_id
      WHERE ep.id = p_professional_id
        AND x.establishment_id = p_establishment_id
        AND x.exception_type IN ('absence', 'vacation', 'exceptional_day_off')
        AND v_candidate_date BETWEEN x.start_date AND x.end_date
    ) THEN
      CONTINUE;
    END IF;

    SELECT *
    INTO v_window
    FROM agenda_flow_private.work_window(
      p_establishment_id,
      p_professional_id,
      v_candidate_date
    );

    CONTINUE WHEN NOT FOUND
      OR v_window.is_day_off = true
      OR v_window.work_start IS NULL
      OR v_window.work_end IS NULL
      OR v_window.work_end <= v_window.work_start;

    CONTINUE WHEN p_starts_at < v_window.work_start
      OR p_ends_at > v_window.work_end;

    CONTINUE WHEN v_window.break_start IS NOT NULL
      AND v_window.break_end IS NOT NULL
      AND tstzrange(v_window.break_start, v_window.break_end, '[)')
          && tstzrange(p_starts_at, p_ends_at, '[)');

    RETURN true;
  END LOOP;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION agenda_flow_private.normalize_phone(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION agenda_flow_private.normalize_phone(text) FROM anon;
REVOKE ALL ON FUNCTION agenda_flow_private.normalize_phone(text) FROM authenticated;
REVOKE ALL ON FUNCTION agenda_flow_private.can_manage_appointments(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION agenda_flow_private.can_manage_appointments(uuid) FROM anon;
REVOKE ALL ON FUNCTION agenda_flow_private.can_manage_appointments(uuid) FROM authenticated;
REVOKE ALL ON FUNCTION agenda_flow_private.can_read_appointments(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION agenda_flow_private.can_read_appointments(uuid) FROM anon;
REVOKE ALL ON FUNCTION agenda_flow_private.can_read_appointments(uuid) FROM authenticated;
REVOKE ALL ON FUNCTION agenda_flow_private.can_manage_clients(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION agenda_flow_private.can_manage_clients(uuid) FROM anon;
REVOKE ALL ON FUNCTION agenda_flow_private.can_manage_clients(uuid) FROM authenticated;
REVOKE ALL ON FUNCTION agenda_flow_private.can_read_clients(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION agenda_flow_private.can_read_clients(uuid) FROM anon;
REVOKE ALL ON FUNCTION agenda_flow_private.can_read_clients(uuid) FROM authenticated;
REVOKE ALL ON FUNCTION agenda_flow_private.has_front_desk_role(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION agenda_flow_private.has_front_desk_role(uuid) FROM anon;
REVOKE ALL ON FUNCTION agenda_flow_private.has_front_desk_role(uuid) FROM authenticated;
REVOKE ALL ON FUNCTION agenda_flow_private.work_window(uuid, uuid, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION agenda_flow_private.work_window(uuid, uuid, date) FROM anon;
REVOKE ALL ON FUNCTION agenda_flow_private.work_window(uuid, uuid, date) FROM authenticated;
REVOKE ALL ON FUNCTION agenda_flow_private.is_professional_eligible(uuid, uuid, uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION agenda_flow_private.is_professional_eligible(uuid, uuid, uuid, boolean) FROM anon;
REVOKE ALL ON FUNCTION agenda_flow_private.is_professional_eligible(uuid, uuid, uuid, boolean) FROM authenticated;
REVOKE ALL ON FUNCTION agenda_flow_private.is_professional_available(uuid, uuid, timestamptz, timestamptz, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION agenda_flow_private.is_professional_available(uuid, uuid, timestamptz, timestamptz, uuid) FROM anon;
REVOKE ALL ON FUNCTION agenda_flow_private.is_professional_available(uuid, uuid, timestamptz, timestamptz, uuid) FROM authenticated;

--------------------------------------------------------------------------------
-- 2. Clientes do estabelecimento
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL REFERENCES public.establishments(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  phone text NOT NULL,
  phone_normalized text GENERATED ALWAYS AS (agenda_flow_private.normalize_phone(phone)) STORED NOT NULL,
  whatsapp boolean NOT NULL DEFAULT false,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Necessaria para as FKs compostas dos agendamentos (mesmo tenant).
  UNIQUE (id, establishment_id),

  CONSTRAINT clients_name_length CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 120),
  CONSTRAINT clients_phone_e164 CHECK (phone_normalized ~ '^[1-9][0-9]{7,14}$'),
  CONSTRAINT clients_notes_length CHECK (notes IS NULL OR char_length(notes) <= 1000)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_clients_establishment_phone
  ON public.clients (establishment_id, phone_normalized);

CREATE INDEX IF NOT EXISTS idx_clients_establishment_id
  ON public.clients (establishment_id);

DROP TRIGGER IF EXISTS clients_set_updated_at ON public.clients;
CREATE TRIGGER clients_set_updated_at
  BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION agenda_flow_private.set_updated_at();

--------------------------------------------------------------------------------
-- 3. Agendamentos
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL REFERENCES public.establishments(id) ON DELETE RESTRICT,
  client_id uuid NOT NULL,
  service_id uuid NOT NULL,
  professional_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'confirmed',
  origin text NOT NULL DEFAULT 'panel',

  -- Snapshot do servico no momento da reserva: mudancas futuras de preco ou
  -- duracao nao reescrevem o historico.
  service_name text NOT NULL,
  duration_minutes integer NOT NULL,
  price_cents integer NOT NULL,

  notes text,
  cancellation_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (id, establishment_id),

  CONSTRAINT appointments_status CHECK (
    status IN ('scheduled', 'confirmed', 'completed', 'cancelled', 'no_show')
  ),
  CONSTRAINT appointments_origin CHECK (
    origin IN ('panel', 'whatsapp', 'api')
  ),
  CONSTRAINT appointments_interval CHECK (ends_at > starts_at),
  CONSTRAINT appointments_snapshot CHECK (
    duration_minutes > 0
    AND duration_minutes <= 1440
    AND price_cents >= 0
  ),
  CONSTRAINT appointments_notes_length CHECK (notes IS NULL OR char_length(notes) <= 1000),
  CONSTRAINT appointments_cancel_reason_length CHECK (
    cancellation_reason IS NULL OR char_length(cancellation_reason) <= 500
  ),
  CONSTRAINT appointments_cancelled_audit CHECK (
    status <> 'cancelled' OR cancelled_at IS NOT NULL
  ),
  CONSTRAINT appointments_not_cancelled_clear CHECK (
    status = 'cancelled'
    OR (cancelled_at IS NULL AND cancellation_reason IS NULL AND cancelled_by IS NULL)
  ),

  CONSTRAINT appointments_client_establishment_fkey
    FOREIGN KEY (client_id, establishment_id)
    REFERENCES public.clients (id, establishment_id)
    ON DELETE RESTRICT,
  CONSTRAINT appointments_service_establishment_fkey
    FOREIGN KEY (service_id, establishment_id)
    REFERENCES public.establishment_services (id, establishment_id)
    ON DELETE RESTRICT,
  CONSTRAINT appointments_professional_establishment_fkey
    FOREIGN KEY (professional_id, establishment_id)
    REFERENCES public.establishment_professionals (id, establishment_id)
    ON DELETE RESTRICT
);

-- Um profissional nao pode ter dois agendamentos ativos sobrepostos. A
-- constraint e parcial: agendamentos cancelados/concluidos deixam de ocupar o
-- horario automaticamente. E a ultima palavra em concorrencia, mesmo que duas
-- requisicoes passem pela verificacao de disponibilidade ao mesmo tempo.
ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_no_overlap;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_no_overlap
  EXCLUDE USING gist (
    professional_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status IN ('scheduled', 'confirmed'));

CREATE INDEX IF NOT EXISTS idx_appointments_establishment_start
  ON public.appointments (establishment_id, starts_at);

CREATE INDEX IF NOT EXISTS idx_appointments_professional_start
  ON public.appointments (professional_id, starts_at);

CREATE INDEX IF NOT EXISTS idx_appointments_client_id
  ON public.appointments (client_id);

DROP TRIGGER IF EXISTS appointments_set_updated_at ON public.appointments;
CREATE TRIGGER appointments_set_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION agenda_flow_private.set_updated_at();

--------------------------------------------------------------------------------
-- 4. RLS e privilegios
--------------------------------------------------------------------------------
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "clients_select" ON public.clients;
CREATE POLICY "clients_select"
  ON public.clients
  FOR SELECT
  TO authenticated
  USING (
    public.has_permission(clients.establishment_id, 'clients.read')
    AND (
      EXISTS (
        SELECT 1
        FROM public.establishment_members em
        WHERE em.establishment_id = clients.establishment_id
          AND em.user_id = auth.uid()
          AND em.is_active = true
          AND em.role IN ('owner', 'manager', 'receptionist')
      )
      OR EXISTS (
        SELECT 1
        FROM public.appointments a
        JOIN public.establishment_professionals ep
          ON ep.id = a.professional_id
         AND ep.establishment_id = a.establishment_id
        JOIN public.establishment_members em
          ON em.id = ep.member_id
         AND em.establishment_id = ep.establishment_id
        WHERE a.client_id = clients.id
          AND a.establishment_id = clients.establishment_id
          AND em.user_id = auth.uid()
          AND em.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS "appointments_select" ON public.appointments;
CREATE POLICY "appointments_select"
  ON public.appointments
  FOR SELECT
  TO authenticated
  USING (
    public.has_permission(appointments.establishment_id, 'appointments.read')
    AND (
      EXISTS (
        SELECT 1
        FROM public.establishment_members em
        WHERE em.establishment_id = appointments.establishment_id
          AND em.user_id = auth.uid()
          AND em.is_active = true
          AND em.role IN ('owner', 'manager', 'receptionist')
      )
      OR EXISTS (
        SELECT 1
        FROM public.establishment_professionals ep
        JOIN public.establishment_members em
          ON em.id = ep.member_id
         AND em.establishment_id = ep.establishment_id
        WHERE ep.id = appointments.professional_id
          AND ep.establishment_id = appointments.establishment_id
          AND em.user_id = auth.uid()
          AND em.is_active = true
      )
    )
  );

REVOKE ALL PRIVILEGES ON TABLE public.clients FROM anon, authenticated, PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE public.appointments FROM anon, authenticated, PUBLIC;
GRANT SELECT ON public.clients TO authenticated;
GRANT SELECT ON public.appointments TO authenticated;

--------------------------------------------------------------------------------
-- 5. RPCs de clientes
--------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_client(
  p_establishment_id uuid,
  p_full_name text,
  p_phone text,
  p_whatsapp boolean DEFAULT false,
  p_notes text DEFAULT NULL
)
RETURNS public.clients
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_phone_normalized text;
  v_client public.clients%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_manage_clients(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar clientes';
  END IF;

  IF p_full_name IS NULL OR char_length(btrim(p_full_name)) < 2
     OR char_length(btrim(p_full_name)) > 120 THEN
    RAISE EXCEPTION 'Nome do cliente invalido';
  END IF;

  v_phone_normalized := agenda_flow_private.normalize_phone(p_phone);

  IF v_phone_normalized IS NULL OR v_phone_normalized !~ '^[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'Telefone invalido: informe DDD e numero ou DDI com +';
  END IF;

  IF p_notes IS NOT NULL AND char_length(p_notes) > 1000 THEN
    RAISE EXCEPTION 'Observacoes do cliente excedem o limite';
  END IF;

  INSERT INTO public.clients (
    establishment_id, full_name, phone, whatsapp, notes, created_by
  )
  VALUES (
    p_establishment_id,
    btrim(p_full_name),
    btrim(p_phone),
    COALESCE(p_whatsapp, false),
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    auth.uid()
  )
  RETURNING * INTO v_client;

  RETURN v_client;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Ja existe um cliente com este telefone neste estabelecimento';
END;
$$;

CREATE OR REPLACE FUNCTION public.update_client(
  p_client_id uuid,
  p_full_name text,
  p_phone text,
  p_whatsapp boolean DEFAULT false,
  p_notes text DEFAULT NULL
)
RETURNS public.clients
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_phone_normalized text;
  v_client public.clients%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  SELECT * INTO v_client
  FROM public.clients c
  WHERE c.id = p_client_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente nao encontrado';
  END IF;

  IF NOT agenda_flow_private.can_manage_clients(v_client.establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar clientes';
  END IF;

  IF p_full_name IS NULL OR char_length(btrim(p_full_name)) < 2
     OR char_length(btrim(p_full_name)) > 120 THEN
    RAISE EXCEPTION 'Nome do cliente invalido';
  END IF;

  v_phone_normalized := agenda_flow_private.normalize_phone(p_phone);

  IF v_phone_normalized IS NULL OR v_phone_normalized !~ '^[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'Telefone invalido: informe DDD e numero ou DDI com +';
  END IF;

  IF p_notes IS NOT NULL AND char_length(p_notes) > 1000 THEN
    RAISE EXCEPTION 'Observacoes do cliente excedem o limite';
  END IF;

  UPDATE public.clients
  SET full_name = btrim(p_full_name),
      phone = btrim(p_phone),
      whatsapp = COALESCE(p_whatsapp, false),
      notes = NULLIF(btrim(COALESCE(p_notes, '')), '')
  WHERE id = p_client_id
  RETURNING * INTO v_client;

  RETURN v_client;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Ja existe um cliente com este telefone neste estabelecimento';
END;
$$;

--------------------------------------------------------------------------------
-- 6. RPCs de consulta de disponibilidade
--------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_booking_services(p_establishment_id uuid)
RETURNS TABLE (
  id uuid,
  name text,
  description text,
  category text,
  duration_minutes integer,
  price_cents integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_read_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para consultar agendamentos';
  END IF;

  RETURN QUERY
  SELECT s.id, s.name, s.description, s.category::text, s.duration_minutes, s.price_cents
  FROM public.establishment_services s
  WHERE s.establishment_id = p_establishment_id
    AND s.is_active = true
    AND EXISTS (
      SELECT 1
      FROM public.establishment_professionals ep
      JOIN public.establishment_members em
        ON em.id = ep.member_id
       AND em.establishment_id = ep.establishment_id
      JOIN public.establishment_professional_services eps
        ON eps.professional_id = ep.id
       AND eps.establishment_id = ep.establishment_id
      WHERE ep.establishment_id = p_establishment_id
        AND ep.accepts_appointments = true
        AND em.is_active = true
        AND eps.service_id = s.id
    )
  ORDER BY s.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_service_professionals(
  p_establishment_id uuid,
  p_service_id uuid
)
RETURNS TABLE (
  professional_id uuid,
  member_id uuid,
  full_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_read_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para consultar agendamentos';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.establishment_services s
    WHERE s.id = p_service_id
      AND s.establishment_id = p_establishment_id
      AND s.is_active = true
  ) THEN
    RAISE EXCEPTION 'Servico indisponivel para este estabelecimento';
  END IF;

  RETURN QUERY
  SELECT ep.id, ep.member_id, p.full_name
  FROM public.establishment_professionals ep
  JOIN public.establishment_members em
    ON em.id = ep.member_id
   AND em.establishment_id = ep.establishment_id
  JOIN public.profiles p ON p.id = em.user_id
  JOIN public.establishment_professional_services eps
    ON eps.professional_id = ep.id
   AND eps.establishment_id = ep.establishment_id
   AND eps.service_id = p_service_id
  WHERE ep.establishment_id = p_establishment_id
    AND ep.accepts_appointments = true
    AND em.is_active = true
  ORDER BY p.full_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_available_slots(
  p_establishment_id uuid,
  p_service_id uuid,
  p_date date,
  p_professional_id uuid DEFAULT NULL,
  p_step_minutes integer DEFAULT 15
)
RETURNS TABLE (
  professional_id uuid,
  member_id uuid,
  professional_name text,
  starts_at timestamptz,
  ends_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_service public.establishment_services%ROWTYPE;
  v_professional record;
  v_window record;
  v_slot timestamptz;
  v_duration interval;
  v_timezone text;
  v_source_date date;
  v_local_start_date date;
  v_emitted timestamptz[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_read_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para consultar agendamentos';
  END IF;

  IF p_date IS NULL THEN
    RAISE EXCEPTION 'Data invalida';
  END IF;

  IF p_step_minutes IS NULL OR p_step_minutes < 5 OR p_step_minutes > 120 THEN
    RAISE EXCEPTION 'Intervalo entre horarios invalido';
  END IF;

  SELECT * INTO v_service
  FROM public.establishment_services s
  WHERE s.id = p_service_id
    AND s.establishment_id = p_establishment_id
    AND s.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Servico indisponivel para este estabelecimento';
  END IF;

  v_duration := v_service.duration_minutes * interval '1 minute';

  SELECT e.timezone INTO v_timezone
  FROM public.establishments e
  WHERE e.id = p_establishment_id;

  IF v_timezone IS NULL THEN
    RAISE EXCEPTION 'Estabelecimento nao encontrado';
  END IF;

  FOR v_professional IN
    SELECT ep.id, ep.member_id, p.full_name
    FROM public.establishment_professionals ep
    JOIN public.establishment_members em
      ON em.id = ep.member_id
     AND em.establishment_id = ep.establishment_id
    JOIN public.profiles p ON p.id = em.user_id
    JOIN public.establishment_professional_services eps
      ON eps.professional_id = ep.id
     AND eps.establishment_id = ep.establishment_id
     AND eps.service_id = p_service_id
    WHERE ep.establishment_id = p_establishment_id
      AND ep.accepts_appointments = true
      AND em.is_active = true
      AND (p_professional_id IS NULL OR ep.id = p_professional_id)
    ORDER BY p.full_name
  LOOP
    v_emitted := ARRAY[]::timestamptz[];

    -- A janela que comecou na vespera pode produzir horarios cujo INICIO ja
    -- pertence a data local solicitada (turno 22:00 -> 02:00/06:00). Por
    -- isso as duas datas sao avaliadas e o filtro final usa a data local do
    -- inicio do horario, nunca a data em que o turno comecou.
    FOR v_source_date IN
      SELECT unnest(ARRAY[p_date - 1, p_date])
    LOOP
      SELECT *
      INTO v_window
      FROM agenda_flow_private.work_window(
        p_establishment_id,
        v_professional.id,
        v_source_date
      );

      CONTINUE WHEN NOT FOUND
        OR v_window.is_day_off = true
        OR v_window.work_start IS NULL
        OR v_window.work_end IS NULL
        OR v_window.work_end <= v_window.work_start;

      v_slot := v_window.work_start;

      WHILE v_slot + v_duration <= v_window.work_end LOOP
        v_local_start_date := (v_slot AT TIME ZONE v_timezone)::date;

        IF v_local_start_date = p_date
           AND NOT (v_slot = ANY(v_emitted))
           AND agenda_flow_private.is_professional_available(
             p_establishment_id,
             v_professional.id,
             v_slot,
             v_slot + v_duration,
             NULL
           ) THEN
          professional_id := v_professional.id;
          member_id := v_professional.member_id;
          professional_name := v_professional.full_name;
          starts_at := v_slot;
          ends_at := v_slot + v_duration;
          v_emitted := array_append(v_emitted, v_slot);
          RETURN NEXT;
        END IF;

        v_slot := v_slot + (p_step_minutes * interval '1 minute');
      END LOOP;
    END LOOP;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_available_professionals(
  p_establishment_id uuid,
  p_service_id uuid,
  p_starts_at timestamptz,
  p_professional_id uuid DEFAULT NULL
)
RETURNS TABLE (
  professional_id uuid,
  member_id uuid,
  full_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_service public.establishment_services%ROWTYPE;
  v_professional record;
  v_ends_at timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_read_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para consultar agendamentos';
  END IF;

  IF p_starts_at IS NULL THEN
    RAISE EXCEPTION 'Horario invalido';
  END IF;

  SELECT * INTO v_service
  FROM public.establishment_services s
  WHERE s.id = p_service_id
    AND s.establishment_id = p_establishment_id
    AND s.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Servico indisponivel para este estabelecimento';
  END IF;

  v_ends_at := p_starts_at + (v_service.duration_minutes * interval '1 minute');

  FOR v_professional IN
    SELECT ep.id, ep.member_id, p.full_name
    FROM public.establishment_professionals ep
    JOIN public.establishment_members em
      ON em.id = ep.member_id
     AND em.establishment_id = ep.establishment_id
    JOIN public.profiles p ON p.id = em.user_id
    JOIN public.establishment_professional_services eps
      ON eps.professional_id = ep.id
     AND eps.establishment_id = ep.establishment_id
     AND eps.service_id = p_service_id
    WHERE ep.establishment_id = p_establishment_id
      AND ep.accepts_appointments = true
      AND em.is_active = true
      AND (p_professional_id IS NULL OR ep.id = p_professional_id)
    ORDER BY p.full_name
  LOOP
    IF agenda_flow_private.is_professional_available(
      p_establishment_id,
      v_professional.id,
      p_starts_at,
      v_ends_at,
      NULL
    ) THEN
      professional_id := v_professional.id;
      member_id := v_professional.member_id;
      full_name := v_professional.full_name;
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$$;

--------------------------------------------------------------------------------
-- 7. RPCs transacionais de agendamento
--------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_appointment(
  p_establishment_id uuid,
  p_client_id uuid,
  p_service_id uuid,
  p_professional_id uuid,
  p_starts_at timestamptz,
  p_origin text DEFAULT 'panel',
  p_notes text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_service public.establishment_services%ROWTYPE;
  v_ends_at timestamptz;
  v_appointment public.appointments%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_manage_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar agendamentos';
  END IF;

  IF p_origin IS NULL OR p_origin NOT IN ('panel', 'whatsapp', 'api') THEN
    RAISE EXCEPTION 'Origem do agendamento invalida';
  END IF;

  IF p_starts_at IS NULL THEN
    RAISE EXCEPTION 'Horario do agendamento invalido';
  END IF;

  -- Reservas novas nunca podem nascer no passado. O relogio e o do banco,
  -- independentemente do fuso/navegador de quem chama a RPC.
  IF p_starts_at <= now() THEN
    RAISE EXCEPTION 'Horario do agendamento ja passou';
  END IF;

  IF p_notes IS NOT NULL AND char_length(p_notes) > 1000 THEN
    RAISE EXCEPTION 'Observacoes do agendamento excedem o limite';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.establishments e
    WHERE e.id = p_establishment_id
      AND e.is_active = true
  ) THEN
    RAISE EXCEPTION 'Estabelecimento inativo';
  END IF;

  SELECT * INTO v_service
  FROM public.establishment_services s
  WHERE s.id = p_service_id
    AND s.establishment_id = p_establishment_id
    AND s.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Servico indisponivel para este estabelecimento';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.clients c
    WHERE c.id = p_client_id
      AND c.establishment_id = p_establishment_id
  ) THEN
    RAISE EXCEPTION 'Cliente nao encontrado neste estabelecimento';
  END IF;

  IF NOT agenda_flow_private.is_professional_eligible(
    p_establishment_id,
    p_professional_id,
    p_service_id,
    true
  ) THEN
    RAISE EXCEPTION 'Profissional indisponivel para este servico';
  END IF;

  v_ends_at := p_starts_at + (v_service.duration_minutes * interval '1 minute');

  IF NOT agenda_flow_private.is_professional_available(
    p_establishment_id,
    p_professional_id,
    p_starts_at,
    v_ends_at,
    NULL
  ) THEN
    RAISE EXCEPTION 'Horario indisponivel para o profissional selecionado';
  END IF;

  INSERT INTO public.appointments (
    establishment_id,
    client_id,
    service_id,
    professional_id,
    starts_at,
    ends_at,
    status,
    origin,
    service_name,
    duration_minutes,
    price_cents,
    notes,
    created_by
  )
  VALUES (
    p_establishment_id,
    p_client_id,
    p_service_id,
    p_professional_id,
    p_starts_at,
    v_ends_at,
    'confirmed',
    p_origin,
    v_service.name,
    v_service.duration_minutes,
    v_service.price_cents,
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    auth.uid()
  )
  RETURNING * INTO v_appointment;

  RETURN v_appointment;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'Horario indisponivel para o profissional selecionado';
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_appointment(
  p_appointment_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_appointment public.appointments%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  -- Bloqueia a linha antes de decidir: dois cancelamentos concorrentes sao
  -- serializados e o segundo observa o estado ja cancelado.
  SELECT * INTO v_appointment
  FROM public.appointments a
  WHERE a.id = p_appointment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento nao encontrado';
  END IF;

  IF NOT agenda_flow_private.can_manage_appointments(v_appointment.establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar agendamentos';
  END IF;

  IF v_appointment.status NOT IN ('scheduled', 'confirmed') THEN
    RAISE EXCEPTION 'Somente agendamentos ativos podem ser cancelados';
  END IF;

  IF p_reason IS NOT NULL AND char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'Motivo do cancelamento excede o limite';
  END IF;

  UPDATE public.appointments
  SET status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = auth.uid(),
      cancellation_reason = NULLIF(btrim(COALESCE(p_reason, '')), '')
  WHERE id = p_appointment_id
    AND status IN ('scheduled', 'confirmed')
  RETURNING * INTO v_appointment;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Somente agendamentos ativos podem ser cancelados';
  END IF;

  RETURN v_appointment;
END;
$$;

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

--------------------------------------------------------------------------------
-- 8. RPC de listagem
--------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_appointments(
  p_establishment_id uuid,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_professional_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  client_id uuid,
  client_name text,
  client_phone text,
  service_id uuid,
  service_name text,
  professional_id uuid,
  professional_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text,
  origin text,
  duration_minutes integer,
  price_cents integer,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_timezone text;
  v_view_all boolean;
  v_scope_professional uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  IF NOT agenda_flow_private.can_read_appointments(p_establishment_id) THEN
    RAISE EXCEPTION 'Sem permissao para consultar agendamentos';
  END IF;

  IF p_from IS NOT NULL AND p_to IS NOT NULL AND p_from > p_to THEN
    RAISE EXCEPTION 'Periodo invalido';
  END IF;

  SELECT e.timezone INTO v_timezone
  FROM public.establishments e
  WHERE e.id = p_establishment_id;

  -- Permissao de leitura ja validada. O cargo define o escopo: frente de
  -- loja (dono/gerente/recepcionista) ve todos; profissional ve os proprios.
  v_view_all := agenda_flow_private.has_front_desk_role(p_establishment_id);

  IF NOT v_view_all THEN
    SELECT ep.id INTO v_scope_professional
    FROM public.establishment_professionals ep
    JOIN public.establishment_members em
      ON em.id = ep.member_id
     AND em.establishment_id = ep.establishment_id
    WHERE ep.establishment_id = p_establishment_id
      AND em.user_id = auth.uid()
      AND em.is_active = true
    LIMIT 1;

    IF v_scope_professional IS NULL THEN
      RAISE EXCEPTION 'Sem permissao para consultar agendamentos';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.client_id,
    c.full_name,
    c.phone,
    a.service_id,
    a.service_name,
    a.professional_id,
    p.full_name,
    a.starts_at,
    a.ends_at,
    a.status,
    a.origin,
    a.duration_minutes,
    a.price_cents,
    a.created_at
  FROM public.appointments a
  JOIN public.clients c
    ON c.id = a.client_id
   AND c.establishment_id = a.establishment_id
  JOIN public.establishment_professionals ep
    ON ep.id = a.professional_id
   AND ep.establishment_id = a.establishment_id
  JOIN public.establishment_members em
    ON em.id = ep.member_id
   AND em.establishment_id = ep.establishment_id
  JOIN public.profiles p ON p.id = em.user_id
  WHERE a.establishment_id = p_establishment_id
    AND (v_view_all OR a.professional_id = v_scope_professional)
    AND (p_from IS NULL OR (a.starts_at AT TIME ZONE v_timezone)::date >= p_from)
    AND (p_to IS NULL OR (a.starts_at AT TIME ZONE v_timezone)::date <= p_to)
    AND (p_professional_id IS NULL OR a.professional_id = p_professional_id)
  ORDER BY a.starts_at, p.full_name;
END;
$$;

--------------------------------------------------------------------------------
-- 9. Privilegios das RPCs
--------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.create_client(uuid, text, text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_client(uuid, text, text, boolean, text) FROM anon;
REVOKE ALL ON FUNCTION public.create_client(uuid, text, text, boolean, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.update_client(uuid, text, text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_client(uuid, text, text, boolean, text) FROM anon;
REVOKE ALL ON FUNCTION public.update_client(uuid, text, text, boolean, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.list_booking_services(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_booking_services(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.list_booking_services(uuid) FROM authenticated;
REVOKE ALL ON FUNCTION public.list_service_professionals(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_service_professionals(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.list_service_professionals(uuid, uuid) FROM authenticated;
REVOKE ALL ON FUNCTION public.list_available_slots(uuid, uuid, date, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_available_slots(uuid, uuid, date, uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.list_available_slots(uuid, uuid, date, uuid, integer) FROM authenticated;
REVOKE ALL ON FUNCTION public.list_available_professionals(uuid, uuid, timestamptz, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_available_professionals(uuid, uuid, timestamptz, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.list_available_professionals(uuid, uuid, timestamptz, uuid) FROM authenticated;
REVOKE ALL ON FUNCTION public.create_appointment(uuid, uuid, uuid, uuid, timestamptz, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_appointment(uuid, uuid, uuid, uuid, timestamptz, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.create_appointment(uuid, uuid, uuid, uuid, timestamptz, text, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.cancel_appointment(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_appointment(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.cancel_appointment(uuid, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.reschedule_appointment(uuid, timestamptz, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reschedule_appointment(uuid, timestamptz, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.reschedule_appointment(uuid, timestamptz, uuid) FROM authenticated;
REVOKE ALL ON FUNCTION public.list_appointments(uuid, date, date, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_appointments(uuid, date, date, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.list_appointments(uuid, date, date, uuid) FROM authenticated;

GRANT EXECUTE ON FUNCTION public.create_client(uuid, text, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_client(uuid, text, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_booking_services(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_service_professionals(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_available_slots(uuid, uuid, date, uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_available_professionals(uuid, uuid, timestamptz, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_appointment(uuid, uuid, uuid, uuid, timestamptz, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_appointment(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reschedule_appointment(uuid, timestamptz, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_appointments(uuid, date, date, uuid) TO authenticated;

COMMENT ON TABLE public.clients IS
  'Clientes do estabelecimento; telefone normalizado e unico por tenant.';
COMMENT ON TABLE public.appointments IS
  'Agendamentos com snapshot de servico e protecao contra sobreposicao por profissional.';
COMMENT ON COLUMN public.appointments.status IS
  'scheduled/confirmed ocupam o horario; cancelled/completed/no_show preservam o historico.';
COMMENT ON COLUMN public.appointments.origin IS
  'Canal de criacao: panel, whatsapp (futuro) ou api (backend confiavel).';
