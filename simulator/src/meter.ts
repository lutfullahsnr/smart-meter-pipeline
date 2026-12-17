// Kafka'ya gönderilen mesajın şekli. NestJS tarafındaki DTO ile birebir aynı olmalı:
// bu ikisi arasındaki "sözleşme"dir (contract).
export interface TelemetryMessage {
  meterId: string;
  voltage: number; // V
  current: number; // A
  powerKw: number; // kW
  timestamp: string; // ISO 8601, UTC  (JSON'da Date tipi yok → string)
}

const NOMINAL_VOLTAGE = 230; // Türkiye/Avrupa şebeke gerilimi
const ANOMALY_PROBABILITY = 0.02; // her okumada %2 ihtimalle anomali

// Tek bir sanal sayaç. Her sayacın kendine özgü bir "tüketim seviyesi" var
// ve akımı bu seviyenin etrafında yavaşça dalgalanıyor (random walk).
export class SimulatedMeter {
  private currentA: number;

  constructor(public readonly meterId: string) {
    this.currentA = randomBetween(2, 10); // ev/işyeri farkı gibi
  }

  read(now: Date): TelemetryMessage {
    // Akım her okumada ±0.5 A kayar, 0.5–20 A arasında kalır
    this.currentA = clamp(this.currentA + randomBetween(-0.5, 0.5), 0.5, 20);

    // Normal durumda gerilim 230 V ± 3 V civarında
    let voltage = NOMINAL_VOLTAGE + randomBetween(-3, 3);
    let current = this.currentA;

    // Arada bir kasıtlı anomali üret (Adım 6'da bunları yakalayacağız)
    if (Math.random() < ANOMALY_PROBABILITY) {
      const kind = Math.floor(Math.random() * 3);
      if (kind === 0) voltage = randomBetween(255, 270); // aşırı gerilim
      if (kind === 1) voltage = randomBetween(180, 200); // düşük gerilim
      if (kind === 2) current = randomBetween(40, 60); // ani güç sıçraması
    }

    return {
      meterId: this.meterId,
      voltage: round(voltage, 1),
      current: round(current, 2),
      powerKw: round((voltage * current) / 1000, 3), // P = V × I
      timestamp: now.toISOString(),
    };
  }
}

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
