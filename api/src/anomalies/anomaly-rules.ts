import type { MeterReading } from '../meters/meter-reading.interface';

// Literal union type: sadece bu 3 değerden biri olabilir (C#'taki enum gibi). Adım 2'de bahsetmiştik.
export type AnomalyType = 'OVERVOLTAGE' | 'UNDERVOLTAGE' | 'POWER_SPIKE';

export interface DetectedAnomaly {
  type: AnomalyType;
  value: number; // ölçülen değer
  threshold: number; // aşılan sınır
}

// Eşikler: EN 50160 standardı, alçak gerilim şebekesinde 230 V ±%10'u kabul edilebilir sayar.
// POWER_SPIKE: tipik bir konut sigortası 32 A → 230 V × 32 A ≈ 7.4 kW üstü olağan dışı.
export const THRESHOLDS = {
  maxVoltage: 253, // 230 × 1.10
  minVoltage: 207, // 230 × 0.90
  maxPowerKw: 7.4,
} as const;

// SAF fonksiyon: veritabanı yok, Kafka yok, DI yok. Girdi → çıktı.
// Bu sayede test etmek çok kolay (Adım 7'de ilk unit testimiz bu olacak).
export function detectAnomalies(reading: MeterReading): DetectedAnomaly[] {
  const anomalies: DetectedAnomaly[] = [];

  if (reading.voltage > THRESHOLDS.maxVoltage) {
    anomalies.push({ type: 'OVERVOLTAGE', value: reading.voltage, threshold: THRESHOLDS.maxVoltage });
  }
  if (reading.voltage < THRESHOLDS.minVoltage) {
    anomalies.push({ type: 'UNDERVOLTAGE', value: reading.voltage, threshold: THRESHOLDS.minVoltage });
  }
  if (reading.powerKw > THRESHOLDS.maxPowerKw) {
    anomalies.push({ type: 'POWER_SPIKE', value: reading.powerKw, threshold: THRESHOLDS.maxPowerKw });
  }

  return anomalies;
}
