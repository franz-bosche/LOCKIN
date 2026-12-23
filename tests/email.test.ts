import { afterEach, expect, it, vi } from "vitest";

const send = vi.fn();
const create = vi.fn((_: unknown) => ({ sendMail: send }));
vi.mock("nodemailer", () => ({ default: { createTransport: (o: unknown) => create(o) } }));

const mail = { to: "studente@example.com", subject: "Entra", text: "Ciao", action: { label: "Entra", url: "https://x.it" }, footer: "Fine" };

async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const k of ["RESEND_API_KEY", "EMAIL_FROM", "GMAIL_USER", "GMAIL_APP_PASSWORD", "LOCKIN_MAIL_DIR"]) vi.stubEnv(k, env[k] ?? "");
  return { ...(await import("@/lib/env")), ...(await import("@/lib/notify/email")) };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it("con Gmail spedisce dalla casella indicata, togliendo gli spazi dalla password", async () => {
  const { emailVia, sendMail } = await load({ GMAIL_USER: "lock@gmail.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" });
  expect(emailVia).toBe("Gmail");
  await sendMail(mail);
  expect(create.mock.calls[0]![0]).toMatchObject({ host: "smtp.gmail.com", secure: true, auth: { user: "lock@gmail.com", pass: "abcdefghijklmnop" } });
  expect(send.mock.calls[0]![0]).toMatchObject({ from: { name: "Lock In", address: "lock@gmail.com" }, to: mail.to, subject: "Entra" });
});

it("se Gmail rifiuta, l'errore non contiene indirizzi", async () => {
  const { sendMail } = await load({ GMAIL_USER: "lock@gmail.com", GMAIL_APP_PASSWORD: "x" });
  send.mockRejectedValueOnce(Object.assign(new Error("535 studente@example.com"), { code: "EAUTH" }));
  await expect(sendMail(mail)).rejects.toThrow(/^Email non inviata: EAUTH$/);
});

it("Resend ha la precedenza e senza niente le email sono spente", async () => {
  expect((await load({ RESEND_API_KEY: "r", EMAIL_FROM: "a@b.it", GMAIL_USER: "g", GMAIL_APP_PASSWORD: "p" })).emailVia).toBe("Resend");
  expect((await load({ GMAIL_USER: "solo-indirizzo" })).emailEnabled).toBe(false);
});
