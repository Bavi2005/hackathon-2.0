// Plain-language presentation of the two transparent decision metrics:
//
//   Decision Stability  - how far the final decision score sits from the
//                         approval threshold (a separation measure).
//   Data Quality        - whether the required financial inputs were supplied
//                         and are usable.
//
// Hard rule: neither of these is an AI/ML probability, a confidence score or a
// prediction of correctness. The wording here never says "confidence", "likely"
// or "probability", because the engine is rule-based and nothing is calibrated.

// Approval threshold and the separation at which stability reaches 100%.
// Mirrors APPROVAL_THRESHOLD / STABILITY_FULL_MARGIN in ai agent/xai_agent.py.
export const APPROVAL_THRESHOLD = 55;
export const STABILITY_FULL_MARGIN = 20;

export type StabilityBand = 'high' | 'moderate' | 'low' | 'unknown';

export type StabilityBandInfo = {
	band: StabilityBand;
	label: string;
	/** Short explanation of what the percentage means. */
	explanation: string;
	/** Tailwind classes: text, background, border, solid dot for the indicator. */
	color: string;
	bg: string;
	border: string;
	dot: string;
};

/**
 * The four explanations required by policy. Each states what the number means,
 * never that it is a model prediction.
 */
export const STABILITY_EXPLANATIONS: Record<StabilityBand, string> = {
	high: 'The decision score is sufficiently separated from the approval threshold.',
	moderate: 'The decision score has moderate separation from the approval threshold.',
	low: 'The decision score is close to the approval threshold and requires careful review.',
	unknown: 'Decision stability is not available because no decision score was produced.',
};

export function classifyStability(pct: number | null | undefined): StabilityBand {
	if (typeof pct !== 'number' || !isFinite(pct)) return 'unknown';
	if (pct >= 75) return 'high';
	if (pct >= 50) return 'moderate';
	return 'low';
}

/** Full band metadata (label, wording, colours) for a stability percentage. */
export function describeStability(pct: number | null | undefined): StabilityBandInfo {
	const band = classifyStability(pct);
	const explanation = STABILITY_EXPLANATIONS[band];
	switch (band) {
		case 'high':
			return { band, label: 'High stability', explanation, color: 'text-emerald-400', bg: 'bg-emerald-500/15', border: 'border-emerald-500/40', dot: 'bg-emerald-400' };
		case 'moderate':
			return { band, label: 'Moderate stability', explanation, color: 'text-orange-400', bg: 'bg-orange-500/15', border: 'border-orange-500/40', dot: 'bg-orange-400' };
		case 'low':
			return { band, label: 'Low stability', explanation, color: 'text-red-400', bg: 'bg-red-500/15', border: 'border-red-500/40', dot: 'bg-red-400' };
		default:
			return { band, label: 'Not assessed', explanation, color: 'text-amber-500/70', bg: 'bg-amber-500/15', border: 'border-amber-500/40', dot: 'bg-amber-500' };
	}
}

export type DataQualityBand = 'complete' | 'incomplete' | 'unknown';

export type DataQualityInfo = {
	band: DataQualityBand;
	label: string;
	explanation: string | null;
	color: string;
	bg: string;
	border: string;
	dot: string;
};

/**
 * Data completeness status. `quality` is the backend data-quality report:
 * { valid, quality_level, missing_fields, invalid_fields, fields }.
 * An application with no report is treated as "not reported" (never guessed).
 */
export function describeDataQuality(quality: any): DataQualityInfo {
	if (!quality || typeof quality !== 'object') {
		return {
			band: 'unknown',
			label: 'Not reported',
			explanation: null,
			color: 'text-amber-500/70', bg: 'bg-amber-500/15', border: 'border-amber-500/40', dot: 'bg-amber-500',
		};
	}

	const complete = quality.valid === true || quality.quality_level === 'complete';
	if (complete) {
		return {
			band: 'complete',
			label: 'Complete',
			explanation: 'All required financial information was provided and is valid.',
			color: 'text-emerald-400', bg: 'bg-emerald-500/15', border: 'border-emerald-500/40', dot: 'bg-emerald-400',
		};
	}

	return {
		band: 'incomplete',
		label: 'Incomplete',
		explanation: 'Insufficient financial information to produce a reliable automated recommendation.',
		color: 'text-orange-400', bg: 'bg-orange-500/15', border: 'border-orange-500/40', dot: 'bg-orange-400',
	};
}

/** Missing / invalid field messages from a data-quality report, for display. */
export function dataQualityIssues(quality: any): { field: string; label: string; message: string }[] {
	const fields = quality?.fields;
	if (!fields || typeof fields !== 'object') return [];
	return Object.values(fields)
		.filter((f: any) => f && !f.valid)
		.map((f: any) => ({
			field: f.field,
			label: f.label || f.field,
			message: f.message || `${f.label || f.field} is missing or invalid.`,
		}));
}

/** Percentage width (0..100) for the stability bar. */
export function stabilityBarWidth(pct: number | null | undefined): number {
	if (typeof pct !== 'number' || !isFinite(pct)) return 0;
	return Math.max(0, Math.min(100, pct));
}

/**
 * Data-quality bar: backend reports a validity ratio in 0..1. Normalise even if
 * a caller already scaled it to 0..100, and keep it inside 0..100.
 */
export function dataQualityBarWidth(quality: any): number {
	const ratio = quality?.validity_ratio;
	if (typeof ratio !== 'number' || !isFinite(ratio)) return 0;
	const pct = ratio <= 1 ? ratio * 100 : ratio;
	return Math.max(0, Math.min(100, Math.round(pct)));
}
