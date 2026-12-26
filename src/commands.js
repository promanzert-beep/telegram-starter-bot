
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
  const key = process.env.DATA_ENCRYPTION_KEY || ""
  if (!/^[a-fA-F0-9]{64}$/.test(key)) {
    throw new Error("DATA_ENCRYPTION_KEY must be 64 hexadecimal characters")
  }
  return Buffer.from(key, "hex")
}

function encrypt(data) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv)
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(data), "utf8"),
    cipher.final()
  ])
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64")
}

function decrypt(value) {
  const buffer = Buffer.from(value, "base64")
  const iv = buffer.subarray(0, 12)
  const tag = buffer.subarray(12, 28)
  const encrypted = buffer.subarray(28)
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), iv)
  decipher.setAuthTag(tag)
  return JSON.parse(Buffer.concat([
    decipher.update(encrypted),
    decipher.final()
  ]).toString("utf8"))
}

function readPeople() {
  if (!fs.existsSync(DATA_FILE)) return []
  return decrypt(fs.readFileSync(DATA_FILE, "utf8"))
}

function savePeople(people) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(DATA_FILE, encrypt(people), "utf8")
}

export function registerCommands(bot) {
  bot.command("start", ctx =>
    ctx.reply("Bienvenido. Usa /add para registrar una persona.")
  )

  bot.command("help", ctx =>
    ctx.reply("/add - Registrar persona\n/list - Ver personas\n/delete ID - Eliminar persona\n/cancel - Cancelar registro")
  )

  bot.command("add", ctx => {
    states.set(ctx.from.id, { step: "name", data: {} })
    return ctx.reply("Escribe el nombre:")
  })

  bot.command("cancel", ctx => {
    states.delete(ctx.from.id)
    return ctx.reply("Registro cancelado.")
  })

  bot.command("list", ctx => {
    if (!isAdmin(ctx)) return ctx.reply("No autorizado.")
    const people = readPeople()
    if (!people.length) return ctx.reply("No hay personas registradas.")
    return ctx.reply(people.map(p =>
      `ID: ${p.id}\nNombre: ${p.name} ${p.surname}\nNIE: ${p.nie}\nNacionalidad: ${p.nationality}`
    ).join("\n\n"))
  })

  bot.command("delete", ctx => {
    if (!isAdmin(ctx)) return ctx.reply("No autorizado.")
    const id = ctx.match.trim()
    const people = readPeople()
    const updated = people.filter(p => p.id !== id)
    if (updated.length === people.length) return ctx.reply("ID no encontrado.")
    savePeople(updated)
    return ctx.reply("Persona eliminada.")
  })

  bot.command("request", async ctx => {
    if (!isAdmin(ctx)) return ctx.reply("No autorizado.")
    const [personId, office, date, time] = ctx.match.trim().split(/\s+/)
    if (!personId || !office || !date || !time) {
      return ctx.reply("Uso: /request ID oficina fecha hora")
    }
    const person = readPeople().find(p => p.id === personId)
    if (!person) return ctx.reply("Persona no encontrada.")
    const request = await createAppointmentRequest(personId, {
      office, date, time
    })
    const keyboard = new InlineKeyboard()
      .text("Aprobar", `approve:${request.id}`)
      .text("Rechazar", `reject:${request.id}`)
    return ctx.reply(
      `Solicitud pendiente de aprobación\n${person.name} ${person.surname}\nNIE: ${person.nie}\nOficina: ${office}\nFecha: ${date}\nHora: ${time}`,
      { reply_markup: keyboard }
    )
  })

  bot.callbackQuery(/^approve:(.+)$/, async ctx => {
    if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "No autorizado." })
    await approveAppointmentRequest(ctx.match[1])
    await ctx.answerCallbackQuery({ text: "Aprobado." })
    return ctx.editMessageReplyMarkup({ reply_markup: undefined })
  })

  bot.callbackQuery(/^reject:(.+)$/, async ctx => {
    if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "No autorizado." })
    await rejectAppointmentRequest(ctx.match[1])
    await ctx.answerCallbackQuery({ text: "Rechazado." })
    return ctx.editMessageReplyMarkup({ reply_markup: undefined })
  })

  bot.on("message:text", async ctx => {
    const state = states.get(ctx.from.id)
    if (!state) return

    const value = ctx.message.text.trim()
    if (!value) return ctx.reply("Escribe un valor válido.")

    const steps = {
      name: ["surname", "Escribe el apellido:"],
      surname: ["nie", "Escribe el NIE:"],
      nie: ["nationality", "Escribe la nacionalidad:"],
      nationality: ["procedure", "Escribe el tipo de trámite:"],
      procedure: ["province", "Escribe la provincia:"]
    }

    if (state.step === "province") {
      state.data.province = value
      const people = readPeople()
      const person = {
        id: crypto.randomUUID().slice(0, 8),
        ...state.data
      }
      people.push(person)
      savePeople(people)
      states.delete(ctx.from.id)
      return ctx.reply(
        `Persona registrada correctamente.\nNombre: ${person.name} ${person.surname}\nID: ${person.id}\nLos datos se han guardado cifrados.`
      )
    }

    state.data[state.step] = value
    const [next, message] = steps[state.step]
    state.step = next
    return ctx.reply(message)
  })
}
