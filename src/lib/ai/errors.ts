import { APICallError, NoObjectGeneratedError, NoOutputGeneratedError, RetryError } from "ai";

export type AiFailure = "non_collegata" | "chiave" | "credito" | "limite" | "formato" | "irraggiungibile";

export const AI_MESSAGES: Record<AiFailure, string> = {
  non_collegata: "Non hai collegato nessuna AI. Collegala dalle impostazioni.",
  chiave: "La tua AI ha rifiutato la chiave. Ricollegala dalle impostazioni.",
  credito: "Il credito della tua AI è finito. Ricaricalo o scegli un modello gratuito.",
  limite: "Hai finito le richieste della tua AI per ora. Riprova più tardi o cambia modello.",
  formato: "La tua AI ha risposto in modo inutilizzabile. Riprova o cambia modello.",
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
    if (error.statusCode === 401 || error.statusCode === 403) return new AiError("chiave");
    if (error.statusCode === 402) return new AiError("credito");
    if (error.statusCode === 429) return new AiError("limite");
  }
  return new AiError("irraggiungibile");
}
