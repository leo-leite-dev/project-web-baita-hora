import { describe, expect, it, vi } from 'vitest'

const supabaseMock = vi.hoisted(() => ({ rpc: vi.fn() }))

// O módulo de agenda importa o cliente Supabase; os testes exercitam as
// funções puras e a chamada da RPC com um cliente fictício, sem credenciais.
vi.mock('../supabase', () => ({ supabase: { rpc: supabaseMock.rpc } }))

import {
  appointmentStatusLabel,
  cancelAppointment,
  createAppointment,
  formatAgendaDate,
  formatAppointmentRange,
  formatAppointmentTime,
  isActiveAppointmentStatus,
  isAgendaPermissionError,
  isAgendaUnavailableError,
  listAgendaAppointments,
  listAvailableSlots,
  listBookingServices,
  listServiceProfessionals,
  localDateFromInstant,
  orderAvailableSlots,
  rescheduleAppointment,
  shiftDate,
  slotKey,
  type AvailableSlot,
} from '../appointments'

describe('shiftDate', () => {
  it('soma e subtrai dias sem depender do fuso do navegador', () => {
    expect(shiftDate('2026-03-02', 1)).toBe('2026-03-03')
    expect(shiftDate('2026-03-02', -1)).toBe('2026-03-01')
  })

  it('atravessa mês, ano e ano bissexto', () => {
    expect(shiftDate('2026-03-01', -1)).toBe('2026-02-28')
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDate('2024-02-28', 1)).toBe('2024-02-29')
  })
})

describe('formatAgendaDate', () => {
  it('formata a data por extenso em pt-BR', () => {
    expect(formatAgendaDate('2026-03-02')).toContain('2 de março de 2026')
  })
})

describe('formatAppointmentTime', () => {
  it('converte o instante para o fuso IANA do estabelecimento', () => {
    expect(formatAppointmentTime('2026-03-02T12:00:00Z', 'America/Sao_Paulo')).toBe('09:00')
    expect(formatAppointmentTime('2026-03-02T12:00:00Z', 'UTC')).toBe('12:00')
  })

  it('usa o fuso do navegador quando o fuso informado é inválido', () => {
    expect(formatAppointmentTime('2026-03-02T12:00:00Z', 'Fuso/Invalido')).toMatch(/^\d{2}:\d{2}$/)
  })

  it('monta o intervalo do atendimento', () => {
    expect(
      formatAppointmentRange('2026-03-02T12:00:00Z', '2026-03-02T12:30:00Z', 'UTC'),
    ).toBe('12:00–12:30')
  })
})

describe('status do atendimento', () => {
  it('traduz os status conhecidos e preserva os desconhecidos', () => {
    expect(appointmentStatusLabel('scheduled')).toBe('Agendado')
    expect(appointmentStatusLabel('no_show')).toBe('Não compareceu')
    expect(appointmentStatusLabel('desconhecido')).toBe('desconhecido')
  })

  it('considera apenas scheduled/confirmed como ativos', () => {
    expect(isActiveAppointmentStatus('scheduled')).toBe(true)
    expect(isActiveAppointmentStatus('confirmed')).toBe(true)
    expect(isActiveAppointmentStatus('cancelled')).toBe(false)
    expect(isActiveAppointmentStatus('completed')).toBe(false)
    expect(isActiveAppointmentStatus('no_show')).toBe(false)
  })
})

describe('isAgendaUnavailableError', () => {  it('reconhece função/tabela ausente (migration pendente)', () => {
    expect(isAgendaUnavailableError({ code: 'PGRST202', message: '' })).toBe(true)
    expect(isAgendaUnavailableError({ code: '42883', message: '' })).toBe(true)
    expect(
      isAgendaUnavailableError({
        message: "Could not find the function public.list_appointments(...) in the schema cache",
      }),
    ).toBe(true)
    expect(
      isAgendaUnavailableError({
        message: 'relation "public.appointments" does not exist',
      }),
    ).toBe(true)
  })

  it('não trata erros de permissão ou falhas genéricas como indisponibilidade', () => {
    expect(isAgendaUnavailableError({ code: '42501', message: 'permission denied' })).toBe(false)
    expect(isAgendaUnavailableError(new Error('falha de rede'))).toBe(false)
    expect(isAgendaUnavailableError(null)).toBe(false)
  })
})

