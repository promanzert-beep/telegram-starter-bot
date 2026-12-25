const APPOINTMENT_CONFIG = {
  province: "Barcelona",
  procedure: "TOMA_DE_HUELLAS",
  office: "ANY",
  requireUserApproval: true,
};

export function getAppointmentConfig() {
  return { ...APPOINTMENT_CONFIG };
}

export function formatAppointmentNotice(appointment) {
  return [
    "📅 تم العثور على موعد بصمات!",
    `📍 المركز: ${appointment.office}`,
    `🗓 التاريخ: ${appointment.date}`,
    `🕒 الساعة: ${appointment.time}`,
    "",
    "هل تريد متابعة الحجز؟",
  ].join("\n");
}
