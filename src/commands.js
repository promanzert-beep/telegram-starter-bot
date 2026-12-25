
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { InlineKeyboard } from "grammy"

import {
  createAppointmentRequest,
  approveAppointmentRequest,
  rejectAppointmentRequest
} from "./appointment-store.js"

const DATA_DIR = path.join(process.cwd(), "data")
const DATA_FILE = path.join(DATA_DIR, "people.enc")
const states = new Map()

function isAdmin(ctx) {
  return String(ctx.from?.id) === String(process.env.TELEGRAM_ADMIN_ID || "")
}

function getKey() {
  const value = process.env.DATA_ENCRYPTION_KEY || ""
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error("Invalid DATA_ENCRYPTION_KEY")
  }
  return Buffer.from(value, "hex")
}

function readPeople() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  if (!fs.existsSync(DATA_FILE)) return []

  const saved = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getKey(),
    Buffer.from(saved.iv, "hex")
  )
  decipher.setAuthTag(Buffer.from(saved.tag, "hex"))

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(saved.data, "base64")),
    decipher.final()
  ])

  return JSON.parse(decrypted.toString("utf8"))
}

function savePeople(people) {
  fs.mkdirSync(DATA_DIR, { recursive: true })

  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv)

  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(people), "utf8"),
    cipher.final()
  ])

  const saved = {
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
    data: encrypted.toString("base64")
  }

  const temporary = DATA_FILE + ".tmp"
  fs.writeFileSync(temporary, JSON.stringify(saved), { mode: 0o600 })
  fs.renameSync(temporary, DATA_FILE)
}

// ترسل الموعد إلى المسؤول وتنتظر موافقته
export async function sendAppointmentForApproval(bot, chatId, personId, appointment) {
  const request = createAppointmentRequest(personId, appointment)

  const keyboard = new InlineKeyboard()
    .text("✅ الموافقة", `approve:${request.id}`)
    .text("❌ رفض", `reject:${request.id}`)

  await bot.api.sendMessage(
    chatId,
    [
      "📅 تم العثور على موعد بصمات!",
      `📍 المركز: ${request.office}`,
      `🗓 التاريخ: ${request.date}`,
      `🕒 الساعة: ${request.time}`,
      "",
      `رقم الطلب: ${request.id}`,
      "",
      "هل توافق على متابعة الحجز؟"
    ].join("\n"),
    { reply_markup: keyboard }
  )

  return request
}

