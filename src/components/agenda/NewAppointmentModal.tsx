import { useEffect, useRef, useState } from 'react'

import { CloseIcon } from '../dashboard/icons'
import { agendaErrorMessage } from '../../lib/agendaErrors'
import {
  createAppointment,
  formatAppointmentTime,
  listAvailableSlots,
  listBookingServices,
  listServiceProfessionals,
  orderAvailableSlots,
  slotKey,
  type AvailableSlot,
  type BookingService,
  type ServiceProfessional,
} from '../../lib/appointments'
import {
  createEstablishmentClient,
  listAppointmentClientOptions,
  updateEstablishmentClient,
  type AppointmentClientOption,
  type EstablishmentClient,
} from '../../lib/clients'
import { formatBRL } from '../../lib/services'

interface NewAppointmentModalProps {
  isOpen: boolean
  establishmentId: string
  timezone: string | null
  /** Instante oficial do servidor, usado só para esconder horários passados. */
  nowAt: string | null
  initialDate: string
  onClose: () => void
  onCreated: (message: string) => void
}

type ClientMode = 'existing' | 'new'

/**
 * Criação manual de atendimento pelo painel. O cliente pode ser selecionado
 * ou cadastrado; os horários livres vêm do banco (escala, intervalo,
 * ausências e conflitos) e a criação usa a RPC transacional. Não reagenda
 * nem cancela.
 */
