import { APICallError, NoObjectGeneratedError, NoOutputGeneratedError, RetryError } from "ai";

export type AiFailure = "non_collegata" | "chiave" | "credito" | "limite" | "modello" | "rifiutata" | "formato" | "lenta" | "irraggiungibile";

export const AI_MESSAGES: Record<AiFailure, string> = {
  non_collegata: "Non hai collegato nessuna AI. Collegala dalle impostazioni.",
  chiave: "La tua AI ha rifiutato la chiave. Ricollegala dalle impostazioni.",
  credito: "Il credito della tua AI è finito. Ricaricalo o scegli un modello gratuito.",
  limite: "Hai finito le richieste della tua AI per ora. Riprova più tardi o cambia modello.",
  modello: "Questo modello non esiste o la tua chiave non può usarlo. Cambia modello.",
  rifiutata: "La tua AI ha rifiutato la richiesta. Controlla che il tuo account sia attivo, o cambia modello.",
  formato: "La tua AI ha risposto in modo inutilizzabile. Riprova o cambia modello.",
  lenta: "La tua AI ci mette troppo. La chiave può essere giusta: riprova tra poco o cambia modello.",
  irraggiungibile: "La tua AI non risponde. Riprova tra poco.",
};

export class AiError extends Error {
  constructor(readonly kind: AiFailure) {
    super(AI_MESSAGES[kind]);
  }
}

export function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (RetryError.isInstance(error)) return toAiError(error.lastError);
  if (NoObjectGeneratedError.isInstance(error) || NoOutputGeneratedError.isInstance(error)) return new AiError("formato");
  if (APICallError.isInstance(error)) {
    // Solo il codice: il corpo può contenere materiali dell'utente o pezzi di chiave.
    console.warn("AI: risposta", error.statusCode);
    if (error.statusCode === 400 && error.responseBody?.includes("API_KEY_INVALID")) return new AiError("chiave");
    // Anthropic segnala il credito finito con un 400.
    if (error.statusCode === 400 && error.responseBody?.includes("credit balance is too low")) return new AiError("credito");
    if (error.statusCode === 401 || error.statusCode === 403) return new AiError("chiave");
    if (error.statusCode === 402) return new AiError("credito");
    if (error.statusCode === 429) return new AiError("limite");
    if (error.statusCode === 404) return new AiError("modello");
    if (error.statusCode === 400) return new AiError("rifiutata");
    return new AiError("irraggiungibile");
  }
  const name = error instanceof Error ? error.name : typeof error;
  console.warn("AI: errore", name);
  return new AiError(name === "TimeoutError" || name === "AbortError" ? "lenta" : "irraggiungibile");
}
