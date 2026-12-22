/** Database separato: i test lo svuotano. */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://lockin:lockin@127.0.0.1:5432/lockin_test";