export function registerCommands(bot) {
  bot.command("start", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("No autorizado.")

    await ctx.reply(
      "Bienvenido al asistente de citas TIE.\n\n" +
      "/add - Añadir persona\n" +
      "/list - Ver personas\n" +
      "/delete ID - Eliminar persona\n" +
      "/cancel - Cancelar operación\n" +
      "/help - Ayuda"
    )
  })

  bot.command("help", async (ctx) => {
    if (!isAdmin(ctx)) return

    await ctx.reply(
      "Comandos disponibles:\n" +
      "/add - Registrar una persona\n" +
      "/list - Mostrar personas registradas\n" +
      "/delete ID - Eliminar un registro\n" +
      "/cancel - Cancelar el registro actual"
    )
  })

  bot.command("add", async (ctx) => {
    if (!isAdmin(ctx)) return
    states.set(ctx.from.id, { step: "name", person: {} })
    await ctx.reply("Escribe el nombre completo de la persona:")
  })

  bot.command("cancel", async (ctx) => {
    if (!isAdmin(ctx)) return
    states.delete(ctx.from.id)
    await ctx.reply("Operación cancelada.")
  })

  bot.command("list", async (ctx) => {
    if (!isAdmin(ctx)) return

    try {
      const people = readPeople()
      if (!people.length) return ctx.reply("No hay personas registradas.")

      const result = people.map((p, i) =>
        `${i + 1}. ${p.name}\nID: ${p.id}\nTrámite: ${p.procedure}`
      ).join("\n\n")

      await ctx.reply(result)
    } catch {
      await ctx.reply("No se pudieron leer los datos. Revisa la clave de cifrado.")
    }
  })

  bot.command("delete", async (ctx) => {
    if (!isAdmin(ctx)) return

    const id = ctx.match.trim()
    if (!id) return ctx.reply("Uso: /delete ID")

    try {
      const people = readPeople()
      const updated = people.filter(p => p.id !== id)

      if (updated.length === people.length) {
        return ctx.reply("No se encontró ese ID.")
      }

      savePeople(updated)
      await ctx.reply("Registro eliminado.")
    } catch {
      await ctx.reply("No se pudo eliminar el registro.")
    }
  })

  // زر الموافقة
  bot.callbackQuery(/^approve:([a-f0-9]+)$/i, async (ctx) => {
    if (!isAdmin(ctx)) {
      return ctx.answerCallbackQuery({
        text: "No autorizado."
      })
    }

    try {
      const id = ctx.match[1]
      const request = approveAppointmentRequest(id)

      if (!request) {
        return ctx.answerCallbackQuery({
          text: "Este pedido ya fue procesado o no existe."
        })
      }

      await ctx.answerCallbackQuery({
        text: "تم تسجيل موافقتك."
      })

      await ctx.editMessageText(
        [
          "✅ تمت الموافقة على الموعد.",
          `المركز: ${request.office}`,
          `التاريخ: ${request.date}`,
          `الساعة: ${request.time}`,
          "",
          "حالة الطلب: تمت الموافقة.",
          "لم يتم الحجز الحكومي بعد."
        ].join("\n")
      )
    } catch {
      await ctx.answerCallbackQuery({
        text: "حدث خطأ أثناء حفظ الموافقة."
      })
    }
  })

  // زر الرفض
  bot.callbackQuery(/^reject:([a-f0-9]+)$/i, async (ctx) => {
    if (!isAdmin(ctx)) {
      return ctx.answerCallbackQuery({
        text: "No autorizado."
      })
    }

    try {
      const id = ctx.match[1]
      const rejected = rejectAppointmentRequest(id)

      if (!rejected) {
        return ctx.answerCallbackQuery({
          text: "Este pedido ya fue procesado o no existe."
        })
      }

      await ctx.answerCallbackQuery({
        text: "تم رفض الموعد."
      })

      await ctx.editMessageText(
        "❌ تم رفض الموعد.\nلن تتم متابعة هذا الطلب."
      )
    } catch {
      await ctx.answerCallbackQuery({
        text: "حدث خطأ أثناء حفظ الرفض."
      })
    }
  })

  bot.on("message:text", async (ctx) => {
    if (!isAdmin(ctx)) return

    const state = states.get(ctx.from.id)
    if (!state || ctx.message.text.startsWith("/")) return

    const answer = ctx.message.text.trim()

    if (!answer || answer.length > 200) {
      return ctx.reply("Respuesta no válida. Inténtalo de nuevo.")
    }

    if (state.step === "name") {
      state.person.name = answer
      state.step = "document"
      return ctx.reply("Escribe el NIE o número de pasaporte:")
    }

    if (state.step === "document") {
      state.person.document = answer
      state.step = "procedure"
      return ctx.reply("Escribe el trámite (por ejemplo: Toma de huellas TIE):")
    }

    if (state.step === "procedure") {
      state.person.procedure = answer
      state.step = "province"
      return ctx.reply("Escribe la provincia donde buscas cita:")
    }

    if (state.step === "province") {
      state.person.province = answer

      try {
        const people = readPeople()
        const person = {
          id: crypto.randomUUID().slice(0, 8),
          ...state.person,
          createdAt: new Date().toISOString()
        }

        people.push(person)
        savePeople(people)
        states.delete(ctx.from.id)

        return ctx.reply(
          `Persona registrada correctamente.\nNombre: ${person.name}\nID: ${person.id}\n\n` +
          "Los datos se han guardado cifrados."
        )
      } catch {
        states.delete(ctx.from.id)
        return ctx.reply(
          "No se pudieron guardar los datos. Comprueba DATA_ENCRYPTION_KEY."
        )
      }
    }
  })
}
