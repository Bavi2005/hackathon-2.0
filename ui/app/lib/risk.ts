// Single source of truth for Risk Score across the Audit Console and Customer view.
//
// Backend contract (ai agent/xai_agent.py -> fast_decision):
//   score          = approval score 0..100 (starts at 50, weighted rules)
//   risk_score     = 100 - score      (0 = lowest risk, 100 = highest risk)
//   confidence     = null             (the old score-derived formula was removed)
//
// For loan cases the backend also reports two transparent metrics instead of
// a "model confidence" percentage:
//   data_quality       = { status, valid, quality_level, validity_ratio, fields }
//   decision_stability = { level, agreement_ratio, checks_run, sensitivity_points }
//
// Every UI that shows a risk score must go through getRiskScore() so the
// number can never disagree between panels.

export type RiskScore = {
	/** 0..100, where 0 = lowest risk and 100 = highest risk. null if unavailable. */
	value: number | null;
	/** true only if the value came from the backend model rather than a fallback. */
	hasValue: boolean;
};

/**
 * Normalised risk score for a case's `ai_result`.
 * - Prefers the backend's `key_metrics.risk_score`.
 * - Fallback: derives it from the approval score implied by `approval_probability`
 *   (risk = 100 - approval%), so the two fields always agree.
 */
export function getRiskScore(aiResult: any): RiskScore {
	const raw = aiResult?.key_metrics?.risk_score;
	if (typeof raw === 'number' && !isNaN(raw)) {
		return { value: Math.max(0, Math.min(100, Math.round(raw))), hasValue: true };
	}
	const prob = aiResult?.key_metrics?.approval_probability;
	if (typeof prob === 'number' && !isNaN(prob)) {
		return { value: Math.max(0, Math.min(100, Math.round(100 - prob * 100))), hasValue: true };
	}
	return { value: null, hasValue: false };
}

/** True when the reasoning text embeds a "Risk score: N/100" claim (raw, unnormalised). */
export function hasEmbeddedRiskClaim(text: string | undefined | null): boolean {
	return !!text && /risk score\s*:\s*\d/i.test(text);
}

/** Strip the raw "Risk score: N/100." claim from reasoning text so it isn't shown twice. */
export function stripRiskClaim(text: string | undefined | null): string {
	if (!text) return '';
	return text.replace(/\.?\s*Risk score:\s*\d+\s*\/\s*100\.?/i, '').trim();
}

export type DataQuality = {
	status: string;
	valid: boolean;
	quality_level: string;
	validity_ratio: number;
	fields?: Record<string, { field: string; label: string; provided: boolean; valid: boolean; value: number | null; issue: string | null; message: string | null }>;
};

export type DecisionStability = {
	level: string;
	agreement_ratio: number | null;
	checks_run: number;
	sensitivity_points: number;
	checks?: { changes: Record<string, number>; status: string; risk_score: number }[];
};

/** Normalised data-quality report for a loan case (null when not reported). */
export function getDataQuality(aiResult: any): DataQuality | null {
	const dq = aiResult?.data_quality;
	if (!dq || typeof dq !== 'object') return null;
	return dq as DataQuality;
}

/** Normalised decision-stability report for a loan case (null when not reported). */
export function getDecisionStability(aiResult: any): DecisionStability | null {
	const ds = aiResult?.decision_stability;
	if (!ds || typeof ds !== 'object') return null;
	return ds as DecisionStability;
}

/** True when the engine withheld a recommendation because required data was missing/invalid. */
export function isInsufficientData(aiResult: any): boolean {
	const status = String(aiResult?.decision?.status || '').toUpperCase();
	return status === 'INSUFFICIENT_DATA' || status === 'VALIDATION_ERROR';
}

export function dataQualityTone(level: string | null | undefined) {
	const l = (level || '').toLowerCase();
	if (l === 'complete') return { label: 'Complete', color: 'text-emerald-400', bg: 'bg-emerald-500/15', border: 'border-emerald-500/40', dot: 'bg-emerald-400' };
	if (l === 'partial') return { label: 'Partial', color: 'text-orange-400', bg: 'bg-orange-500/15', border: 'border-orange-500/40', dot: 'bg-orange-400' };
	if (l === 'poor') return { label: 'Poor', color: 'text-red-400', bg: 'bg-red-500/15', border: 'border-red-500/40', dot: 'bg-red-400' };
	return { label: 'Unavailable', color: 'text-amber-500/60', bg: 'bg-amber-500/15', border: 'border-amber-500/40', dot: 'bg-amber-500' };
}

export function stabilityTone(level: string | null | undefined) {
	const l = (level || '').toLowerCase();
	if (l === 'stable') return { label: 'Stable', color: 'text-emerald-400', bg: 'bg-emerald-500/15', border: 'border-emerald-500/40', dot: 'bg-emerald-400' };
	if (l === 'mostly_stable') return { label: 'Mostly Stable', color: 'text-emerald-300', bg: 'bg-emerald-500/10', border: 'border-emerald-500/30', dot: 'bg-emerald-300' };
	if (l === 'borderline') return { label: 'Borderline', color: 'text-orange-400', bg: 'bg-orange-500/15', border: 'border-orange-500/40', dot: 'bg-orange-400' };
	if (l === 'unstable') return { label: 'Unstable', color: 'text-red-400', bg: 'bg-red-500/15', border: 'border-red-500/40', dot: 'bg-red-400' };
	return { label: 'Undetermined', color: 'text-amber-500/60', bg: 'bg-amber-500/15', border: 'border-amber-500/40', dot: 'bg-amber-500' };
}

export function riskTone(value: number | null) {
	if (value === null) return { label: 'Unavailable', color: 'text-amber-500/60', bg: 'bg-amber-500/15', border: 'border-amber-500/40', dot: 'bg-amber-500' };
	if (value >= 70) return { label: 'High Risk', color: 'text-red-400', bg: 'bg-red-500/15', border: 'border-red-500/40', dot: 'bg-red-400' };
	if (value >= 40) return { label: 'Moderate Risk', color: 'text-orange-400', bg: 'bg-orange-500/15', border: 'border-orange-500/40', dot: 'bg-orange-400' };
	return { label: 'Low Risk', color: 'text-emerald-400', bg: 'bg-emerald-500/15', border: 'border-emerald-500/40', dot: 'bg-emerald-400' };
}