describe('isAgendaPermissionError', () => {
  it('reconhece a recusa de permissão da RPC', () => {
    expect(isAgendaPermissionError({ code: '42501', message: '' })).toBe(true)
    expect(
      isAgendaPermissionError({ message: 'Sem permissao para consultar agendamentos' }),
    ).toBe(true)
  })

  it('não confunde indisponibilidade ou falha genérica com permissão', () => {
    expect(isAgendaPermissionError({ code: 'PGRST202', message: '' })).toBe(false)
    expect(isAgendaPermissionError(new Error('falha de rede'))).toBe(false)
    expect(isAgendaPermissionError(null)).toBe(false)
  })
})

describe('listAgendaAppointments', () => {
  it('envia estabelecimento, período e filtro para a RPC de listagem', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null })

    await listAgendaAppointments('est-1', {
      from: '2026-03-02',
      to: '2026-03-02',
      professionalId: 'pro-1',
    })

    expect(supabaseMock.rpc).toHaveBeenCalledWith('list_appointments', {
      p_establishment_id: 'est-1',
      p_from: '2026-03-02',
      p_to: '2026-03-02',
      p_professional_id: 'pro-1',
    })
  })

  it('envia null quando não há filtro por profissional', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null })

    await listAgendaAppointments('est-1', { from: '2026-03-02', to: '2026-03-02' })

    expect(supabaseMock.rpc).toHaveBeenCalledWith(
      'list_appointments',
      expect.objectContaining({ p_professional_id: null }),
    )
  })

  it('propaga o erro da RPC', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: null, error: new Error('falha') })

    await expect(
      listAgendaAppointments('est-1', { from: '2026-03-02', to: '2026-03-02' }),
    ).rejects.toThrow('falha')
  })
})

function slotFixture(overrides: Partial<AvailableSlot> = {}): AvailableSlot {
  return {
    professional_id: 'pro-1',
    member_id: 'mem-1',
    professional_name: 'Carlos Silva',
    starts_at: '2026-03-02T13:00:00Z',
    ends_at: '2026-03-02T13:30:00Z',
    ...overrides,
  }
}

describe('orderAvailableSlots', () => {
  it('ordena por horário e desempata pelo nome do profissional', () => {
    const ordered = orderAvailableSlots(
      [
        slotFixture({ starts_at: '2026-03-02T14:00:00Z', professional_name: 'Bruno' }),
        slotFixture({ starts_at: '2026-03-02T13:00:00Z', professional_name: 'Zélia' }),
        slotFixture({ starts_at: '2026-03-02T13:00:00Z', professional_name: 'Ana' }),
      ],
      null,
    )

    expect(ordered.map((slot) => `${slot.starts_at}-${slot.professional_name}`)).toEqual([
      '2026-03-02T13:00:00Z-Ana',
      '2026-03-02T13:00:00Z-Zélia',
      '2026-03-02T14:00:00Z-Bruno',
    ])
  })

  it('remove horários que já passaram quando o relógio do servidor existe', () => {
    const ordered = orderAvailableSlots(
      [
        slotFixture({ starts_at: '2026-03-02T12:00:00Z' }),
        slotFixture({ starts_at: '2026-03-02T13:00:00Z' }),
      ],
      '2026-03-02T12:15:00Z',
    )

    expect(ordered).toHaveLength(1)
    expect(ordered[0].starts_at).toBe('2026-03-02T13:00:00Z')
  })

  it('mantém todos os horários quando o relógio não está disponível', () => {
    expect(orderAvailableSlots([slotFixture()], null)).toHaveLength(1)
    expect(orderAvailableSlots([slotFixture()], 'instante-invalido')).toHaveLength(1)
  })
})

describe('slotKey', () => {
  it('identifica o horário pelo profissional e instante', () => {
    expect(slotKey(slotFixture())).toBe('pro-1:2026-03-02T13:00:00Z')
  })
})

describe('localDateFromInstant', () => {
  it('usa a data local do fuso do estabelecimento', () => {
    expect(localDateFromInstant('2026-03-02T02:00:00Z', 'America/Sao_Paulo')).toBe('2026-03-01')
    expect(localDateFromInstant('2026-03-02T12:00:00Z', 'America/Sao_Paulo')).toBe('2026-03-02')
    expect(localDateFromInstant('2026-03-02T12:00:00Z', 'UTC')).toBe('2026-03-02')
  })

  it('não quebra com instante ou fuso inválido', () => {
    expect(localDateFromInstant('instante-invalido')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(localDateFromInstant('2026-03-02T12:00:00Z', 'Fuso/Invalido')).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    )
  })
})

