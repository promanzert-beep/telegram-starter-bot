
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"

const DATA_DIR = path.join(process.cwd(), "data")
const DATA_FILE = path.join(DATA_DIR, "people.enc")
const states = new Map()

function isAdmin(ctx) {
  const adminId = process.env.TELEGRAM_ADMIN_ID
  return Boolean(adminId) && String(ctx.from?.id) === String(adminId)
}

function getKey() {
  const value = process.env.DATA_ENCRYPTION_KEY || ""
  if (!/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error("DATA_ENCRYPTION_KEY debe contener exactamente 64 caracteres hexadecimales")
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

  if (
    !encrypted ||
    typeof encrypted.iv !== "string" ||
    typeof encrypted.tag !== "string" ||
    typeof encrypted.data !== "string"
  ) {
    throw new Error("El archivo de personas no tiene el formato de cifrado esperado")
  }

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getKey(),
    Buffer.from(encrypted.iv, "hex")
  )

  decipher.setAuthTag(Buffer.from(encrypted.tag, "hex"))

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encrypted.data, "hex")),
    decipher.final()
  ])

  const people = JSON.parse(decrypted.toString("utf8"))

  if (!Array.isArray(people)) {
    throw new Error("Los datos descifrados no tienen el formato esperado")
  }

  return people
}

function readPeople() {
  if (!fs.existsSync(DATA_FILE)) return []
  return decrypt(fs.readFileSync(DATA_FILE, "utf8"))
}

function savePeople(people) {
  fs.mkdirSync(DATA_DIR, { recursive: true })

  const tempFile = `${DATA_FILE}.tmp`

  fs.writeFileSync(tempFile, encrypt(people), {
    encoding: "utf8",
    mode: 0o600
  })

  fs.renameSync(tempFile, DATA_FILE)
}

function errorMessage(error) {
  console.error("[registration] Error:", error)
}

export function registerCommands(bot) {
  bot.command("start", ctx =>
    ctx.reply("¡Bienvenido! Usa /add para registrar los datos de una persona.")
  )

  bot.command("help", ctx =>
    ctx.reply(
      "/add - Registrar una persona\n" +
      "/list - Ver las personas registradas (solo administrador)\n" +
      "/delete ID - Eliminar una persona (solo administrador)\n" +
      "/cancel - Cancelar el registro actual"
    )
  )

  bot.command("add", ctx => {
    states.set(ctx.from.id, { step: "name", data: {} })
    return ctx.reply("Introduce el nombre:")
  })

  bot.command("cancel", ctx => {
    states.delete(ctx.from.id)
    return ctx.reply("Registro cancelado.")
  })

  bot.command("list", async ctx => {
    if (!isAdmin(ctx)) {
      return ctx.reply("No tienes permiso para realizar esta acción.")
    }

    try {
      const people = readPeople()

      if (!people.length) {
        return ctx.reply("No hay personas registradas.")
      }

      return ctx.reply(
        people.map(person =>
          `ID: ${person.id}\nNombre: ${person.name} ${person.surname}\nNIE: ${person.nie}\nNacionalidad: ${person.nationality}`
        ).join("\n\n")
      )
    } catch (error) {
      errorMessage(error)
      return ctx.reply(
        "No se pudieron leer los datos. No se ha modificado ni eliminado ningún archivo."
      )
    }
  })

  bot.command("delete", async ctx => {
    if (!isAdmin(ctx)) {
      return ctx.reply("No tienes permiso para realizar esta acción.")
    }

    const id = String(ctx.match || "").trim()

    if (!id) {
      return ctx.reply("Indica el ID. Ejemplo: /delete a1b2c3d4")
    }

    try {
      const people = readPeople()
      const updated = people.filter(person => person.id !== id)

      if (updated.length === people.length) {
        return ctx.reply("No se encontró ninguna persona con ese ID.")
      }

      savePeople(updated)
      return ctx.reply("Persona eliminada correctamente.")
    } catch (error) {
      errorMessage(error)
      return ctx.reply(
        "No se pudo completar la eliminación. Los datos originales se han conservado."
      )
    }
  })

  bot.on("message:text", async ctx => {
    const state = states.get(ctx.from.id)
    if (!state) return

    const value = ctx.message.text.trim()

    if (!value || value.startsWith("/")) return

    if (state.step === "name") {
      state.data.name = value
      state.step = "surname"
      return ctx.reply("Introduce los apellidos:")
    }

    if (state.step === "surname") {
      state.data.surname = value
      state.step = "nie"
      return ctx.reply("Introduce el número de NIE:")
    }

    if (state.step === "nie") {
      state.data.nie = value.toUpperCase().replace(/\s+/g, "")
      state.step = "nationality"
      return ctx.reply("Introduce la nacionalidad:")
    }

    if (state.step === "nationality") {
      state.data.nationality = value

      try {
        const people = readPeople()

        const person = {
          id: crypto.randomUUID().slice(0, 8),
          name: state.data.name,
          surname: state.data.surname,
          nie: state.data.nie,
          nationality: state.data.nationality,
          createdAt: new Date().toISOString()
        }

        people.push(person)
        savePeople(people)

        states.delete(ctx.from.id)

        return ctx.reply(
          "Persona registrada correctamente.\n" +
          `Nombre: ${person.name} ${person.surname}\n` +
          `NIE: ${person.nie}\n` +
          `Nacionalidad: ${person.nationality}\n` +
          `ID: ${person.id}\n\n` +
          "Los datos se han guardado cifrados."
        )
      } catch (error) {
        errorMessage(error)

        return ctx.reply(
          "No se pudieron guardar los datos. El registro no se ha completado y el archivo existente no se ha sobrescrito. Contacta con el administrador antes de volver a intentarlo."
        )
      }
    }
  })
}
