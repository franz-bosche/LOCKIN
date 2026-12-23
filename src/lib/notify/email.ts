import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import nodemailer from "nodemailer";
import { Resend } from "resend";
import { baseUrl, emailVia, mailDir } from "../env";

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type Mail = { to: string; subject: string; text: string; action: { label: string; url: string }; footer: string };

function html({ subject, text, action, footer }: Mail) {
  return `<!doctype html><html lang="it"><body style="margin:0;background:#1c0a0e;color:#f6e9e4;font-family:Arial,sans-serif">
<div style="max-width:480px;margin:0 auto;padding:40px 24px">
<h1 style="font-size:30px;line-height:1.1;margin:0 0 16px">${escape(subject)}</h1>
<p style="font-size:17px;line-height:1.5;margin:0 0 28px">${escape(text)}</p>
<a href="${escape(action.url)}" style="display:inline-block;background:#f6e9e4;color:#1c0a0e;padding:16px 24px;font-weight:bold;text-decoration:none">${escape(action.label)}</a>
<p style="font-size:13px;line-height:1.5;color:#c9a9a4;margin:36px 0 0">${escape(footer)}</p>
</div></body></html>`;
}

export async function sendMail(mail: Mail) {
  if (mailDir) {
    await mkdir(mailDir, { recursive: true });
    await writeFile(join(mailDir, `${encodeURIComponent(mail.to)}.json`), JSON.stringify(mail));
    return;
  }
  const message = {
    to: mail.to,
    subject: mail.subject,
    text: `${mail.text}\n\n${mail.action.label}: ${mail.action.url}\n\n${mail.footer}`,
    html: html(mail),
  };
  if (emailVia === "Gmail") {
    const user = process.env.GMAIL_USER!.trim();
    // Google mostra la password a gruppi di quattro lettere: gli spazi non ne fanno parte.
    const pass = process.env.GMAIL_APP_PASSWORD!.replace(/\s/g, "");
    const gmail = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
    try {
      await gmail.sendMail({ ...message, from: { name: "Lock In", address: user } });
    } catch (error) {
      // Solo il codice: il messaggio completo può contenere l'indirizzo di chi riceve.
      throw new Error(`Email non inviata: ${(error as { code?: string }).code ?? "errore"}`);
    }
    return;
  }
  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({ ...message, from: process.env.EMAIL_FROM! });
  if (error) throw new Error(`Email non inviata: ${error.message}`);
}

export const reminderFooter = () => `Puoi spegnere queste email da ${baseUrl()}/impostazioni`;
