import { describe, expect, it } from "vitest";
import { remindersFor, type Moment } from "@/lib/notify/reminders";

const at = (h: number, m: number, over: Partial<Moment> = {}): Moment => ({
  day: "2027-01-05",
  minutes: h * 60 + m,
  mainTime: "15:00",
  paused: false,
  open: [{ title: "Grafi" }],
  startedToday: false,
  skippedYesterday: false,
  examToday: null,
  gym: null,
  gymSkipped: null,
  hobbies: [],
  recap: null,
  ...over,
});
const kind = (m: Moment) => remindersFor(m)[0]?.key.split(":")[0] ?? null;

describe("remindersFor", () => {
  it("avvisa prima, in ritardo e la sera", () => {
    expect(kind(at(14, 20))).toBeNull();
    expect(kind(at(14, 30))).toBe("prima");
    expect(kind(at(15, 5))).toBeNull();
    expect(kind(at(15, 30))).toBe("ritardo");
    expect(kind(at(18, 0))).toBeNull();
    expect(kind(at(21, 0))).toBe("sera");
  });
  it("ogni finestra dura almeno 30 minuti, il ritardo massimo del controllo", () => {
    for (const k of ["prima", "ritardo", "sera", "salto"]) {
      const n = Array.from({ length: 1440 }, (_, i) => kind(at(0, i, { skippedYesterday: true }))).filter((x) => x === k).length;
      expect(n, k).toBeGreaterThanOrEqual(30);
    }
  });
  it("tace se hai iniziato, finito, sei in pausa o è notte", () => {
    expect(kind(at(15, 30, { startedToday: true }))).toBeNull();
    expect(kind(at(21, 0, { open: [] }))).toBeNull();
    expect(kind(at(21, 0, { paused: true }))).toBeNull();
    expect(kind(at(23, 30))).toBeNull();
    expect(kind(at(5, 0, { mainTime: "05:30" }))).toBeNull();
  });
  it("il giorno dell'esame incoraggia e basta", () => {
    expect(kind(at(8, 0, { examToday: "Algoritmi", skippedYesterday: true }))).toBe("esame");
  });
});

describe("avvisi della palestra", () => {
  const kinds = (m: Moment) => remindersFor(m).map((r) => r.key.split(":")[0]);
  const gym = { title: "Giorno A", time: "18:00", started: false };
  it("avvisa prima, in ritardo e la sera, anche a chi non studia", () => {
    const only = { open: [], gym };
    expect(kinds(at(17, 30, only))).toEqual(["palestra-prima"]);
    expect(kinds(at(18, 30, only))).toEqual(["palestra-ritardo"]);
    expect(remindersFor(at(21, 0, only))[0]).toMatchObject({ title: "Manca ancora: Giorno A", email: true });
    for (let d = 1; d <= 3; d++) expect(remindersFor(at(21, 0, { ...only, day: `2027-01-0${d}` }))[0]!.body).not.toContain("ne hai due");
    expect(kinds(at(18, 30, { open: [], gym: { ...gym, started: true } }))).toEqual([]);
    expect(kinds(at(21, 0, { ...only, paused: true }))).toEqual([]);
  });
  it("alla stessa ora viene prima lo studio, e la sera un avviso solo per tutto", () => {
    expect(kinds(at(14, 30, { gym: { ...gym, time: "15:00" } }))).toEqual(["prima", "palestra-prima"]);
    expect(remindersFor(at(21, 0, { gym })).map((r) => r.title)).toEqual(["Mancano ancora 2 impegni"]);
  });
  it("la sera non ripete chi ha già il suo avviso né chi si allena tardi", () => {
    expect(kinds(at(21, 10, { open: [], gym: { ...gym, time: "20:45" } }))).toEqual(["palestra-ritardo"]);
    expect(remindersFor(at(21, 10, { gym: { ...gym, time: "20:45" } })).map((r) => r.title)).toEqual(["Non ti stai allenando", "Manca ancora: Grafi"]);
    expect(kinds(at(21, 0, { open: [], gym: { ...gym, time: "21:50" } }))).toEqual([]);
  });
  it("dopo un salto dice quando si recupera", () => {
    const body = (recoverOn: string | null) => remindersFor(at(9, 0, { open: [], gymSkipped: { recoverOn } }))[0]!.body;
    expect(body("2027-01-05")).toContain("Lo recuperi oggi.");
    expect(body("2027-01-07")).toContain("giovedì 7 gennaio");
    expect(body(null)).toBe("La serie è a zero.");
  });
  it("il giorno dell'esame non parla di palestra", () => {
    expect(kinds(at(9, 0, { examToday: "Algoritmi", gymSkipped: { recoverOn: null } }))).toEqual(["esame"]);
  });
});

describe("avvisi degli hobby", () => {
  const hobbies = [{ name: "Chitarra", missing: 90 }];
  const on = (day: string, h: number, over: Partial<Moment> = {}) => remindersFor(at(h, 30, { open: [], hobbies, day, ...over })).map((r) => r.body);
  it("solo il venerdì sera e la domenica mattina, se mancano ore", () => {
    expect(on("2027-01-08", 17)).toEqual(["Chitarra, 1 h 30 min."]);
    expect(on("2027-01-10", 10)).toEqual(["Chitarra, 1 h 30 min."]);
    expect(on("2027-01-09", 17)).toEqual([]);
    expect(on("2027-01-08", 17, { hobbies: [] })).toEqual([]);
    expect(on("2027-01-08", 17, { paused: true })).toEqual([]);
    expect(on("2027-01-08", 17, { examToday: "Algoritmi" })).toEqual([]);
  });
});

it("il riepilogo arriva solo il lunedì mattina", () => {
  const on = (day: string, h: number) => remindersFor(at(h, 30, { open: [], recap: "Hai retto lo studio.", day })).map((r) => r.url);
  expect(on("2027-01-11", 9)).toEqual(["/settimana"]);
  expect(on("2027-01-11", 14)).toEqual([]);
  expect(on("2027-01-12", 9)).toEqual([]);
});
