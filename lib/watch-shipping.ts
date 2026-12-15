/** Conservative carrier review bands for the UK preview. Never an insurance quote. */
export function carriageReview(amountPence: number | undefined | null) {
  if (!Number.isSafeInteger(amountPence) || !amountPence || amountPence <= 0) return {
    band: 'unknown', note: 'Confirm the invoice value before choosing a carrier.',
  } as const;
  if (amountPence > 500000) return {
    band: 'alternative', note: 'Above £5,000. Arrange specialist watch carriage and written cover both ways.',
  } as const;
  if (amountPence > 250000) return {
    band: 'review', note: 'Above £2,500. Check carrier acceptance and separate watch cover both ways.',
  } as const;
  return {
    band: 'standard', note: 'Confirm watch cover and compensation level for both journeys.',
  } as const;
}
