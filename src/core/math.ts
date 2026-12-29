/** Shared numeric and statistical helpers used across keystroke and mouse pipelines. */

export function clip(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

export function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

export function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

export function stdPop(arr: number[]): number {
  if (arr.length === 0) return 0;
  const m = mean(arr);
  let sumSq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - m;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / arr.length);
}

export function varianceSample(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  let sumSq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - m;
    sumSq += d * d;
  }
  return sumSq / (arr.length - 1);
}

export function stdSample(arr: number[]): number {
  return Math.sqrt(varianceSample(arr));
}

export function cvPop(arr: number[]): number {
  const m = mean(arr);
  return m > 0 ? stdPop(arr) / m : 0;
}

export function cvSample(values: number[], eps = 1e-9): number {
  if (values.length <= 1) return 0;
  const m = mean(values);
  if (Math.abs(m) <= eps) return 0;
  return stdSample(values) / (Math.abs(m) + eps);
}
