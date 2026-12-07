export type CaseData = {
	decision_id: string;
	domain: string;
	timestamp: string;
	input_features: any;
	model_output: { label: string; confidence: number | null; };
	explanation: { summary: string; fullReasoning?: string; };
	counterfactual: string;
	applicant_name?: string;
	ai_result?: AiResultType;
};

export type PortalMode = 'customer' | 'employee' | null;
export type ApplicationType = 'loan' | 'job' | 'insurance' | 'credit' | null;

export type FormField = {
	name: string;
	label: string;
	type: string;
	options?: string[];
};

export type AiResultType = {
	decision: string | {
		status: string;
		/** Deprecated: always null. The old score-derived "confidence" was removed. */
		confidence: number | null;
		/** Final clamped approval score 0..100. null when no score was produced. */
		score?: number | null;
		/** Score at which an application becomes approved. */
		approval_threshold?: number;
		reasoning: string;
		requires_human_review?: boolean;
	};
	summary?: string;  // Explanation summary for customer display
	alternative_reasoning?: string;
	alternative_counterfactuals?: string[];  // Pre-generated counterfactuals for override scenarios
	counterfactuals?: string[];
	fairness?: {
		assessment: string;
		concerns: string;
	};
	key_metrics?: {
		risk_score: number | null;
		/** DEPRECATED: never a probability (was score/100). Always null; do not present as a likelihood. */
		approval_probability: number | null;
		/** 0..100 separation from the approval threshold. NOT a probability of correctness. */
		decision_stability?: number | null;
		critical_factors: string[];
	};
	/** Plain-language explanation of the decision stability value. */
	decision_stability_explanation?: string;
	reliability_metadata?: {
		type: string;
		is_statistically_calibrated: boolean;
	};
	requires_human_review?: boolean;
	/** Loan only: validation report for the required inputs. */
	data_quality?: DataQualityType;
};

export type DataQualityField = {
	field: string;
	label: string;
	provided: boolean;
	valid: boolean;
	value: number | null;
	issue: string | null;
	message: string | null;
};

export type DataQualityType = {
	status: string;
	valid: boolean;
	quality_level: string;
	validity_ratio: number;
	required_fields: string[];
	missing_fields: string[];
	invalid_fields: string[];
	fields: Record<string, DataQualityField>;
};

export type OverrideExplanation = {
	summary: string;
	detailed_reasoning: string;
	next_steps: string[];
	conditions: string[];
	override_context: string;
	counterfactuals?: string[];
};

export type Application = {
	id: string;
	domain: string;
	data: any;  // Generic data object - varies by application type
	status: string;
	ai_result?: AiResultType;
	timestamp: string;
	final_decision?: string;
	reviewer_comment?: string;
	reviewed_at?: string;
	is_override?: boolean;
	override_explanation?: OverrideExplanation;
};
