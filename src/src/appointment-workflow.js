
import { InlineKeyboard } from "grammy";

import {
  createAppointmentRequest,
  approveAppointmentRequest,
  rejectAppointmentRequest
} from "./appointment-store.js";

function isAdmin(ctx) {
  const adminId = process.env.TELEGRAM_ADMIN_ID;
  return Boolean(adminId) &&
    String(ctx.from?.id) === String(adminId);
}

export async function sendAppointmentForApproval(
  bot,
  personId,
  appointment
) {
  const adminId = process.env.TELEGRAM_ADMIN_ID;

  if (!adminId) {
    throw new Error("TELEGRAM_ADMIN_ID no está configurado");
  }

  const request = createAppointmentRequest(
    personId,
    appointment
  );

  const keyboard = new InlineKeyboard()
    .text("Aprobar", `appt:approve:${request.id}`)
    .text("Rechazar", `appt:reject:${request.id}`);

  await bot.api.sendMessage(
    adminId,
    [
      "📅 Nueva cita disponible",
      `Persona ID: ${personId}`,
      `Oficina: ${request.office}`,
      `Fecha: ${request.date}`,
      `Hora: ${request.time}`,
      `Solicitud: ${request.id}`,
      "",
      "Selecciona una opción:"
    ].join("\n"),
    { reply_markup: keyboard }
  );

  return request;
}

export function registerAppointmentWorkflow(bot) {
  bot.callbackQuery(/^appt:(approve|reject):([a-f0-9]{8})$/, async ctx => {
    if (!isAdmin(ctx)) {
      return ctx.answerCallbackQuery({
        text: "No tienes permiso para realizar esta acción.",
        show_alert: true
      });
    }

    const [, action, id] = ctx.match;

    try {
      if (action === "approve") {
        const request = approveAppointmentRequest(id);

        if (!request) {
          return ctx.answerCallbackQuery({
            text: "La solicitud ya no está pendiente.",
            show_alert: true
          });
        }

        await ctx.editMessageText(
          `✅ Solicitud aprobada\n` +
          `ID: ${request.id}\n` +
          `Fecha: ${request.date}\n` +
          `Hora: ${request.time}\n\n` +
          "La aprobación está registrada. La reserva oficial aún no se ha ejecutado."
        );
      } else {
        const rejected = rejectAppointmentRequest(id);

        if (!rejected) {
          return ctx.answerCallbackQuery({
            text: "La solicitud ya no está pendiente.",
            show_alert: true
          });
        }

        await ctx.editMessageText(
          `❌ Solicitud rechazada\nID: ${id}`
        );
      }

      return ctx.answerCallbackQuery({
        text: "Operación guardada correctamente."
      });
    } catch (error) {
      console.error("[appointment-workflow]", error);

      return ctx.answerCallbackQuery({
        text: "No se pudo guardar la operación.",
        show_alert: true
      });
    }
  });
}
