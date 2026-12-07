import { useEffect, useMemo, useRef, useState } from 'react'

import { CloseIcon } from '../dashboard/icons'
import {
  formatAgendaDate,
  formatAppointmentTime,
  listAvailableSlots,
  localDateFromInstant,
  orderAvailableSlots,
  rescheduleAppointment,
  slotKey,
  type AgendaAppointment,
  type AvailableSlot,
} from '../../lib/appointments'
import {
  listEstablishmentProfessionals,
  type EstablishmentProfessional,
} from '../../lib/professionals'

interface RescheduleAppointmentModalProps {
  appointment: AgendaAppointment
  establishmentId: string
  timezone: string | null
  nowAt: string | null
  onClose: () => void
  onRescheduled: (message: string) => void
}

/**
 * Reagendamento de um atendimento ativo. O serviço e a duração originais são
 * preservados; o banco revalida o profissional, a disponibilidade e conflitos.
 * O horário atual do próprio atendimento não aparece como livre.
 */
export function RescheduleAppointmentModal({
  appointment,
  establishmentId,
  timezone,
  nowAt,
  onClose,
  onRescheduled,
}: RescheduleAppointmentModalProps) {
  const [professionals, setProfessionals] = useState<EstablishmentProfessional[]>([])
  const [professionalsError, setProfessionalsError] = useState<string | null>(null)
  const [selectedProfessionalId, setSelectedProfessionalId] = useState(
    appointment.professional_id,
  )
  const [date, setDate] = useState(() =>
    localDateFromInstant(appointment.starts_at, timezone),
  )

  const [slots, setSlots] = useState<AvailableSlot[] | null>(null)
  const [slotsError, setSlotsError] = useState<string | null>(null)
  const [isLoadingSlots, setIsLoadingSlots] = useState(false)
  const [selectedSlotKey, setSelectedSlotKey] = useState('')

  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let isMounted = true
    setProfessionalsError(null)

    void listEstablishmentProfessionals(establishmentId)
      .then((data) => {
        if (isMounted) setProfessionals(data)
      })
      .catch(() => {
        if (!isMounted) return
        setProfessionals([])
        setProfessionalsError(
          'Não foi possível carregar a lista de profissionais. O reagendamento continua possível com o profissional atual.',
        )
      })

    return () => {
      isMounted = false
    }
  }, [establishmentId])

  useEffect(() => {
    if (!date) {
      setSlots(null)
      setIsLoadingSlots(false)
      return
    }

    let isMounted = true
    setIsLoadingSlots(true)
    setSlotsError(null)
    setSlots(null)
    setSelectedSlotKey('')

    void listAvailableSlots(establishmentId, {
      serviceId: appointment.service_id,
      date,
      professionalId: selectedProfessionalId || null,
    })
      .then((data) => {
        if (isMounted) setSlots(orderAvailableSlots(data, nowAt))
      })
      .catch((slotsFailure) => {
        if (!isMounted) return
        setSlots([])
        const message =
          slotsFailure instanceof Error ? slotsFailure.message : ''
        setSlotsError(
          /servico indisponivel/i.test(message)
            ? 'O serviço deste atendimento está inativo; reative o serviço para ver horários livres.'
            : 'Não foi possível carregar os horários livres. Tente novamente.',
        )
      })
      .finally(() => {
        if (isMounted) setIsLoadingSlots(false)
      })

    return () => {
      isMounted = false
    }
  }, [establishmentId, appointment.service_id, date, selectedProfessionalId, nowAt])

  useEffect(() => {
    dialogRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isSaving, onClose])

  const professionalOptions = useMemo(() => {
    const options = new Map<string, string>()
    options.set(appointment.professional_id, appointment.professional_name)

    for (const professional of professionals) {
      if (
        professional.services.some((service) => service.id === appointment.service_id)
      ) {
        options.set(professional.id, professional.full_name ?? 'Profissional')
      }
    }

    return [...options].map(([id, name]) => ({ id, name }))
  }, [appointment, professionals])

  const selectedSlot =
    (slots ?? []).find((slot) => slotKey(slot) === selectedSlotKey) ?? null

  const handleConfirm = async () => {
    if (isSaving) return

    if (!selectedSlot) {
      setError('Selecione um novo horário disponível.')
      return
    }

    setIsSaving(true)
    setError(null)

    try {
      await rescheduleAppointment(
        appointment.id,
        selectedSlot.starts_at,
        selectedSlot.professional_id,
      )
      onRescheduled('Atendimento reagendado.')
    } catch (rescheduleError) {
      setError(
        rescheduleError instanceof Error && rescheduleError.message
          ? rescheduleError.message
          : 'Não foi possível reagendar o atendimento. Tente novamente.',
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
        className="modal modal--appointment"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reschedule-appointment-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <div className="modal__header">
          <div>
            <h2 className="modal__title" id="reschedule-appointment-title">
              Reagendar atendimento
            </h2>
            <p className="modal__subtitle">
              Escolha uma nova data e um horário livre. O serviço e a duração são preservados.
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
          Atual: {formatAgendaDate(localDateFromInstant(appointment.starts_at, timezone))} •{' '}
          {formatAppointmentTime(appointment.starts_at, timezone)}–
          {formatAppointmentTime(appointment.ends_at, timezone)}
        </div>

        <div className="modal__row">
          <div className="modal__field">
            <label htmlFor="reschedule-date">Nova data</label>
            <input
              id="reschedule-date"
              type="date"
              value={date}
              onChange={(event) => {
                if (event.target.value) setDate(event.target.value)
              }}
              disabled={isSaving}
            />
          </div>

          <div className="modal__field">
            <label htmlFor="reschedule-professional">Profissional</label>
            <select
              id="reschedule-professional"
              value={selectedProfessionalId}
              onChange={(event) => setSelectedProfessionalId(event.target.value)}
              disabled={isSaving}
            >
              {professionalOptions.map((professional) => (
                <option key={professional.id} value={professional.id}>
                  {professional.name}
                </option>
              ))}
            </select>
            {professionalsError && <p className="modal__field-error">{professionalsError}</p>}
          </div>
        </div>

        <div className="modal__field">
          <span className="modal__field-label" id="reschedule-slots-label">
            Horários disponíveis
          </span>

          {isLoadingSlots ? (
            <p className="modal__hint" role="status">
              Carregando horários livres...
            </p>
          ) : slotsError ? (
            <p className="modal__field-error" role="alert">
              {slotsError}
            </p>
          ) : (slots ?? []).length === 0 ? (
            <p className="modal__hint">
              Nenhum horário livre nesta data. Tente outra data ou outro profissional.
            </p>
          ) : (
            <div className="slot-grid" role="group" aria-labelledby="reschedule-slots-label">
              {(slots ?? []).map((slot) => {
                const key = slotKey(slot)
                const selected = key === selectedSlotKey

                return (
                  <button
                    key={key}
                    type="button"
                    className={`slot-chip${selected ? ' slot-chip--selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => setSelectedSlotKey(key)}
                    disabled={isSaving}
                  >
                    <span className="slot-chip__time">
                      {formatAppointmentTime(slot.starts_at, timezone)}
                    </span>
                    <span className="slot-chip__professional">{slot.professional_name}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {selectedSlot && (
          <div className="appointment-summary" role="status">
            Novo horário: {formatAgendaDate(localDateFromInstant(selectedSlot.starts_at, timezone))} •{' '}
            {formatAppointmentTime(selectedSlot.starts_at, timezone)}–
            {formatAppointmentTime(selectedSlot.ends_at, timezone)} •{' '}
            {selectedSlot.professional_name}
          </div>
        )}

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
            className="button button--primary"
            onClick={() => void handleConfirm()}
            disabled={isSaving || !selectedSlot}
          >
            {isSaving ? 'Reagendando...' : 'Confirmar reagendamento'}
          </button>
        </div>
      </div>
    </div>
  )
}
