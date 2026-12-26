/** Finds what each column of a dataset is, from its name and type (pure, unit-tested). */

export interface ColumnRoles {
  /** Numeric columns worth plotting: no axis, no coordinates, no identifiers. */
  series: string[];
  indoorTemp: string;
  outdoorTemp: string;
  rh: string;
  /** Measured / simulated pair for the calibration tab; empty when the data hold none. */
  measured: string;
  simulated: string;
}

/** Words of a column name: "Outdoor_AirTemperature" → outdoor, air, temperature. */
export function nameTokens(name: string): string[] {
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9àèéìòù]+/)
    .filter(Boolean);
}

const has = (re: RegExp) => (name: string) => nameTokens(name).some(tk => re.test(tk));

export const isIdentifier = has(/^(id|ids|uuid|guid|cod|code|codice|key|index|idx|name|nome|label|zone|zona|sez|foglio|particella|cap|zip)$/);
/** Calendar parts stored as numbers. */
const isCalendar = has(/^(year|month|day|hour|minute|second|weekday|dow|doy|week|anno|mese|giorno|ora|minuto)$/);
export const isTemperature = has(/^(temp|temps|temperature|temperatura|tair|top|tin|tout|text|ta|ti|te|tdb|t)$/);
const isOutdoor = has(/^(out|outdoor|outside|external|exterior|ext|esterna|esterno|ambient|amb|weather|meteo|tout|text|te)$/);
const isIndoor = has(/^(in|indoor|inside|internal|interior|int|interna|interno|room|top|tin|operative|zone)$/);
const isSimulated = has(/^(sim|simulated|simulation|pred|predicted|model|modelled|modeled|eplus|energyplus)$/);
export const isHumidity = has(/^(rh|ur|hum|humidity|humid|umidita|umidità|relhum|relativehumidity)$/);
export const isEnergy = has(/^(power|energy|energia|potenza|kw|kwh|mwh|wh|demand|load|consumption|consumi|consumo|gas|elec|electric|electricity|heating|cooling)$/);
/** Temperatures of plant, not of rooms or outdoor air. */
const isPlant = has(/^(supply|return|water|liquid|coil|flow|mandata|ritorno|acqua|setpoint|set|sp|dew|dewpoint|surface|wall|ahu|hvac|duct|tank)$/);

export const isRoomTemperature = (c: string) => isTemperature(c) && !isHumidity(c) && !isOutdoor(c) && !isPlant(c);

export function detectColumnRoles(columns: string[], isNumeric: (name: string) => boolean, exclude: string[] = []): ColumnRoles {
  const numeric = columns.filter(c => isNumeric(c) && !exclude.includes(c));
  const useful = numeric.filter(c => isTemperature(c) || isHumidity(c) || isEnergy(c) || (!isIdentifier(c) && !isCalendar(c)));
  const series = useful.length > 0 ? useful : numeric;
  const temps = series.filter(c => isTemperature(c) && !isHumidity(c) && !isSimulated(c));
  const roomTemps = temps.filter(c => !isOutdoor(c));
  const airTemps = roomTemps.filter(c => !isPlant(c));
  const indoorTemp = airTemps.find(isIndoor) ?? airTemps[0] ?? roomTemps[0] ?? series[0] ?? '';
  const outdoorTemp = temps.find(c => isOutdoor(c) && !isPlant(c)) ?? temps.find(isOutdoor) ?? '';
  const rhs = series.filter(c => isHumidity(c) && !isSimulated(c));
  const rh = rhs.find(c => isIndoor(c)) ?? rhs.find(c => !isOutdoor(c)) ?? rhs[0] ?? '';

  // A simulated column and the measured one with the same words.
  let measured = '', simulated = '';
  const bare = (c: string) => nameTokens(c).filter(tk => !/^(sim|simulated|simulation|pred|predicted|model|modelled|modeled|eplus|energyplus|meas|measured|real|obs|observed)$/.test(tk)).join(' ');
  for (const s of series.filter(isSimulated)) {
    const m = series.find(c => !isSimulated(c) && bare(c) === bare(s));
    if (m) {
      // Energy pairs first: the acceptance criteria are defined for them.
      if (!measured || (isEnergy(m) && !isEnergy(measured))) { measured = m; simulated = s; }
    }
  }
  return { series, indoorTemp, outdoorTemp, rh, measured, simulated };
}

/** Unit and reference threshold proposed in the statistics table. */
export function suggestUnit(name: string): { unit: string; threshold: number | null } {
  const words = nameTokens(name);
  if (isHumidity(name)) return { unit: '%', threshold: 70 };
  if (isTemperature(name)) return { unit: '°C', threshold: isOutdoor(name) || isPlant(name) ? null : 26 };
  if (words.includes('co2') && !words.some(w => /^emission/.test(w) || /^emissioni/.test(w))) return { unit: 'ppm', threshold: 1000 };
  if (words.includes('kwh') || words.includes('energy') || words.includes('energia')) return { unit: 'kWh', threshold: null };
  if (words.includes('kw') || words.includes('power') || words.includes('potenza')) return { unit: 'kW', threshold: null };
  return { unit: '-', threshold: null };
}
