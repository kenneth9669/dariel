const DEFAULT_CURRENCY = "PHP";
const DEFAULT_TIMEZONE = "Asia/Manila";

export function formatCurrency(
  amount: number,
  currencyCode: string = DEFAULT_CURRENCY
): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: currencyCode,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatBusinessDateTime(
  isoTimestamp: string | Date,
  timezone: string = DEFAULT_TIMEZONE
): string {
  const date =
    typeof isoTimestamp === "string" ? new Date(isoTimestamp) : isoTimestamp;

  return new Intl.DateTimeFormat("en-PH", {
    timeZone: timezone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatBusinessDate(
  isoTimestamp: string | Date = new Date(),
  timezone: string = DEFAULT_TIMEZONE
): string {
  const date =
    typeof isoTimestamp === "string" ? new Date(isoTimestamp) : isoTimestamp;

  return new Intl.DateTimeFormat("en-PH", {
    timeZone: timezone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}
