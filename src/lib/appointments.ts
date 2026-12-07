import { supabase } from './supabase'

/**
 * Etapa 5 da agenda web — leitura diária dos atendimentos.
 *
 * Nesta etapa a agenda é SOMENTE de consulta: a listagem usa a RPC
 * `list_appointments` (migration 00012), que aplica a RLS, o escopo por cargo
 * (frente de loja vê tudo; profissional vê apenas os próprios atendimentos) e
 * a data no fuso do estabelecimento. Criação, reagendamento e cancelamento
 * continuam fora desta tela.
 */

export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'no_show'

/** Linha retornada por `list_appointments` (snapshot do atendimento). */
export interface AgendaAppointment {
  id: string
  client_id: string
  client_name: string
  client_phone: string
  service_id: string
  service_name: string
  professional_id: string
  professional_name: string
  starts_at: string
  ends_at: string
  status: AppointmentStatus | string
  origin: string
  duration_minutes: number
  price_cents: number
  created_at: string
}

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: 'Agendado',
  confirmed: 'Confirmado',
  completed: 'Concluído',
  cancelled: 'Cancelado',
  no_show: 'Não compareceu',
}

export function appointmentStatusLabel(status: string): string {
  return APPOINTMENT_STATUS_LABELS[status as AppointmentStatus] ?? status
}

/** Situações que ainda ocupam o horário do profissional. */
export function isActiveAppointmentStatus(status: string): boolean {
  return status === 'scheduled' || status === 'confirmed'
}

export interface ListAgendaAppointmentsInput {
  /** Data local do estabelecimento (YYYY-MM-DD), inclusiva. */
  from: string
  /** Data local do estabelecimento (YYYY-MM-DD), inclusiva. */
  to: string
  professionalId?: string | null
}

/**
 * Lista os atendimentos do período. O filtro por profissional é opcional; a
 * RPC continua limitando o resultado ao escopo autorizado do usuário.
 */
export async function listAgendaAppointments(
  establishmentId: string,
  input: ListAgendaAppointmentsInput,
): Promise<AgendaAppointment[]> {
  const { data, error } = await supabase.rpc('list_appointments', {
    p_establishment_id: establishmentId,
    p_from: input.from,
    p_to: input.to,
    p_professional_id: input.professionalId ?? null,
  })

  if (error) throw error

  return (data ?? []) as unknown as AgendaAppointment[]
}

interface SupabaseErrorLike {
  code?: string | null
  message?: string | null
}

/**
 * A agenda depende da migration 00012. Quando ela ainda não foi aplicada no
 * ambiente, o PostgREST responde com erro de função/tabela inexistente. Esse
 * caso recebe uma mensagem honesta em vez de um erro genérico.
 */
export function isAgendaUnavailableError(error: unknown): boolean {
  const candidate = error as SupabaseErrorLike | null
  if (!candidate) return false

  if (
    candidate.code === 'PGRST202' ||
    candidate.code === '42883' ||
    candidate.code === '42P01' ||
    candidate.code === 'PGRST205'
  ) {
    return true
  }

  const message = candidate.message ?? ''
  return (
    /could not find the function .*list_appointments/i.test(message) ||
    /function .*list_appointments.* does not exist/i.test(message) ||
    /could not find the table 'public\.appointments'/i.test(message) ||
    /relation "public\.appointments" does not exist/i.test(message)
  )
}

/**
 * A RPC recusa quem não tem permissão de leitura de agendamentos. O retry não
 * resolve esse caso; a tela deve explicar a restrição do vínculo.
 */
export function isAgendaPermissionError(error: unknown): boolean {
  const candidate = error as SupabaseErrorLike | null
  if (!candidate) return false

  if (candidate.code === '42501') return true

  const message = candidate.message ?? ''
  return (
    /sem permissao para consultar agendamentos/i.test(message) ||
    /permission denied/i.test(message)
  )
}

/** Data local do navegador (usada apenas quando o relógio do servidor falha). */
export function todayLocalDate(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/**
 * Soma dias a uma data 'YYYY-MM-DD' usando UTC ao meio-dia, sem depender do
 * fuso do navegador nem sofrer deslocamento na virada do dia.
 */
export function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number)
  const shifted = new Date(Date.UTC(year, (month ?? 1) - 1, (day ?? 1) + days))
  return shifted.toISOString().slice(0, 10)
}

/** Rótulo longo do dia selecionado, sem deslocamento de fuso. */
export function formatAgendaDate(date: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: 'UTC' }).format(
      new Date(`${date}T12:00:00Z`),
    )
  } catch {
    return date
  }
}

/**
 * Horário do atendimento no fuso IANA do estabelecimento. Sem fuso válido,
 * usa o fuso do navegador (apenas apresentação).
 */
export function formatAppointmentTime(
  instant: string,
  timeZone?: string | null,
): string {
  const date = new Date(instant)

  try {
    return new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      ...(timeZone ? { timeZone } : {}),
    }).format(date)
  } catch {
    return new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date)
  }
}

/** Intervalo 'HH:MM–HH:MM' do atendimento. */
export function formatAppointmentRange(
  startsAt: string,
  endsAt: string,
  timeZone?: string | null,
): string {
  return `${formatAppointmentTime(startsAt, timeZone)}–${formatAppointmentTime(endsAt, timeZone)}`
}

