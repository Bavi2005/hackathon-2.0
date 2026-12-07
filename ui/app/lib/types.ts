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
		confidence: number;
		reasoning: string;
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
		approval_probability: number | null;
		critical_factors: string[];
	};
	requires_human_review?: boolean;
	/** Loan only: validation report for the required inputs. */
	data_quality?: DataQualityType;
	/** Loan only: how often the decision held under small input perturbations. */
	decision_stability?: DecisionStabilityType;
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
	fields: Record<string, DataQualityField>;
};

export type DecisionStabilityType = {
	level: string;
	agreement_ratio: number | null;
	checks_run: number;
	sensitivity_points: number;
	checks: { changes: Record<string, number>; status: string; risk_score: number }[];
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
