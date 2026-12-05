-- Migration: habilitacao automatica do profissional ao aceitar convite
--
-- Um convite aceito com cargo "professional" passa a criar, na mesma
-- transacao, o vinculo em public.establishment_professionals. A criacao e
-- idempotente (ON CONFLICT DO NOTHING) e NAO altera registros existentes:
-- uma habilitacao pausada manualmente continua pausada.
--
-- Regras preservadas:
--   * apenas o cargo "professional" recebe habilitacao automatica;
--   * owner, manager e receptionist continuam exigindo habilitacao manual;
--   * nenhum servico e associado automaticamente;
--   * o tenant vem do convite e a FK composta impede mistura entre empresas;
--   * a aceitacao continua transacional e recusa convites ja usados.
--
-- A migration tambem regulariza, uma unica vez, membros ATIVOS com cargo
-- "professional" que foram aceitos antes desta regra e ainda nao possuem
-- registro de profissional. Membros inativos e registros existentes
-- (inclusive pausados) nao sao alterados.

--------------------------------------------------------------------------------
-- 1. Aceite do convite cria a habilitacao profissional
--------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_establishment_invitation(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_invitation public.establishment_invitations%ROWTYPE;
  v_user_email text;
  v_user_email_confirmed_at timestamptz;
  v_user_phone text;
  v_user_phone_confirmed_at timestamptz;
  v_member_id uuid;
  v_is_owner boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao requerida';
  END IF;

  SELECT email, email_confirmed_at, phone, phone_confirmed_at
    INTO v_user_email, v_user_email_confirmed_at, v_user_phone, v_user_phone_confirmed_at
  FROM auth.users
  WHERE id = auth.uid();

  SELECT * INTO v_invitation
  FROM public.establishment_invitations
  WHERE token_hash = encode(digest(p_token, 'sha256'), 'hex')
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Convite invalido, expirado ou ja utilizado';
  END IF;

  IF v_invitation.accepted_at IS NOT NULL
     OR v_invitation.cancelled_at IS NOT NULL
     OR v_invitation.expires_at <= now() THEN
    RAISE EXCEPTION 'Convite invalido, expirado ou ja utilizado';
  END IF;

  IF v_invitation.email IS NOT NULL THEN
    IF lower(v_invitation.email) != lower(v_user_email) THEN
      RAISE EXCEPTION 'E-mail do convite nao corresponde a conta autenticada';
    END IF;
    IF v_user_email_confirmed_at IS NULL THEN
      RAISE EXCEPTION 'E-mail ainda nao foi confirmado';
    END IF;
  END IF;

  IF v_invitation.phone IS NOT NULL THEN
    IF v_invitation.phone != public.normalize_phone(v_user_phone) THEN
      RAISE EXCEPTION 'Telefone do convite nao corresponde a conta autenticada';
    END IF;
    IF v_user_phone_confirmed_at IS NULL THEN
      RAISE EXCEPTION 'Telefone ainda nao foi confirmado';
    END IF;
  END IF;

  PERFORM agenda_flow_private.validate_team_grants(
    v_invitation.establishment_id,
    v_invitation.role,
    v_invitation.permissions,
    v_invitation.invited_by
  );

  IF EXISTS (
    SELECT 1 FROM public.establishment_members
    WHERE establishment_id = v_invitation.establishment_id
      AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Voce ja pertence a este estabelecimento; o vinculo e o cargo atuais foram preservados';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.establishments
    WHERE id = v_invitation.establishment_id
      AND owner_id = auth.uid()
  ) INTO v_is_owner;

  IF v_is_owner THEN
    RAISE EXCEPTION 'Voce e o proprietario deste estabelecimento; o convite foi recusado e seus privilegios foram preservados';
  END IF;

  INSERT INTO public.establishment_members (establishment_id, user_id, role)
  VALUES (v_invitation.establishment_id, auth.uid(), v_invitation.role)
  RETURNING id INTO v_member_id;

  IF v_invitation.permissions IS NOT NULL AND array_length(v_invitation.permissions, 1) > 0 THEN
    INSERT INTO public.member_permissions (member_id, permission_key, granted_by)
    SELECT v_member_id, unnest(v_invitation.permissions), v_invitation.invited_by
    ON CONFLICT (member_id, permission_key) DO NOTHING;
  END IF;

  IF v_invitation.role = 'professional' THEN
    INSERT INTO public.establishment_professionals (establishment_id, member_id)
    VALUES (v_invitation.establishment_id, v_member_id)
    ON CONFLICT (member_id) DO NOTHING;
  END IF;

  UPDATE public.establishment_invitations
  SET accepted_at = now()
  WHERE id = v_invitation.id;

  RETURN v_member_id;
END;
$$;

--------------------------------------------------------------------------------
-- 2. Regularizacao one-time de profissionais ativos ja aceitos
--------------------------------------------------------------------------------
-- A clausula ON CONFLICT preserva qualquer registro existente, inclusive
-- accepts_appointments = false. Portanto a regularizacao nunca reativa uma
-- pausa manual; apenas cria o registro ausente para membros ativos.
INSERT INTO public.establishment_professionals (establishment_id, member_id)
SELECT em.establishment_id, em.id
FROM public.establishment_members em
WHERE em.role = 'professional'
  AND em.is_active = true
ON CONFLICT (member_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
