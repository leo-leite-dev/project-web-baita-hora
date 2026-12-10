import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { CancelAppointmentModal } from '../CancelAppointmentModal'
import type { AgendaAppointment } from '../../../lib/appointments'

const appointmentsMock = vi.hoisted(() => ({
  cancelAppointment: vi.fn(),
}))

vi.mock('../../../lib/appointments', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  cancelAppointment: appointmentsMock.cancelAppointment,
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

function renderModal(overrides: Partial<Parameters<typeof CancelAppointmentModal>[0]> = {}) {
  const onClose = vi.fn()
  const onCancelled = vi.fn()

  render(
    <CancelAppointmentModal
      appointment={appointmentFixture()}
      timezone="America/Sao_Paulo"
      onClose={onClose}
      onCancelled={onCancelled}
      {...overrides}
    />,
  )

  return { onClose, onCancelled }
}

describe('CancelAppointmentModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    appointmentsMock.cancelAppointment.mockResolvedValue(undefined)
  })

  it('mostra o atendimento e cancela com o motivo informado', async () => {
    const { onCancelled } = renderModal()

    expect(screen.getByText(/Maria Souza/)).toBeInTheDocument()
    expect(screen.getByText(/09:00–09:30/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Motivo/), {
      target: { value: 'Cliente pediu para desmarcar.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }))

    await waitFor(() => {
      expect(appointmentsMock.cancelAppointment).toHaveBeenCalledWith(
        'appt-1',
        'Cliente pediu para desmarcar.',
      )
    })
    expect(onCancelled).toHaveBeenCalledWith('Atendimento cancelado.')
  })

  it('cancela sem motivo quando o campo fica vazio', async () => {
    renderModal()

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }))

    await waitFor(() => {
      expect(appointmentsMock.cancelAppointment).toHaveBeenCalledWith('appt-1', '')
    })
  })

  it('mostra o erro do banco e mantém o modal aberto', async () => {
    appointmentsMock.cancelAppointment.mockRejectedValue({
      message: 'Somente agendamentos ativos podem ser cancelados',
    })

    const { onCancelled } = renderModal()

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }))

    expect(
      await screen.findByText('Somente agendamentos ativos podem ser cancelados.'),
    ).toBeInTheDocument()
    expect(onCancelled).not.toHaveBeenCalled()
  })

  it('fecha pelo botão Voltar', () => {
    const { onClose } = renderModal()

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))

    expect(onClose).toHaveBeenCalled()
  })

  it('não exibe detalhes de falhas inesperadas', async () => {
    appointmentsMock.cancelAppointment.mockRejectedValue(new Error('Detalhe interno fictício'))
    const { onCancelled } = renderModal()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível cancelar')
    expect(screen.queryByText('Detalhe interno fictício')).not.toBeInTheDocument()
    expect(onCancelled).not.toHaveBeenCalled()
  })
})
