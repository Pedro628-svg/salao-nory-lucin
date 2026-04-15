export function sendEmailConfirmation(appointment) {
  console.log(
    `[EMAIL] Confirmação enviada para ${appointment.user_email}: ${appointment.service_name} em ${appointment.date} às ${appointment.start_time}`
  );
}

export function queueWhatsAppNotification(payload) {
  console.log(
    `[WHATSAPP:TODO] Estrutura pronta para integração futura`,
    JSON.stringify(payload)
  );
}

export function sendReminder(appointment) {
  console.log(
    `[LEMBRETE] ${appointment.user_name} - ${appointment.service_name} hoje às ${appointment.start_time}`
  );
}
