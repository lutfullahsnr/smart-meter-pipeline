import { detectAnomalies, THRESHOLDS } from './anomaly-rules';
import type { MeterReading } from '../meters/meter-reading.interface';

// Test verisi üreten yardımcı: normal bir okuma, istenen alanları ezerek
function reading(overrides: Partial<MeterReading> = {}): MeterReading {
  return {
    meterId: 'METER-001',
    voltage: 230,
    current: 5,
    powerKw: 1.15,
    timestamp: new Date('2026-12-17T10:00:00Z'),
    ...overrides,
  };
}

// describe = test grubu, it = tek bir test senaryosu ("it should ..." diye okunur)
describe('detectAnomalies', () => {
  it('normal okumada anomali döndürmez', () => {
    expect(detectAnomalies(reading())).toEqual([]);
  });

  it('eşiğin üstündeki gerilimi OVERVOLTAGE olarak işaretler', () => {
    expect(detectAnomalies(reading({ voltage: 265.4 }))).toEqual([
      { type: 'OVERVOLTAGE', value: 265.4, threshold: THRESHOLDS.maxVoltage },
    ]);
  });

  it('eşiğin altındaki gerilimi UNDERVOLTAGE olarak işaretler', () => {
    expect(detectAnomalies(reading({ voltage: 190 }))).toEqual([
      { type: 'UNDERVOLTAGE', value: 190, threshold: THRESHOLDS.minVoltage },
    ]);
  });

  it('eşiğin üstündeki gücü POWER_SPIKE olarak işaretler', () => {
    expect(detectAnomalies(reading({ powerKw: 11.45 }))).toEqual([
      { type: 'POWER_SPIKE', value: 11.45, threshold: THRESHOLDS.maxPowerKw },
    ]);
  });

  // Sınır değer testi (boundary): hatalar en çok ">" ile ">=" karışıklığında çıkar
  it('tam eşik değerlerini anomali saymaz (sınır dahil normaldir)', () => {
    expect(detectAnomalies(reading({ voltage: THRESHOLDS.maxVoltage }))).toEqual([]);
    expect(detectAnomalies(reading({ voltage: THRESHOLDS.minVoltage }))).toEqual([]);
    expect(detectAnomalies(reading({ powerKw: THRESHOLDS.maxPowerKw }))).toEqual([]);
  });

  it('aynı okumada birden fazla anomaliyi birlikte döndürür', () => {
    const types = detectAnomalies(reading({ voltage: 260, powerKw: 13 })).map((a) => a.type);
    expect(types).toEqual(['OVERVOLTAGE', 'POWER_SPIKE']);
  });
});