describe('cancelAppointment e rescheduleAppointment', () => {
  it('cancela com motivo aparado', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: {}, error: null })

    await cancelAppointment('appt-1', '  cliente desmarcou  ')

    expect(supabaseMock.rpc).toHaveBeenCalledWith('cancel_appointment', {
      p_appointment_id: 'appt-1',
      p_reason: 'cliente desmarcou',
    })
  })

  it('cancela sem motivo enviando null', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: {}, error: null })

    await cancelAppointment('appt-1', '   ')

    expect(supabaseMock.rpc).toHaveBeenCalledWith('cancel_appointment', {
      p_appointment_id: 'appt-1',
      p_reason: null,
    })
  })

  it('reagenda para um novo horário e profissional', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: {}, error: null })

    await rescheduleAppointment('appt-1', '2026-03-03T13:00:00Z', 'pro-2')

    expect(supabaseMock.rpc).toHaveBeenCalledWith('reschedule_appointment', {
      p_appointment_id: 'appt-1',
      p_starts_at: '2026-03-03T13:00:00Z',
      p_professional_id: 'pro-2',
    })
  })

  it('reagenda mantendo o profissional atual quando não informado', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: {}, error: null })

    await rescheduleAppointment('appt-1', '2026-03-03T13:00:00Z')

    expect(supabaseMock.rpc).toHaveBeenCalledWith('reschedule_appointment', {
      p_appointment_id: 'appt-1',
      p_starts_at: '2026-03-03T13:00:00Z',
      p_professional_id: null,
    })
  })

  it('propaga erros do cancelamento e do reagendamento', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({ data: null, error: new Error('Sem permissao') })

    await expect(cancelAppointment('appt-1')).rejects.toThrow('Sem permissao')

    supabaseMock.rpc.mockResolvedValueOnce({
      data: null,
      error: new Error('Horario indisponivel para o profissional selecionado'),
    })

    await expect(
      rescheduleAppointment('appt-1', '2026-03-03T13:00:00Z'),
    ).rejects.toThrow('Horario indisponivel')
  })
})

describe('RPCs de criação manual de atendimento', () => {
  it('lista serviços agendáveis', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null })

    await listBookingServices('est-1')

    expect(supabaseMock.rpc).toHaveBeenCalledWith('list_booking_services', {
      p_establishment_id: 'est-1',
    })
  })

  it('lista profissionais do serviço', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null })

    await listServiceProfessionals('est-1', 'svc-1')

    expect(supabaseMock.rpc).toHaveBeenCalledWith('list_service_professionals', {
      p_establishment_id: 'est-1',
      p_service_id: 'svc-1',
    })
  })

  it('lista horários livres com filtro opcional por profissional', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null })

    await listAvailableSlots('est-1', {
      serviceId: 'svc-1',
      date: '2026-03-02',
      professionalId: 'pro-1',
    })

    expect(supabaseMock.rpc).toHaveBeenCalledWith('list_available_slots', {
      p_establishment_id: 'est-1',
      p_service_id: 'svc-1',
      p_date: '2026-03-02',
      p_professional_id: 'pro-1',
    })
  })

  it('cria o atendimento no painel com observação normalizada', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: { id: 'appt-new' }, error: null })

    await createAppointment('est-1', {
      clientId: 'client-1',
      serviceId: 'svc-1',
      professionalId: 'pro-1',
      startsAt: '2026-03-02T13:00:00Z',
      notes: '  cliente prefere tesoura  ',
    })

    expect(supabaseMock.rpc).toHaveBeenCalledWith('create_appointment', {
      p_establishment_id: 'est-1',
      p_client_id: 'client-1',
      p_service_id: 'svc-1',
      p_professional_id: 'pro-1',
      p_starts_at: '2026-03-02T13:00:00Z',
      p_origin: 'panel',
      p_notes: 'cliente prefere tesoura',
    })
  })

  it('envia observação nula quando vazia e propaga erro da RPC', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({ data: { id: 'appt-new' }, error: null })

    await createAppointment('est-1', {
      clientId: 'client-1',
      serviceId: 'svc-1',
      professionalId: 'pro-1',
      startsAt: '2026-03-02T13:00:00Z',
      notes: '   ',
    })

    expect(supabaseMock.rpc).toHaveBeenLastCalledWith(
      'create_appointment',
      expect.objectContaining({ p_notes: null }),
    )

    supabaseMock.rpc.mockResolvedValueOnce({
      data: null,
      error: new Error('Horario indisponivel para o profissional selecionado'),
    })

    await expect(
      createAppointment('est-1', {
        clientId: 'client-1',
        serviceId: 'svc-1',
        professionalId: 'pro-1',
        startsAt: '2026-03-02T13:00:00Z',
      }),
    ).rejects.toThrow('Horario indisponivel')
  })
})
