import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { RescheduleAppointmentModal } from '../RescheduleAppointmentModal'
import type { AgendaAppointment, AvailableSlot } from '../../../lib/appointments'
import type { EstablishmentProfessional } from '../../../lib/professionals'

const appointmentsMock = vi.hoisted(() => ({
  listAvailableSlots: vi.fn(),
  rescheduleAppointment: vi.fn(),
}))

const professionalsMock = vi.hoisted(() => ({
  listEstablishmentProfessionals: vi.fn(),
}))

vi.mock('../../../lib/appointments', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listAvailableSlots: appointmentsMock.listAvailableSlots,
  rescheduleAppointment: appointmentsMock.rescheduleAppointment,
}))

vi.mock('../../../lib/professionals', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listEstablishmentProfessionals: professionalsMock.listEstablishmentProfessionals,
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {},
}))

function appointmentFixture(overrides: Partial<AgendaAppointment> = {}): AgendaAppointment {
  return {
    id: 'appt-1',
    client_id: 'client-1',
    client_name: 'Maria Souza',
    client_phone: '+5511999990000',
    service_id: 'svc-1',
    service_name: 'Corte Feminino',
    professional_id: 'pro-1',
    professional_name: 'Carlos Silva',
    starts_at: '2026-03-02T12:00:00Z',
    ends_at: '2026-03-02T12:30:00Z',
    status: 'confirmed',
    origin: 'panel',
    duration_minutes: 30,
    price_cents: 5000,
    created_at: '2026-02-20T10:00:00Z',
    ...overrides,
  }
}

function professionalFixture(
  overrides: Partial<EstablishmentProfessional> = {},
): EstablishmentProfessional {
  return {
    id: 'pro-1',
    member_id: 'mem-1',
    user_id: 'user-2',
    role: 'professional',
    is_active: true,
    accepts_appointments: true,
    created_at: '2026-02-01T10:00:00Z',
    full_name: 'Carlos Silva',
    avatar_url: null,
    services: [{ id: 'svc-1', name: 'Corte Feminino', category: 'cabelo', is_active: true }],
    ...overrides,
  }
}

function slotFixture(overrides: Partial<AvailableSlot> = {}): AvailableSlot {
  return {
    professional_id: 'pro-1',
    member_id: 'mem-1',
    professional_name: 'Carlos Silva',
    starts_at: '2026-03-03T13:00:00Z',
    ends_at: '2026-03-03T13:30:00Z',
    ...overrides,
  }
}

function renderModal(
  overrides: Partial<Parameters<typeof RescheduleAppointmentModal>[0]> = {},
) {
  const onClose = vi.fn()
  const onRescheduled = vi.fn()

  render(
    <RescheduleAppointmentModal
      appointment={appointmentFixture()}
      establishmentId="est-1"
      timezone="America/Sao_Paulo"
      nowAt={null}
      onClose={onClose}
      onRescheduled={onRescheduled}
      {...overrides}
    />,
  )

  return { onClose, onRescheduled }
}

describe('RescheduleAppointmentModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    appointmentsMock.listAvailableSlots.mockResolvedValue([slotFixture()])
    appointmentsMock.rescheduleAppointment.mockResolvedValue(undefined)
    professionalsMock.listEstablishmentProfessionals.mockResolvedValue([professionalFixture()])
  })

  it('carrega horários do dia do atendimento e reagenda no horário escolhido', async () => {
    const { onRescheduled } = renderModal()

    expect(await screen.findByText(/Maria Souza/)).toBeInTheDocument()

    await waitFor(() => {
      expect(appointmentsMock.listAvailableSlots).toHaveBeenCalledWith('est-1', {
        serviceId: 'svc-1',
        date: '2026-03-02',
        professionalId: 'pro-1',
      })
    })

    fireEvent.click(await screen.findByRole('button', { name: /10:00/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar reagendamento' }))

    await waitFor(() => {
      expect(appointmentsMock.rescheduleAppointment).toHaveBeenCalledWith(
        'appt-1',
        '2026-03-03T13:00:00Z',
        'pro-1',
      )
    })
    expect(onRescheduled).toHaveBeenCalledWith('Atendimento reagendado.')
  })

  it('recarrega os horários ao trocar a data', async () => {
    renderModal()

    await waitFor(() => expect(appointmentsMock.listAvailableSlots).toHaveBeenCalledTimes(1))

    fireEvent.change(screen.getByLabelText('Nova data'), {
      target: { value: '2026-03-04' },
    })

    await waitFor(() => {
      expect(appointmentsMock.listAvailableSlots).toHaveBeenLastCalledWith('est-1', {
        serviceId: 'svc-1',
        date: '2026-03-04',
        professionalId: 'pro-1',
      })
    })
  })

  it('lista apenas profissionais associados ao serviço, mantendo o atual', async () => {
    professionalsMock.listEstablishmentProfessionals.mockResolvedValue([
      professionalFixture(),
      professionalFixture({
        id: 'pro-2',
        member_id: 'mem-2',
        full_name: 'Ana Paula',
        services: [{ id: 'svc-2', name: 'Barba', category: 'barba', is_active: true }],
      }),
    ])

    renderModal()

    const select = screen.getByLabelText('Profissional')
    expect(await screen.findByRole('option', { name: 'Carlos Silva' })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('option', { name: 'Ana Paula' })).not.toBeInTheDocument()
    })
    expect(select).toHaveValue('pro-1')
  })

  it('mostra o erro do banco ao reagendar', async () => {
    appointmentsMock.rescheduleAppointment.mockRejectedValue(
      new Error('Horario indisponivel para o profissional selecionado'),
    )

    const { onRescheduled } = renderModal()

    fireEvent.click(await screen.findByRole('button', { name: /10:00/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar reagendamento' }))

    expect(
      await screen.findByText('Horario indisponivel para o profissional selecionado'),
    ).toBeInTheDocument()
    expect(onRescheduled).not.toHaveBeenCalled()
  })

  it('explica quando o serviço do atendimento está inativo', async () => {
    appointmentsMock.listAvailableSlots.mockRejectedValue(
      new Error('Servico indisponivel para este estabelecimento'),
    )

    renderModal()

    expect(
      await screen.findByText(/serviço deste atendimento está inativo/i),
    ).toBeInTheDocument()
  })

  it('mantém a confirmação desabilitada sem horário selecionado', async () => {
    renderModal()

    await screen.findByRole('button', { name: /10:00/ })

    expect(screen.getByRole('button', { name: 'Confirmar reagendamento' })).toBeDisabled()
  })
})
