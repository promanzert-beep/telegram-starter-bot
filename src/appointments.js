const pendingAppointments = new Map();

export function createAppointment(personId, appointment) {
  const id = crypto.randomUUID().slice(0, 8);

  const request = {
    id,
    personId,
    office: appointment.office,
    date: appointment.date,
    time: appointment.time,
    status: "pending_approval",
    createdAt: new Date().toISOString()
  };

  pendingAppointments.set(id, request);
  return request;
}

export function getAppointment(id) {
  return pendingAppointments.get(id) || null;
}

export function approveAppointment(id) {
  const request = pendingAppointments.get(id);

  if (!request || request.status !== "pending_approval") {
    return null;
  }

  request.status = "approved";
  return request;
}

export function rejectAppointment(id) {
  const request = pendingAppointments.get(id);

  if (!request || request.status !== "pending_approval") {
    return false;
  }

  request.status = "rejected";
  return true;
}

export function formatAppointmentNotice(appointment) {
  return [
    "📅 موعد بصمات متاح",
    `📍 المركز: ${appointment.office}`,
    `🗓 التاريخ: ${appointment.date}`,
    `🕒 الساعة: ${appointment.time}`,
    "",
    `رقم الطلب: ${appointment.id}`,
    "لم يتم الحجز بعد."
  ].join("\n");
}
