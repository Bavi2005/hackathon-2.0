// Single source of truth for Risk Score across the Audit Console and Customer view.
//
// Backend contract (ai agent/xai_agent.py -> fast_decision):
//   score          = approval score 0..100 (starts at 50, weighted rules)
//   risk_score     = 100 - score      (0 = lowest risk, 100 = highest risk)
//   confidence     = null             (the old score-derived formula was removed)
//
// For loan cases the backend also reports two transparent metrics instead of
// a "model confidence" percentage:
//   data_quality       = { status, quality_level, validity_ratio, missing_fields, invalid_fields, fields }
//   decision_stability = 0..100 in key_metrics: how far the final score sits from
//                        the approval threshold. It is NOT a probability.
//   Key metrics carries a DEPRECATED `approval_probability` that is always null
//   (it used to be score/100). Never render it as a likelihood.
//
// Every UI that shows a risk score must go through getRiskScore() so the
// number can never disagree between panels.

// Presentation wording/colours live in decisionMetrics.ts so every panel shows
// the same High/Moderate/Low stability and Complete/Incomplete data status.
import { describeStability, describeDataQuality } from './decisionMetrics';

export type RiskScore = {
	/** 0..100, where 0 = lowest risk and 100 = highest risk. null if unavailable. */
	value: number | null;
	/** true only if the value came from the backend model rather than a fallback. */
	hasValue: boolean;
};

/**
 * Normalised risk score for a case's `ai_result`.
 * - Uses the backend's `key_metrics.risk_score` only.
 * - Deliberately no longer derives anything from the deprecated
 *   `approval_probability`, which was never a probability.
 */
export function getRiskScore(aiResult: any): RiskScore {
	const raw = aiResult?.key_metrics?.risk_score;
	if (typeof raw === 'number' && !isNaN(raw)) {
		return { value: Math.max(0, Math.min(100, Math.round(raw))), hasValue: true };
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
	missing_fields?: string[];
	invalid_fields?: string[];
	fields?: Record<string, { field: string; label: string; provided: boolean; valid: boolean; value: number | null; issue: string | null; message: string | null }>;
};

export type ReliabilityMetadata = {
	type: string;
	is_statistically_calibrated: boolean;
};

/**
 * Normalised decision-stability percentage (0..100) for a case, or null.
 *
 * This is the backend's `key_metrics.decision_stability`: the distance of the
 * final score from the approval threshold, scaled by a 20-point full margin.
 * It is a separation measure, NOT a probability of correctness.
 */
export function getDecisionStability(aiResult: any): number | null {
	const ds = aiResult?.key_metrics?.decision_stability;
	if (typeof ds === 'number' && !isNaN(ds)) {
		return Math.max(0, Math.min(100, ds));
	}
	return null;
}

/** Plain-language explanation of the stability value, when the backend supplied one. */
export function getDecisionStabilityExplanation(aiResult: any): string | null {
	const text = aiResult?.decision_stability_explanation;
	return typeof text === 'string' && text.trim() ? text : null;
}

/** Whether this decision came from a statistically calibrated model (it did not). */
export function getReliabilityMetadata(aiResult: any): ReliabilityMetadata | null {
	const meta = aiResult?.reliability_metadata;
	if (!meta || typeof meta !== 'object') return null;
	return meta as ReliabilityMetadata;
}

/** Normalised data-quality report for a loan case (null when not reported). */
export function getDataQuality(aiResult: any): DataQuality | null {
	const dq = aiResult?.data_quality;
	if (!dq || typeof dq !== 'object') return null;
	return dq as DataQuality;
}

/** True when the engine withheld a recommendation because required data was missing/invalid. */
export function isInsufficientData(aiResult: any): boolean {
	const status = String(aiResult?.decision?.status || '').toUpperCase();
	return status === 'INSUFFICIENT_DATA' || status === 'VALIDATION_ERROR';
}

export function dataQualityTone(level: string | null | undefined) {
	const l = (level || '').toLowerCase();
	if (!l) return describeDataQuality(null);
	return describeDataQuality({ valid: l === 'complete', quality_level: l });
}

export function stabilityTone(stability: number | null | undefined) {
	return describeStability(stability);
}

export function riskTone(value: number | null) {
	if (value === null) return { label: 'Unavailable', color: 'text-amber-500/60', bg: 'bg-amber-500/15', border: 'border-amber-500/40', dot: 'bg-amber-500' };
	if (value >= 70) return { label: 'High Risk', color: 'text-red-400', bg: 'bg-red-500/15', border: 'border-red-500/40', dot: 'bg-red-400' };
	if (value >= 40) return { label: 'Moderate Risk', color: 'text-orange-400', bg: 'bg-orange-500/15', border: 'border-orange-500/40', dot: 'bg-orange-400' };
	return { label: 'Low Risk', color: 'text-emerald-400', bg: 'bg-emerald-500/15', border: 'border-emerald-500/40', dot: 'bg-emerald-400' };
}
