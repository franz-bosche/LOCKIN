import { handleSchedule } from "@vercel/schedules";
import { runTick } from "@/lib/notify/tick";

export const maxDuration = 300;

// Privata su Vercel: il trigger in vercel.json la rende raggiungibile solo dallo scheduler.
export const POST = handleSchedule(async () => {
  console.log("controllo periodico", await runTick());
});
