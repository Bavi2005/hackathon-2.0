import axios from 'axios';
import { CaseData, ApplicationType, Application } from './types';
import { stripRiskClaim } from './risk';

const API_BASE_URL = 'http://localhost:8000';

const client = axios.create({
	baseURL: API_BASE_URL,
	headers: { 'Content-Type': 'application/json' }
});

// Helper to transform backend app to frontend CaseData
const transform = (app: any): CaseData => {
	const aiReasoning = stripRiskClaim(app.ai_result?.decision?.reasoning) || "Pending AI analysis...";
	const reviewerComment = app.reviewer_comment ? `Auditor Note: ${app.reviewer_comment}` : "";
	
	// Check if application has been reviewed (not pending anymore)
	const isReviewed = app.status === 'approved' || app.status === 'rejected' || app.status === 'completed';
	// Applications blocked on missing/invalid data are routed for human review,
	// so they belong in the pending queue rather than being shown as decided.
	const needsCorrection = app.status === 'needs_correction';
	
	// For customer result view, show full explanation (no truncation)
	const customerSummary = isReviewed
		? (reviewerComment ? `${reviewerComment}` : aiReasoning)
		: `Your application is being processed.`;

	// Get counterfactuals - prefer override_explanation.next_steps for reviewed apps, otherwise ai_result
	const getCounterfactuals = () => {
		// If reviewed and has override explanation, use those counterfactuals
		if (isReviewed && app.override_explanation) {
			return app.override_explanation.next_steps || app.override_explanation.counterfactuals || [];
		}
		// Otherwise use original AI counterfactuals
		return app.ai_result?.counterfactuals || [];
	};

	return {
		decision_id: app.id,
		domain: app.domain,
		timestamp: app.timestamp || new Date().toISOString(),
		input_features: {
			...app.data,
			applicant_id: app.data.applicant_id || `ID: ${app.id.slice(0, 8)}`
		},
		model_output: {
			label: isReviewed ? (app.final_decision?.toUpperCase() || app.status?.toUpperCase() || 'COMPLETED') : 'Pending',
			// Confidence is only surfaced when the backend actually measured one;
			// the old score-derived value is no longer generated.
			confidence: typeof app.ai_result?.decision?.confidence === 'number' ? app.ai_result.decision.confidence : null
		},
		explanation: {
			// Full summary for customers (no truncation)
			summary: customerSummary,
			// Full reasoning available for employee dashboard
			fullReasoning: isReviewed
				? `${aiReasoning}${reviewerComment ? ` | ${reviewerComment}` : ""}`
				: needsCorrection
					? aiReasoning
					: `AI Suggestion: ${app.ai_result?.decision?.status || 'Processing'}. ${aiReasoning}`
		},
		counterfactual: app.ai_result?.counterfactuals ? JSON.stringify(app.ai_result.counterfactuals[0]) : "N/A",
		applicant_name: app.data?.full_name || app.data?.applicant_name,
		ai_result: {
			...app.ai_result,
			// Ensure counterfactuals are available from the right source
			counterfactuals: getCounterfactuals()
		}
	};
};

export const submitApplication = async (type: ApplicationType, formData: any): Promise<any> => {
	const response = await client.post('/applications', formData, {
		params: { decision_type: type }
	});
	return response.data;
};

export const getApplications = async (status?: string): Promise<Application[]> => {
	try {
		const response = await client.get('/applications', {
			params: status ? { status } : {}
		});
		return response.data;
	} catch (e) {
		console.error("API Error", e);
		return [];
	}
};

export const getApplication = async (id: string): Promise<Application | null> => {
	try {
		const response = await client.get(`/applications/${id}`);
		return response.data;
	} catch (e) {
		return null;
	}
};

export const reviewApplication = async (
	id: string,
	decision: 'approved' | 'rejected',
	comment?: string
): Promise<Application> => {
	const response = await client.post(`/applications/${id}/review`, null, {
		params: {
			decision,
			comment
		}
	});
	return response.data;
};

export const updateExplanation = async (id: string, explanation: string): Promise<Application> => {
	const response = await client.put(`/applications/${id}/explanation`, {
		explanation
	});
	return response.data;
};

export const api = {
	// 1. Submit Application (Customer)
	submitApplication,

	// 2. Poll Status (Customer)
	getApplicationStatus: async (id: string, category: string): Promise<CaseData | null> => {
		try {
			const response = await client.get(`/applications/${id}`);
			return transform(response.data);
		} catch (e) {
			return null;
		}
	},

	// Fetch the raw application record (with `ai_result`), used to show the
	// automated assessment metrics before an auditor decides.
	getRawApplication: async (id: string): Promise<Application | null> => {
		return getApplication(id);
	},

	// 3. Get All Applications (Employee)
	getApplications: async (): Promise<Record<string, CaseData[]>> => {
		try {
			const response = await client.get('/applications');
			const allApps = response.data;

			const results: Record<string, CaseData[]> = { loan: [], job: [], insurance: [], credit: [] };

			// Load static data from local files (if any exist in public)
			const domains = ['loan', 'job', 'insurance', 'credit'];
			const staticData = await Promise.all(
				domains.map(d =>
					fetch(`/${d}_decisions.json`)
						.then(res => res.json())
						.catch(() => [])
				)
			);

			// Merge static data first
			staticData.forEach((data, i) => {
				results[domains[i]] = [...data];
			});

			// Append and transform live backend data
			allApps.forEach((app: any) => {
				if (results[app.domain]) {
					results[app.domain].push(transform(app));
				}
			});
			return results;
		} catch (e) {
			console.error("API Error", e);
			return { loan: [], job: [], insurance: [], credit: [] };
		}
	},

	// 4. Update Status (Employee)
	updateApplicationStatus: async (id: string, category: string, status: 'Approved' | 'Denied', explanation: string): Promise<void> => {
		await client.post(`/applications/${id}/review`, null, {
			params: {
				decision: status.toLowerCase() === 'approved' ? 'approved' : 'rejected',
				comment: explanation
			}
		});
	}
};
