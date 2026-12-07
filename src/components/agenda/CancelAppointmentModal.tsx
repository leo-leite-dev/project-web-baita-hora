import { useEffect, useRef, useState } from 'react'

import { CloseIcon } from '../dashboard/icons'
import {
  cancelAppointment,
  formatAgendaDate,
  formatAppointmentRange,
  localDateFromInstant,
  type AgendaAppointment,
} from '../../lib/appointments'

interface CancelAppointmentModalProps {
  appointment: AgendaAppointment
  timezone: string | null
  onClose: () => void
  onCancelled: (message: string) => void
}

/**
 * Cancelamento de um atendimento ativo. O motivo é opcional (limite de 500
 * caracteres no banco) e o histórico é preservado pela RPC: status cancelled,
 * autor e data do cancelamento. Não exclui a reserva.
 */
export function CancelAppointmentModal({
  appointment,
  timezone,
  onClose,
  onCancelled,
}: CancelAppointmentModalProps) {
  const [reason, setReason] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    dialogRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isSaving, onClose])

  const handleConfirm = async () => {
    if (isSaving) return

    setIsSaving(true)
    setError(null)

    try {
      await cancelAppointment(appointment.id, reason)
      onCancelled('Atendimento cancelado.')
    } catch (cancelError) {
      setError(
        cancelError instanceof Error && cancelError.message
          ? cancelError.message
          : 'Não foi possível cancelar o atendimento. Tente novamente.',
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose()
      }}
    >
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cancel-appointment-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <div className="modal__header">
          <div>
            <h2 className="modal__title" id="cancel-appointment-title">
              Cancelar atendimento
            </h2>
            <p className="modal__subtitle">
              O atendimento sai da agenda ativa, mas o histórico é preservado.
            </p>
          </div>
          <button
            type="button"
            className="dash-icon-button modal__close"
            onClick={onClose}
            aria-label="Fechar"
            disabled={isSaving}
          >
            <CloseIcon />
          </button>
        </div>

        {error && (
          <div className="modal__alert" role="alert">
            {error}
          </div>
        )}

        <div className="appointment-summary">
          <strong>{appointment.client_name}</strong> • {appointment.service_name} •{' '}
          {appointment.professional_name}
          <br />
          {formatAgendaDate(localDateFromInstant(appointment.starts_at, timezone))} •{' '}
          {formatAppointmentRange(appointment.starts_at, appointment.ends_at, timezone)}
        </div>

        <div className="modal__field">
          <label htmlFor="cancel-reason">Motivo (opcional)</label>
          <textarea
            id="cancel-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            maxLength={500}
            disabled={isSaving}
            placeholder="Ex.: cliente pediu para desmarcar."
          />
          <p className="modal__hint">O motivo fica registrado no histórico do atendimento.</p>
        </div>

        <div className="modal__actions">
          <button
            type="button"
            className="button button--secondary"
            onClick={onClose}
            disabled={isSaving}
          >
            Voltar
          </button>
          <button
            type="button"
            className="button button--danger"
            onClick={() => void handleConfirm()}
            disabled={isSaving}
          >
            {isSaving ? 'Cancelando...' : 'Confirmar cancelamento'}
          </button>
        </div>
      </div>
    </div>
  )
}