/* --------------------------------------------------------------------------
 * Criação manual de atendimento (Etapa 5)
 *
 * O fluxo usa as RPCs transacionais da migration 00012: o catálogo de
 * serviços agendáveis, os profissionais elegíveis, os horários livres
 * calculados pelo banco (escala, intervalo, ausências e conflitos) e a
 * criação do agendamento. Nada aqui reagenda ou cancela.
 * ------------------------------------------------------------------------ */

export interface BookingService {
  id: string
  name: string
  description: string | null
  category: string
  duration_minutes: number
  price_cents: number
}

export interface ServiceProfessional {
  professional_id: string
  member_id: string
  full_name: string
}

export interface AvailableSlot {
  professional_id: string
  member_id: string
  professional_name: string
  starts_at: string
  ends_at: string
}

/** Serviços ativos que possuem ao menos um profissional habilitado. */
export async function listBookingServices(
  establishmentId: string,
): Promise<BookingService[]> {
  const { data, error } = await supabase.rpc('list_booking_services', {
    p_establishment_id: establishmentId,
  })

  if (error) throw error

  return (data ?? []) as unknown as BookingService[]
}

/** Profissionais habilitados que executam o serviço. */
export async function listServiceProfessionals(
  establishmentId: string,
  serviceId: string,
): Promise<ServiceProfessional[]> {
  const { data, error } = await supabase.rpc('list_service_professionals', {
    p_establishment_id: establishmentId,
    p_service_id: serviceId,
  })

  if (error) throw error

  return (data ?? []) as unknown as ServiceProfessional[]
}

/** Horários livres do dia, calculados pelo banco no fuso do estabelecimento. */
export async function listAvailableSlots(
  establishmentId: string,
  input: { serviceId: string; date: string; professionalId?: string | null },
): Promise<AvailableSlot[]> {
  const { data, error } = await supabase.rpc('list_available_slots', {
    p_establishment_id: establishmentId,
    p_service_id: input.serviceId,
    p_date: input.date,
    p_professional_id: input.professionalId ?? null,
  })

  if (error) throw error

  return (data ?? []) as unknown as AvailableSlot[]
}

export interface CreateAppointmentInput {
  clientId: string
  serviceId: string
  professionalId: string
  startsAt: string
  notes?: string | null
}

/**
 * Cria o atendimento no painel. O banco valida serviço ativo, cliente do
 * tenant, elegibilidade do profissional, horário livre e relógio do servidor.
 */
export async function createAppointment(
  establishmentId: string,
  input: CreateAppointmentInput,
): Promise<{ id: string }> {
  const { data, error } = await supabase.rpc('create_appointment', {
    p_establishment_id: establishmentId,
    p_client_id: input.clientId,
    p_service_id: input.serviceId,
    p_professional_id: input.professionalId,
    p_starts_at: input.startsAt,
    p_origin: 'panel',
    p_notes: input.notes?.trim() || null,
  })

  if (error) throw error

  return data as unknown as { id: string }
}

/** Identificador estável de um horário (profissional + instante). */
export function slotKey(slot: AvailableSlot): string {
  return `${slot.professional_id}:${slot.starts_at}`
}

/** Data local (YYYY-MM-DD) de um instante no fuso informado. */
export function localDateFromInstant(instant: string, timeZone?: string | null): string {
  const date = new Date(instant)
  if (Number.isNaN(date.getTime())) return todayLocalDate()

  const fallback = () => {
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
  }

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      ...(timeZone ? { timeZone } : {}),
    }).formatToParts(date)
    const value = (type: string) => parts.find((part) => part.type === type)?.value
    const year = value('year')
    const month = value('month')
    const day = value('day')

    return year && month && day ? `${year}-${month}-${day}` : fallback()
  } catch {
    return fallback()
  }
}

/**
 * Cancela um atendimento ativo. O banco exige permissão de escrita, bloqueia
 * a linha e preserva o histórico (status cancelled + motivo + autor).
 */
export async function cancelAppointment(
  appointmentId: string,
  reason?: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('cancel_appointment', {
    p_appointment_id: appointmentId,
    p_reason: reason?.trim() || null,
  })

  if (error) throw error
}

/**
 * Move um atendimento ativo para outro horário (e, opcionalmente, outro
 * profissional). O serviço e a duração originais são preservados pelo banco,
 * que revalida elegibilidade, disponibilidade e conflito.
 */
export async function rescheduleAppointment(
  appointmentId: string,
  startsAt: string,
  professionalId?: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('reschedule_appointment', {
    p_appointment_id: appointmentId,
    p_starts_at: startsAt,
    p_professional_id: professionalId ?? null,
  })

  if (error) throw error
}

/**
 * Ordena por horário e remove o que já passou quando o relógio do servidor
 * está disponível. A validação definitiva continua no banco.
 */
export function orderAvailableSlots(
  slots: AvailableSlot[],
  nowAt: string | null | undefined,
): AvailableSlot[] {
  const now = nowAt ? Date.parse(nowAt) : Number.NaN

  return [...slots]
    .filter((slot) => {
      if (Number.isNaN(now)) return true
      const start = Date.parse(slot.starts_at)
      return Number.isNaN(start) || start > now
    })
    .sort((a, b) => {
      const byTime = Date.parse(a.starts_at) - Date.parse(b.starts_at)
      return byTime !== 0 ? byTime : a.professional_name.localeCompare(b.professional_name, 'pt-BR')
    })
}

