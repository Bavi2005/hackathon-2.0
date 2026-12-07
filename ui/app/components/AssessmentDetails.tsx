import React from 'react';
import { Gauge, ClipboardCheck } from 'lucide-react';
import { getDecisionStability, getDataQuality } from '../lib/risk';
import {
	describeStability,
	describeDataQuality,
	stabilityBarWidth,
	dataQualityBarWidth,
} from '../lib/decisionMetrics';

interface AssessmentDetailsProps {
	/** Raw application `ai_result` (any domain). */
	aiResult: any;
	/**
	 * Value the engine actually evaluated. This is the authoritative source:
	 * the stored `decision.score` can be stale or missing (and may carry the
	 * old confidence-derived formula), so it must not be used to derive the
	 * display value.
	 */
	observedDecision?: unknown;
	/** Still under review: the metrics describe the automated assessment. */
	isPending?: boolean;
}

const INSUFFICIENT_STATUSES = ['insufficient_data', 'validation_error', 'pending', ''];

/**
 * Presents Decision Stability and Data Quality with their plain-language
 * explanations. These are deterministic rule-based measurements, not an
 * AI-generated prediction, and are labelled as such.
 */
export default function AssessmentDetails({ aiResult, observedDecision, isPending = false }: AssessmentDetailsProps) {
	const dq = getDataQuality(aiResult);
	const dataQualityInfo = describeDataQuality(dq);
	const dataQuality = dq as any;

	// The engine evaluates these values. Anything that is not a measured
	// approve/reject option has no stability to report.
	const status = String(observedDecision ?? '').toLowerCase();
	const canMeasureStability = !INSUFFICIENT_STATUSES.includes(status);
	const parsedStability = canMeasureStability ? getDecisionStability(aiResult) : null;
	const stability = typeof parsedStability === 'number' && isFinite(parsedStability) ? parsedStability : null;
	const stabilityInfo = describeStability(stability);

	return (
		<div className="space-y-3">
			{isPending && (
				<p className="text-[11px] font-black uppercase tracking-[0.16em] text-amber-500/70">
					Automated assessment · awaiting human review
				</p>
			)}

			{stability !== null && (
				<div className={`p-5 rounded-2xl border ${stabilityInfo.border} ${stabilityInfo.bg}`}>
					<div className="flex items-center justify-between gap-3 mb-1">
						<div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-amber-500/70">
							<Gauge size={14} /> Decision Stability
						</div>
						<span className={`text-lg font-black tabular-nums ${stabilityInfo.color}`}>{Math.round(stability)}%</span>
					</div>
					<div className="h-2 w-full rounded-full bg-black/40 overflow-hidden">
						<div className={`h-full rounded-full ${stabilityInfo.dot}`} style={{ width: `${stabilityBarWidth(stability)}%` }} />
					</div>
					<div className={`mt-2 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${stabilityInfo.color}`}>
						<span className={`w-2 h-2 rounded-full ${stabilityInfo.dot}`} /> {stabilityInfo.label}
					</div>
					<p className="text-xs text-amber-100/70 mt-1 leading-relaxed">{stabilityInfo.explanation}</p>
				</div>
			)}

			{dataQuality && (
				<div className={`p-5 rounded-2xl border ${dataQualityInfo.border} ${dataQualityInfo.bg}`}>
					<div className="flex items-center justify-between gap-3 mb-2">
						<div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-amber-500/70">
							<ClipboardCheck size={14} /> Data Quality
						</div>
						<span className={`text-sm font-black uppercase tracking-wider ${dataQualityInfo.color}`}>{dataQualityInfo.label}</span>
					</div>
					{dataQualityInfo.explanation && (
						<p className={`text-xs leading-relaxed ${dataQualityInfo.color}`}>{dataQualityInfo.explanation}</p>
					)}
					<div className="mt-3 h-2 w-full rounded-full bg-black/40 overflow-hidden">
						<div className={`h-full rounded-full ${dataQualityInfo.dot}`} style={{ width: `${dataQualityBarWidth(dataQuality)}%` }} />
					</div>
				</div>
			)}

			{(stability !== null || dataQuality) && (
				<p className="text-[10px] uppercase tracking-wider text-amber-500/50 font-bold px-1">
					Rule-based assessment · stability shows distance from the approval threshold, not a probability
				</p>
			)}
		</div>
	);
}
