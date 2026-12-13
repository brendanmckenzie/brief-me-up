import { Client } from "basic-ftp";
import { XMLParser } from "fast-xml-parser";
import { Writable } from "stream";
import { ModuleHandler } from "..";

// ref: ftp://ftp.bom.gov.au/anon/gen/fwo/IDV10753.xml (Victorian precis forecasts)
const FTP_HOST = "ftp.bom.gov.au";
const FTP_PATH = "/anon/gen/fwo/IDV10753.xml";
const FTP_TIMEOUT_MS = 20_000;
const LOCATION_AAC = "VIC_PT042";
const LOCATION_NAME = "Melbourne";
const TIME_ZONE = "Australia/Melbourne";

type Node = Record<string, any>;

const downloadForecast = async (): Promise<string> => {
  const client = new Client(FTP_TIMEOUT_MS);
  const chunks: Buffer[] = [];
  try {
    await client.access({ host: FTP_HOST });
    await client.downloadTo(
      new Writable({
        write(chunk, _encoding, callback) {
          chunks.push(chunk);
          callback();
        },
      }),
      FTP_PATH
    );
  } catch (err) {
    throw new Error(
      `Failed to download BoM forecast from ftp://${FTP_HOST}${FTP_PATH}: ${
        err instanceof Error ? err.message : err
      }`
    );
  } finally {
    client.close();
  }
  return Buffer.concat(chunks).toString("utf8");
};

const toArray = (value: any): Node[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

// Calendar date (YYYY-MM-DD) in Melbourne, independent of the host's TZ.
const melbourneDate = (now: Date): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

const nextDate = (date: string): string => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

const textOf = (period: Node, type: string): string | undefined => {
  const text = toArray(period.text).find((t) => t["@_type"] === type);
  const value = text?.["#text"];
  return value === undefined ? undefined : String(value).trim();
};

const temperatureOf = (period: Node, type: string): number | undefined => {
  const element = toArray(period.element).find((e) => e["@_type"] === type);
  const value = element?.["#text"];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};

const format = (label: string, period: Node): string => {
  const min = temperatureOf(period, "air_temperature_minimum");
  const max = temperatureOf(period, "air_temperature_maximum");
  const tempRange = [
    min !== undefined ? `min: ${min}` : "",
    max !== undefined ? `max: ${max}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const chanceOfRain = textOf(period, "probability_of_precipitation");

  return [
    `**${label}**`,
    tempRange ? `(${tempRange})` : "",
    textOf(period, "precis") ?? "",
    chanceOfRain ? `Chance of rain: ${chanceOfRain}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
};

// Pure: turns the BoM XML and the current time into the markdown body.
export const buildForecast = (xml: string, now: Date): string => {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    isArray: (name) => ["area", "forecast-period", "element", "text"].includes(name),
  });
  const doc = parser.parse(xml);

  const areas = toArray(doc?.product?.forecast?.area);
  const area = areas.find((a) => a["@_aac"] === LOCATION_AAC);
  if (!area) {
    throw new Error(
      `BoM forecast has no location with aac ${LOCATION_AAC} (${LOCATION_NAME})`
    );
  }

  const periods = toArray(area["forecast-period"]);
  // start-time-local is e.g. 2026-12-14T04:00:00+11:00, so its first 10 characters
  // are the Melbourne calendar date the period belongs to.
  const periodFor = (date: string) =>
    periods.find((p) => String(p["@_start-time-local"]).slice(0, 10) === date);

  const today = melbourneDate(now);
  const todayPeriod = periodFor(today);
  if (!todayPeriod) {
    throw new Error(
      `BoM forecast for ${LOCATION_NAME} has no period for today (${today}); the file may be stale`
    );
  }
  const tomorrowPeriod = periodFor(nextDate(today));

  return [
    format(`Today in ${LOCATION_NAME}`, todayPeriod),
    tomorrowPeriod ? format(`Tomorrow in ${LOCATION_NAME}`, tomorrowPeriod) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
};

export const handler: ModuleHandler = async () => ({
  body: buildForecast(await downloadForecast(), new Date()),
});
