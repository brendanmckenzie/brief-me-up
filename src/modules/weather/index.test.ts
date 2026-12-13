import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { buildForecast } from "./index";

const fixture = fs.readFileSync(
  path.join(__dirname, "fixtures", "bom-vic.xml"),
  "utf8"
);

// 20:00 UTC is 07:00 AEDT on 2026-12-14
const aedtMorning = new Date("2026-12-13T20:00:00Z");

describe("buildForecast", () => {
  it("formats today and tomorrow for Melbourne", () => {
    assert.equal(
      buildForecast(fixture, aedtMorning),
      [
        "**Today in Melbourne** (max: 25) Partly cloudy. Chance of rain: 10%.",
        "**Tomorrow in Melbourne** (min: 15, max: 22) Mostly sunny. Chance of rain: 5%.",
      ].join("\n\n")
    );
  });

  it("omits a missing minimum", () => {
    const body = buildForecast(fixture, aedtMorning);
    assert.doesNotMatch(body.split("\n\n")[0], /min/);
  });

  it("shows a temperature of 0", () => {
    const xml = fixture
      .replace('"air_temperature_maximum" units="Celsius">25<', '"air_temperature_maximum" units="Celsius">0<')
      .replace('"air_temperature_minimum" units="Celsius">15<', '"air_temperature_minimum" units="Celsius">0<');
    const body = buildForecast(xml, aedtMorning);
    assert.match(body, /\*\*Today in Melbourne\*\* \(max: 0\)/);
    assert.match(body, /\*\*Tomorrow in Melbourne\*\* \(min: 0, max: 22\)/);
  });

  it("returns only today when tomorrow is missing", () => {
    const body = buildForecast(fixture, new Date("2026-12-15T20:00:00Z"));
    assert.match(body, /^\*\*Today in Melbourne\*\* \(min: 14, max: 25\) Cloudy\./);
    assert.doesNotMatch(body, /Tomorrow/);
  });

  it("throws when the file is stale", () => {
    assert.throws(
      () => buildForecast(fixture, new Date("2026-12-17T20:00:00Z")),
      /no period for today \(2026-12-18\)/
    );
  });

  it("throws when Melbourne is missing", () => {
    const xml = fixture.replace('aac="VIC_PT042"', 'aac="VIC_PT999"');
    assert.throws(() => buildForecast(xml, aedtMorning), /VIC_PT042/);
  });

  it("picks the Melbourne date at 20:00 UTC during AEDT", () => {
    // 2026-12-13T20:00Z is 07:00 on 2026-12-14 in Melbourne
    assert.match(buildForecast(fixture, aedtMorning), /^\*\*Today in Melbourne\*\* \(max: 25\)/);
  });

  it("picks the Melbourne date at 20:00 UTC during AEST", () => {
    // 2026-06-13T20:00Z is 06:00 on 2026-06-14 in Melbourne (+10:00)
    const xml = fixture.replaceAll("2026-12-", "2026-06-").replaceAll("+11:00", "+10:00");
    const body = buildForecast(xml, new Date("2026-06-13T20:00:00Z"));
    assert.match(body, /^\*\*Today in Melbourne\*\* \(max: 25\)/);
    assert.match(body, /\*\*Tomorrow in Melbourne\*\* \(min: 15, max: 22\)/);
  });
});
