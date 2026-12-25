import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "appointments.enc");

function getKey() {
  const value = process.env.DATA_ENCRYPTION_KEY;

  if (!value || !/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error("DATA_ENCRYPTION_KEY غير صالح");
  }

  return Buffer.from(value, "hex");
}

function readAll() {
  if (!fs.existsSync(DATA_FILE)) return [];

  const encrypted = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getKey(),
    Buffer.from(encrypted.iv, "hex")
  );

  decipher.setAuthTag(Buffer.from(encrypted.tag, "hex"));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encrypted.data, "hex")),
    decipher.final()
  ]);

  return JSON.parse(decrypted.toString("utf8"));
}

function saveAll(requests) {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);

  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(requests), "utf8"),
    cipher.final()
  ]);

  const result = {
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
    data: encrypted.toString("hex")
  };

  const tempFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(result), "utf8");
  fs.renameSync(tempFile, DATA_FILE);
}

export function readAppointmentRequests() {
  return readAll();
}

export function createAppointmentRequest(personId, appointment) {
  const requests = readAll();

  const request = {
    id: crypto.randomUUID().slice(0, 8),
    personId,
    office: appointment.office,
    date: appointment.date,
    time: appointment.time,
    status: "pending_approval",
    createdAt: new Date().toISOString()
  };

  requests.push(request);
  saveAll(requests);

  return request;
}

export function approveAppointmentRequest(id) {
  const requests = readAll();
  const request = requests.find(item => item.id === id);

  if (!request || request.status !== "pending_approval") {
    return null;
  }

  request.status = "approved";
  request.approvedAt = new Date().toISOString();

  saveAll(requests);
  return request;
}

export function rejectAppointmentRequest(id) {
  const requests = readAll();
  const request = requests.find(item => item.id === id);

  if (!request || request.status !== "pending_approval") {
    return false;
  }

  request.status = "rejected";
  saveAll(requests);

  return true;
}
