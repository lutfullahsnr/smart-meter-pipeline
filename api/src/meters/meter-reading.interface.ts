// Bir akıllı sayaçtan gelen tek bir okuma.
// Interface bir "şablon"dur: değer değil, her alanın TİPİNİ tanımlar.
export interface MeterReading {
  meterId: string; // örn: "METER-001"
  voltage: number; // Volt, örn: 230.4
  current: number; // Amper, örn: 5.2
  powerKw: number; // Kilowatt, örn: 1.19
  timestamp: Date; // okumanın alındığı an
}
