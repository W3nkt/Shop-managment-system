// IMEI: 15 digits, the last one a Luhn check digit.
export function normalizeImei(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function isValidImei(raw: string): boolean {
  const imei = normalizeImei(raw);
  if (!/^\d{15}$/.test(imei)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = imei.charCodeAt(i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}
