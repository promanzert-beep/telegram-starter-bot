
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"

const DATA_DIR = path.join(process.cwd(), "data")
const DATA_FILE = path.join(DATA_DIR, "people.enc")
const states = new Map()

function isAdmin(ctx) {
  return String(ctx.from?.id) === String(process.env.TELEGRAM_ADMIN_ID || "")
}

function getKey() {
  const value = process.env.DATA_ENCRYPTION_KEY || ""
  if (!/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error("DATA_ENCRYPTION_KEY must be 64 hexadecimal characters")
  }
  return Buffer.from(value, "hex")
}

function encrypt(data) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv)
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(data), "utf8"),
    cipher.final()
  ])
  return JSON.stringify({
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
    data: encrypted.toString("hex")
  })
}

function decrypt(value) {
  const encrypted = JSON.parse(value)
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getKey(),
    Buffer.from(encrypted.iv, "hex")
  )
  decipher.setAuthTag(Buffer.from(encrypted.tag, "hex"))
  return JSON.parse(Buffer.concat([
    decipher.update(Buffer.from(encrypted.data, "hex")),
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
    ctx.reply("مرحباً بك. استخدم /add لإضافة شخص جديد.")
  )

  bot.command("help", ctx =>
    ctx.reply("/add - تسجيل شخص\n/list - عرض الأشخاص\n/delete ID - حذف شخص\n/cancel - إلغاء التسجيل")
  )

  bot.command("add", ctx => {
    states.set(ctx.from.id, { step: "name", data: {} })
    return ctx.reply("أدخل الاسم:")
  })

  bot.command("cancel", ctx => {
    states.delete(ctx.from.id)
    return ctx.reply("تم إلغاء التسجيل.")
  })

  bot.command("list", ctx => {
    if (!isAdmin(ctx)) return ctx.reply("غير مصرح لك.")
    const people = readPeople()
    if (!people.length) return ctx.reply("لا توجد بيانات.")
    return ctx.reply(people.map(p =>
      `ID: ${p.id}\nالاسم: ${p.name} ${p.surname}\nNIE: ${p.nie}\nالجنسية: ${p.nationality}`
    ).join("\n\n"))
  })

  bot.command("delete", ctx => {
    if (!isAdmin(ctx)) return ctx.reply("غير مصرح لك.")
    const id = ctx.match.trim()
    const people = readPeople()
    const updated = people.filter(p => p.id !== id)
    if (updated.length === people.length) return ctx.reply("المعرف غير موجود.")
    savePeople(updated)
    return ctx.reply("تم الحذف.")
  })

  bot.on("message:text", async ctx => {
    const state = states.get(ctx.from.id)
    if (!state) return

    const value = ctx.message.text.trim()
    if (!value || value.startsWith("/")) return

    const prompts = {
      name: ["surname", "أدخل اللقب:"],
      surname: ["nie", "أدخل رقم NIE:"],
      nie: ["nationality", "أدخل الجنسية:"],
      nationality: ["done", ""]
    }

    if (state.step === "done") return

    state.data[state.step] = value

    if (state.step === "nationality") {
      const people = readPeople()
      const person = {
        id: crypto.randomUUID().slice(0, 8),
        ...state.data
      }
      people.push(person)
      savePeople(people)
      states.delete(ctx.from.id)
      return ctx.reply(
        `تم تسجيل الشخص بنجاح.\nالاسم: ${person.name} ${person.surname}\nNIE: ${person.nie}\nالجنسية: ${person.nationality}\nID: ${person.id}`
      )
    }

    const [next, message] = prompts[state.step]
    state.step = next
    return ctx.reply(message)
  })
}
