/** Errore da mostrare così com'è a chi usa l'app. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