export function NewAppointmentModal({
  isOpen,
  establishmentId,
  timezone,
  nowAt,
  initialDate,
  onClose,
  onCreated,
}: NewAppointmentModalProps) {
  const [clientMode, setClientMode] = useState<ClientMode>('existing')
  const [clients, setClients] = useState<AppointmentClientOption[] | null>(null)
  const [clientsError, setClientsError] = useState<string | null>(null)
  const [selectedClientId, setSelectedClientId] = useState('')

  const [newClientName, setNewClientName] = useState('')
  const [newClientPhone, setNewClientPhone] = useState('')
  const [newClientWhatsapp, setNewClientWhatsapp] = useState(false)
  const [newClientNotes, setNewClientNotes] = useState('')
  /**
   * Cliente já persistido nesta tentativa. O retry inalterado reutiliza o id;
   * se o operador editar os campos, o retry atualiza este cadastro em vez de
   * criar um segundo cliente.
   */
  const [createdClient, setCreatedClient] = useState<EstablishmentClient | null>(null)

  const [services, setServices] = useState<BookingService[] | null>(null)
  const [servicesError, setServicesError] = useState<string | null>(null)
  const [selectedServiceId, setSelectedServiceId] = useState('')

  const [professionals, setProfessionals] = useState<ServiceProfessional[]>([])
  const [professionalsError, setProfessionalsError] = useState<string | null>(null)
  const [selectedProfessionalId, setSelectedProfessionalId] = useState('')

  const [date, setDate] = useState(initialDate)
  const [slots, setSlots] = useState<AvailableSlot[] | null>(null)
  const [slotsError, setSlotsError] = useState<string | null>(null)
  const [isLoadingSlots, setIsLoadingSlots] = useState(false)
  const [selectedSlotKey, setSelectedSlotKey] = useState('')

  const [notes, setNotes] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const dialogRef = useRef<HTMLDivElement | null>(null)

  // Clientes visíveis pela RLS.
  useEffect(() => {
    if (!isOpen) return

    let isMounted = true
    setClients(null)
    setClientsError(null)

    void listAppointmentClientOptions(establishmentId)
      .then((data) => {
        if (!isMounted) return
        setClients(data)
        if (data.length === 0) setClientMode('new')
      })
      .catch(() => {
        if (!isMounted) return
        setClients([])
        setClientsError(
          'Não foi possível carregar os clientes. Você ainda pode cadastrar um novo cliente.',
        )
      })

    return () => {
      isMounted = false
    }
  }, [isOpen, establishmentId])

  // Serviços ativos com pelo menos um profissional habilitado.
  useEffect(() => {
    if (!isOpen) return

    let isMounted = true
    setServices(null)
    setServicesError(null)

    void listBookingServices(establishmentId)
      .then((data) => {
        if (isMounted) setServices(data)
      })
      .catch(() => {
        if (!isMounted) return
        setServices([])
        setServicesError('Não foi possível carregar os serviços disponíveis para agendamento.')
      })

    return () => {
      isMounted = false
    }
  }, [isOpen, establishmentId])

  // Profissionais elegíveis para o serviço escolhido.
  useEffect(() => {
    if (!isOpen || !selectedServiceId) {
      setProfessionals([])
      return
    }

    let isMounted = true
    setProfessionals([])
    setProfessionalsError(null)
    setSelectedProfessionalId('')

    void listServiceProfessionals(establishmentId, selectedServiceId)
      .then((data) => {
        if (isMounted) setProfessionals(data)
      })
      .catch(() => {
        if (!isMounted) return
        setProfessionalsError('Não foi possível carregar os profissionais deste serviço.')
      })

    return () => {
      isMounted = false
    }
  }, [isOpen, establishmentId, selectedServiceId])

  // Horários livres calculados pelo banco para serviço + data (+ profissional).
  useEffect(() => {
    if (!isOpen || !selectedServiceId || !date) {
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
      serviceId: selectedServiceId,
      date,
      professionalId: selectedProfessionalId || null,
    })
      .then((data) => {
        if (isMounted) setSlots(orderAvailableSlots(data, nowAt))
      })
      .catch(() => {
        if (!isMounted) return
        setSlots([])
        setSlotsError('Não foi possível carregar os horários livres. Tente novamente.')
      })
      .finally(() => {
        if (isMounted) setIsLoadingSlots(false)
      })

    return () => {
      isMounted = false
    }
  }, [isOpen, establishmentId, selectedServiceId, date, selectedProfessionalId, nowAt])

  useEffect(() => {
    if (!isOpen) return

    dialogRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isSaving, onClose])

  if (!isOpen) return null

  const selectedService = services?.find((service) => service.id === selectedServiceId) ?? null
  const selectedSlot =
    (slots ?? []).find((slot) => slotKey(slot) === selectedSlotKey) ?? null

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSaving) return

    const errors: Record<string, string> = {}

    if (clientMode === 'existing' && !selectedClientId) {
      errors.client = 'Selecione um cliente.'
    }

    if (clientMode === 'new') {
      if (newClientName.trim().length < 2) {
        errors.clientName = 'Informe o nome do cliente.'
      }
      if (!newClientPhone.trim()) {
        errors.clientPhone = 'Informe o telefone do cliente.'
      }
    }

    if (!selectedServiceId) errors.service = 'Selecione um serviço.'
    if (!selectedSlot) errors.slot = 'Selecione um horário disponível.'

    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    // As validações acima garantem os valores abaixo.
    if (!selectedSlot) return

    setIsSaving(true)
    setFormError(null)

    try {
      let clientId = selectedClientId

      if (clientMode === 'new') {
        if (createdClient) {
          const notesValue = newClientNotes.trim() || null
          const changed =
            newClientName.trim() !== createdClient.full_name ||
            newClientPhone.trim() !== createdClient.phone ||
            newClientWhatsapp !== createdClient.whatsapp ||
            notesValue !== createdClient.notes

          if (changed) {
            const updated = await updateEstablishmentClient(createdClient.id, {
              fullName: newClientName,
              phone: newClientPhone,
              whatsapp: newClientWhatsapp,
              notes: newClientNotes,
            })
            setCreatedClient(updated)
          }

          clientId = createdClient.id
        } else {
          const client = await createEstablishmentClient(establishmentId, {
            fullName: newClientName,
            phone: newClientPhone,
            whatsapp: newClientWhatsapp,
            notes: newClientNotes,
          })
          clientId = client.id
          setCreatedClient(client)
        }
      }

      await createAppointment(establishmentId, {
        clientId,
        serviceId: selectedServiceId,
        professionalId: selectedSlot.professional_id,
        startsAt: selectedSlot.starts_at,
        notes,
      })

      onCreated('Atendimento criado com sucesso.')
    } catch (error) {
      setFormError(agendaErrorMessage(error, 'Não foi possível criar o atendimento. Tente novamente.'))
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
        aria-labelledby="new-appointment-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <div className="modal__header">
          <div>
            <h2 className="modal__title" id="new-appointment-title">
              Novo atendimento
            </h2>
            <p className="modal__subtitle">
              Selecione o cliente, o serviço e um horário livre. O horário é validado pelo banco.
            </p>
          </div>
          <button
            type="button"
            className="dash-icon-button modal__close"
            onClick={onClose}
            aria-label="Fechar formulário"
            disabled={isSaving}
          >
            <CloseIcon />
          </button>
        </div>

        {formError && (
          <div className="modal__alert" role="alert">
            {formError}
          </div>
        )}

        <form className="modal__form" onSubmit={(event) => void handleSubmit(event)} noValidate>
          <fieldset className="modal__fieldset">
            <legend>Cliente</legend>

            <div className="appointment-client-mode" role="radiogroup" aria-label="Origem do cliente">
              <label>
                <input
                  type="radio"
                  name="client-mode"
                  checked={clientMode === 'existing'}
                  onChange={() => setClientMode('existing')}
                  disabled={isSaving || (clients !== null && clients.length === 0)}
                />
                Cliente existente
              </label>
              <label>
                <input
                  type="radio"
                  name="client-mode"
                  checked={clientMode === 'new'}
                  onChange={() => setClientMode('new')}
                  disabled={isSaving}
                />
                Novo cliente
              </label>
            </div>

            {clientsError && (
              <div className="modal__alert" role="alert">
                {clientsError}
              </div>
            )}

            {clientMode === 'existing' ? (
              <div className="modal__field">
                <label htmlFor="appointment-client">Cliente</label>
                <select
                  id="appointment-client"
                  value={selectedClientId}
                  onChange={(event) => setSelectedClientId(event.target.value)}
                  disabled={isSaving || clients === null}
                  aria-invalid={Boolean(fieldErrors.client)}
                  aria-describedby={fieldErrors.client ? 'appointment-client-error' : undefined}
                >
                  <option value="">
                    {clients === null ? 'Carregando clientes...' : 'Selecione o cliente...'}
                  </option>
                  {(clients ?? []).map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.full_name} — {client.phone}
                    </option>
                  ))}
                </select>
                {fieldErrors.client && (
                  <p className="modal__field-error" id="appointment-client-error">
                    {fieldErrors.client}
                  </p>
                )}
              </div>
            ) : (
              <>
                {createdClient && (
                  <div className="appointment-summary" role="status">
                    Cliente já salvo: <strong>{createdClient.full_name}</strong> •{' '}
                    {createdClient.phone}. Editar os campos abaixo atualiza este cadastro na
                    próxima tentativa.
                  </div>
                )}

                <div className="modal__row">
                  <div className="modal__field">
                    <label htmlFor="appointment-client-name">
                      Nome do cliente <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="appointment-client-name"
                      type="text"
                      value={newClientName}
                      onChange={(event) => setNewClientName(event.target.value)}
                      placeholder="Ex.: Maria Souza"
                      maxLength={120}
                      disabled={isSaving}
                      aria-invalid={Boolean(fieldErrors.clientName)}
                      aria-describedby={
                        fieldErrors.clientName ? 'appointment-client-name-error' : undefined
                      }
                    />
                    {fieldErrors.clientName && (
                      <p className="modal__field-error" id="appointment-client-name-error">
                        {fieldErrors.clientName}
                      </p>
                    )}
                  </div>

                  <div className="modal__field">
                    <label htmlFor="appointment-client-phone">
                      Telefone <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="appointment-client-phone"
                      type="tel"
                      value={newClientPhone}
                      onChange={(event) => setNewClientPhone(event.target.value)}
                      placeholder="(11) 99999-0000"
                      disabled={isSaving}
                      aria-invalid={Boolean(fieldErrors.clientPhone)}
                      aria-describedby={
                        fieldErrors.clientPhone ? 'appointment-client-phone-error' : undefined
                      }
                    />
                    <p className="modal__hint">
                      Informe DDD e número, ou o DDI com +. O telefone é único por estabelecimento.
                    </p>
                    {fieldErrors.clientPhone && (
                      <p className="modal__field-error" id="appointment-client-phone-error">
                        {fieldErrors.clientPhone}
                      </p>
                    )}
                  </div>
                </div>

                <label className="modal__switch" htmlFor="appointment-client-whatsapp">
                  <input
                    id="appointment-client-whatsapp"
                    type="checkbox"
                    checked={newClientWhatsapp}
                    onChange={(event) => setNewClientWhatsapp(event.target.checked)}
                    disabled={isSaving}
                  />
                  <span>O telefone tem WhatsApp</span>
                </label>

                <div className="modal__field">
                  <label htmlFor="appointment-client-notes">
                    Observações do cliente (opcional)
                  </label>
                  <textarea
                    id="appointment-client-notes"
                    value={newClientNotes}
                    onChange={(event) => setNewClientNotes(event.target.value)}
                    rows={2}
                    maxLength={1000}
                    disabled={isSaving}
                    placeholder="Preferências de contato, restrições ou detalhes do cliente."
                  />
                </div>
              </>
            )}
          </fieldset>

          <fieldset className="modal__fieldset">
            <legend>Serviço e horário</legend>

            {servicesError && (
              <div className="modal__alert" role="alert">
                {servicesError}
              </div>
            )}

            <div className="modal__row">
              <div className="modal__field">
                <label htmlFor="appointment-service">Serviço</label>
                <select
                  id="appointment-service"
                  value={selectedServiceId}
                  onChange={(event) => setSelectedServiceId(event.target.value)}
                  disabled={isSaving || services === null}
                  aria-invalid={Boolean(fieldErrors.service)}
                  aria-describedby={fieldErrors.service ? 'appointment-service-error' : undefined}
                >
                  <option value="">
                    {services === null ? 'Carregando serviços...' : 'Selecione o serviço...'}
                  </option>
                  {(services ?? []).map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name} • {service.duration_minutes} min • {formatBRL(service.price_cents)}
                    </option>
                  ))}
                </select>
                {services !== null && services.length === 0 && !servicesError && (
                  <p className="modal__hint">
                    Nenhum serviço agendável. Cadastre serviços e associe profissionais habilitados.
                  </p>
                )}
                {fieldErrors.service && (
                  <p className="modal__field-error" id="appointment-service-error">
                    {fieldErrors.service}
                  </p>
                )}
              </div>

              <div className="modal__field">
                <label htmlFor="appointment-date">Data</label>
                <input
                  id="appointment-date"
                  type="date"
                  value={date}
                  onChange={(event) => {
                    if (event.target.value) setDate(event.target.value)
                  }}
                  disabled={isSaving}
                />
              </div>
            </div>

            {selectedServiceId && (
              <div className="modal__field">
                <label htmlFor="appointment-professional">Profissional</label>
                <select
                  id="appointment-professional"
                  value={selectedProfessionalId}
                  onChange={(event) => setSelectedProfessionalId(event.target.value)}
                  disabled={isSaving || professionals.length === 0}
                >
                  <option value="">Qualquer profissional disponível</option>
                  {professionals.map((professional) => (
                    <option key={professional.professional_id} value={professional.professional_id}>
                      {professional.full_name}
                    </option>
                  ))}
                </select>
                {professionalsError && (
                  <p className="modal__field-error">{professionalsError}</p>
                )}
              </div>
            )}

            <div className="modal__field">
              <span className="modal__field-label" id="appointment-slots-label">
                Horários disponíveis
              </span>

              {!selectedServiceId ? (
                <p className="modal__hint">Selecione um serviço para ver os horários livres.</p>
              ) : isLoadingSlots ? (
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
                <div className="slot-grid" role="group" aria-labelledby="appointment-slots-label">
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
                        <span className="slot-chip__professional">
                          {slot.professional_name}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {fieldErrors.slot && <p className="modal__field-error">{fieldErrors.slot}</p>}
            </div>
          </fieldset>

          <div className="modal__field">
            <label htmlFor="appointment-notes">Observações (opcional)</label>
            <textarea
              id="appointment-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={2}
              maxLength={1000}
              disabled={isSaving}
              placeholder="Preferências, alergias ou detalhes do atendimento."
            />
          </div>

          {selectedSlot && selectedService && (
            <div className="appointment-summary" role="status">
              <strong>{selectedService.name}</strong> •{' '}
              {formatAppointmentTime(selectedSlot.starts_at, timezone)}–
              {formatAppointmentTime(selectedSlot.ends_at, timezone)} •{' '}
              {selectedSlot.professional_name} • {formatBRL(selectedService.price_cents)}
            </div>
          )}

          <div className="modal__actions">
            <button
              type="button"
              className="button button--secondary"
              onClick={onClose}
              disabled={isSaving}
            >
              Cancelar
            </button>
            <button type="submit" className="button button--primary" disabled={isSaving}>
              {isSaving ? 'Criando...' : 'Criar atendimento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
