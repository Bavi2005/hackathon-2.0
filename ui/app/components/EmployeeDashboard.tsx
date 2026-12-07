import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ArrowLeft, Search, CheckCircle2, AlertCircle, Folder ,User, Hash, Clock, Check, X, Settings, Edit, Upload, Loader2, FileText, Download } from 'lucide-react';
import Link from 'next/link';
import { CaseData } from '../lib/types';
import { CATEGORIES, CATEGORY_CONFIG } from '../lib/constants';
import DonutChart from './DonutChart';
import { api } from '../lib/api';
import {
	getRiskScore,
	stripRiskClaim,
	riskTone as riskToneFor,
	getDataQuality,
	getDecisionStability as getDecisionStabilityRaw,
	isInsufficientData,
	getReliabilityMetadata,
	dataQualityTone,
	stabilityTone,
} from '../lib/risk';
import { stabilityBarWidth, dataQualityBarWidth } from '../lib/decisionMetrics';
import PolicyManager from './PolicyManager';
import ExplanationEditor from './ExplanationEditor';

interface EmployeeDashboardProps {
	onBack: () => void;
}

type FilterType = 'All' | 'Approved' | 'Denied' | 'Pending';

type CategoryState = {
	searchQuery: string;
	activeCase: CaseData | null;
	filter: FilterType;
};

// --- Detail panel field configuration (shared across all 4 consoles) ---
const HIGHLIGHT_FIELDS: Record<string, string[]> = {
	loan: ['loan_amount', 'loan_purpose', 'monthly_income', 'credit_score'],
	job: ['job_title', 'expected_salary', 'years_experience', 'education_level'],
	insurance: ['claim_amount', 'policy_type', 'incident_severity', 'annual_premium'],
	credit: ['credit_score', 'credit_utilization', 'annual_income', 'late_payments'],
};

const FIELD_LABELS: Record<string, string> = {
	loan_amount: 'Loan Amount',
	loan_purpose: 'Loan Purpose',
	monthly_income: 'Monthly Income',
	credit_score: 'Credit Score',
	existing_debt: 'Existing Debt',
	employment_type: 'Employment Type',
	employment_years: 'Employment Years',
	job_title: 'Role Applied',
	expected_salary: 'Expected Salary',
	years_experience: 'Experience',
	education_level: 'Education',
	companies_worked: 'Companies Worked',
	career_gaps: 'Career Gaps',
	claim_amount: 'Claim Amount',
	policy_type: 'Policy Type',
	policy_years: 'Policy Years',
	incident_severity: 'Incident Severity',
	annual_premium: 'Annual Premium',
	previous_claims: 'Previous Claims',
	location_type: 'Location Type',
	credit_utilization: 'Credit Utilization',
	annual_income: 'Annual Income',
	late_payments: 'Late Payments',
	accounts_open: 'Accounts Open',
	defaults: 'Defaults',
	credit_history_years: 'Credit History',
	customer_id: 'Customer ID',
	age: 'Age',
	gender: 'Gender',
	marital_status: 'Marital Status',
};

const CURRENCY_FIELDS = new Set([
	'loan_amount', 'monthly_income', 'expected_salary', 'claim_amount',
	'annual_premium', 'annual_income', 'existing_debt',
]);

const humanizeKey = (key: string) =>
	FIELD_LABELS[key] || key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

const formatFieldValue = (key: string, val: any): string => {
	if (val === null || val === undefined || val === '') return '—';
	if (CURRENCY_FIELDS.has(key)) {
		const n = Number(val);
		return isNaN(n) ? String(val) : `RM ${n.toLocaleString()}`;
	}
	if (typeof val === 'number') return val.toLocaleString();
	return String(val);
};

// Map any decision/status to a semantic tone
const statusTone = (status: string) => {
	const s = (status || '').toLowerCase();
	if (['approved', 'hired', 'low risk', 'low_risk', 'accept', 'accepted'].some(t => s.includes(t)))
		return { bg: 'bg-emerald-500/15', text: 'text-emerald-400', border: 'border-emerald-500/40', dot: 'bg-emerald-400' };
	if (['rejected', 'denied', 'declined', 'high risk', 'high_risk'].some(t => s.includes(t)))
		return { bg: 'bg-red-500/15', text: 'text-red-400', border: 'border-red-500/40', dot: 'bg-red-400' };
	if (['flag', 'review', 'manual', 'moderate'].some(t => s.includes(t)))
		return { bg: 'bg-orange-500/15', text: 'text-orange-400', border: 'border-orange-500/40', dot: 'bg-orange-400' };
	return { bg: 'bg-amber-500/15', text: 'text-amber-400', border: 'border-amber-500/40', dot: 'bg-amber-400' };
};

export default function EmployeeDashboard({ onBack }: EmployeeDashboardProps) {
	const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
	const [showPolicyManager, setShowPolicyManager] = useState(false);

	const [explanationEditorState, setExplanationEditorState] = useState<{
		isOpen: boolean;
		mode: 'edit' | 'override';
		initialText: string;
		counterfactuals: string[];
		action?: 'Approved' | 'Denied';
	}>({ isOpen: false, mode: 'edit', initialText: '', counterfactuals: [] });

	// Per-category state persistence
	const [categoryStates, setCategoryStates] = useState<Record<string, CategoryState>>({});

	const [realData, setRealData] = useState<{ [key: string]: CaseData[] }>({ loan: [], job: [], insurance: [], credit: [] });
	const [loading, setLoading] = useState(true);

	// CSV Upload State
	const [isUploading, setIsUploading] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);

	const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
		if (!e.target.files || !e.target.files[0]) return;
		
		const file = e.target.files[0];
		if (!file.name.endsWith('.csv')) {
			alert('Please upload a CSV file');
			return;
		}
		
		setIsUploading(true);
		
		const formData = new FormData();
		formData.append('file', file);
		
		// Use current selected category or ask user
		const type = selectedCategory || prompt("Enter domain type (loan, credit, insurance, job):", "loan") || "loan";
		
		try {
			const response = await fetch(`http://localhost:8000/applications/batch_csv?decision_type=${type}`, {
				method: 'POST',
				body: formData
			});
			
			if (!response.ok) {
				const error = await response.json();
				throw new Error(error.detail || 'Upload failed');
			}
			
			const result = await response.json();
			alert(`Successfully processed ${result.count} applications from CSV!`);
			
			// Refresh data
			const newData = await api.getApplications();
			setRealData(newData);
		} catch (err: any) {
			console.error(err);
			alert(`Upload failed: ${err.message}`);
		} finally {
			setIsUploading(false);
			if (fileInputRef.current) fileInputRef.current.value = '';
		}
	};

	// Poll for new data every 5 seconds (to catch new submissions)
	useEffect(() => {
		let interval: NodeJS.Timeout;
		const loadData = async () => {
			const data = await api.getApplications();
			setRealData(data);
			setLoading(false);
		};

		loadData();
		interval = setInterval(loadData, 5000); // Polling for live updates
		return () => clearInterval(interval);
	}, []);

	// Helper to determine specific colors and labels based on category
	const getStats = (data: CaseData[], categoryId: string) => {
		const positiveTerms = ['approved', 'hired', 'low risk', 'low_risk'];
		// "Pending" is distinct
		const pending = data.filter(d => d.model_output.label === 'Pending').length;
		const approved = data.filter(d => positiveTerms.includes(d.model_output.label?.toLowerCase())).length;
		const declined = data.length - approved - pending;
		return { pending, approved, declined, total: data.length };
	};

	const categoriesWithStats = useMemo(() => {
		return CATEGORIES.map(cat => ({
			...cat,
			...getStats(realData[cat.id as keyof typeof realData] || [], cat.id)
		}));
	}, [realData]);

	const busiestCategoryId = useMemo(() => {
		if (!categoriesWithStats.length) return undefined;
		return [...categoriesWithStats].sort((a, b) => b.pending - a.pending)[0].id;
	}, [categoriesWithStats]);

	const [previewId, setPreviewId] = useState<string | undefined>(undefined);
	const effectivePreviewId = previewId ?? busiestCategoryId;
	// Current State Accessors
	const getCurrentState = () => selectedCategory ? (categoryStates[selectedCategory] || { searchQuery: '', activeCase: null, filter: 'Pending' }) : { searchQuery: '', activeCase: null, filter: 'Pending' };

	const updateState = (updates: Partial<CategoryState>) => {
		if (!selectedCategory) return;
		setCategoryStates(prev => ({
			...prev,
			[selectedCategory]: { ...(prev[selectedCategory] || { searchQuery: '', activeCase: null, filter: 'Pending' }), ...updates }
		}));
	};

	const { searchQuery, activeCase, filter } = getCurrentState();

	const handleAction = async (action: 'Approved' | 'Denied') => {
		if (!selectedCategory || !activeCase) return;

		const caseId = activeCase.decision_id;

		// INSTANT APPROVAL - optimistic UI update
		if (action === 'Approved') {
			// Remove from list immediately
			setRealData(prev => ({
				...prev,
				[selectedCategory]: prev[selectedCategory].filter(c => c.decision_id !== caseId)
			}));
			updateState({ activeCase: null });

			let explanation = "Manually approved by auditor based on provided evidence.";

			// Use AI reasoning if available
			if (activeCase.ai_result) {
				const decision = activeCase.ai_result.decision;
				const decisionObj = typeof decision === 'object' ? decision : null;
				const decisionStatus = decisionObj?.status?.toLowerCase() || '';
				
				if (decisionStatus === 'approved') {
					explanation = decisionObj?.reasoning || explanation;
				} else {
					explanation = activeCase.ai_result.alternative_reasoning || explanation;
				}
			}

			try {
				await api.updateApplicationStatus(caseId, selectedCategory, action, explanation);
			} catch (err) {
				console.error("Approval failed", err);
				// Refresh data to restore state on error
				const newData = await api.getApplications();
				setRealData(newData);
			}
			return;
		}

		// DENY WITH EDIT POPUP - let user customize explanation and counterfactuals
		if (action === 'Denied') {
			let explanation = "Manually denied by auditor due to policy mismatch.";
			let counterfactuals: string[] = [];

			// Use AI reasoning if available
			if (activeCase.ai_result) {
				const decision = activeCase.ai_result.decision;
				const decisionObj = typeof decision === 'object' ? decision : null;
				const decisionStatus = decisionObj?.status?.toLowerCase() || '';
				
				if (decisionStatus === 'rejected') {
					// AI already rejected - use its reasoning and counterfactuals
					explanation = decisionObj?.reasoning || explanation;
					counterfactuals = activeCase.ai_result.counterfactuals || [];
				} else {
					// AI approved but employee is denying - use pre-generated alternative_reasoning 
					// which contains data-specific rejection analysis
					explanation = activeCase.ai_result.alternative_reasoning || 
						"After manual review by our assessment officer, this application has been declined.";
					// Use alternative_counterfactuals which are data-specific improvement steps
					counterfactuals = activeCase.ai_result.alternative_counterfactuals || 
						activeCase.ai_result.counterfactuals || [];
				}
			}

			setExplanationEditorState({
				isOpen: true,
				mode: 'override',
				initialText: explanation,
				counterfactuals: counterfactuals,
				action: 'Denied'
			});
		}
	};


	const filteredCases = useMemo(() => {
		if (!selectedCategory) return [];

		let cases = realData[selectedCategory as keyof typeof realData] || [];

		// Filter Logic
		const positiveTerms = ['approved', 'hired', 'low risk', 'low_risk'];

		if (filter === 'Pending') {
			cases = cases.filter(c => c.model_output.label === 'Pending');
		} else if (filter !== 'All') {
			cases = cases.filter(c => {
				if (c.model_output.label === 'Pending') return false;
				const isPositive = positiveTerms.includes(c.model_output.label.toLowerCase());
				return filter === 'Approved' ? isPositive : !isPositive;
			});
		}

		// Search Logic
		return cases.filter((c: CaseData) =>
			(c.input_features?.applicant_id?.toString() || '').includes(searchQuery) ||
			(c.decision_id?.toLowerCase() || '').includes(searchQuery.toLowerCase())
		);
	}, [selectedCategory, realData, searchQuery, filter]);


	if (loading) return <div className="min-h-screen bg-[#1a100e] flex items-center justify-center text-amber-500 font-black tracking-widest animate-pulse">LOADING DASHBOARD DATA...</div>;



	if (!selectedCategory) {
		const activeCat = categoriesWithStats.find(c => c.id === effectivePreviewId) || categoriesWithStats[0];
		const config = CATEGORY_CONFIG[activeCat.id] || CATEGORY_CONFIG.default;
		const total = activeCat.total || 1;
		const pApp = (activeCat.approved / total) * 100;
		const pDec = (activeCat.declined / total) * 100;
		const pPen = (activeCat.pending / total) * 100;

		// Last activity derived from real case timestamps
		const cases = realData[activeCat.id as keyof typeof realData] || [];
		const times = cases.map(c => new Date(c.timestamp).getTime()).filter(t => !isNaN(t));
		const lastActive = (() => {
			if (!times.length) return 'No activity yet';
			const mins = Math.round((Date.now() - Math.max(...times)) / 60000);
			if (mins < 1) return 'Just now';
			if (mins < 60) return `${mins} min ago`;
			if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
			return `${Math.round(mins / 1440)} d ago`;
		})();

		return (
			<div className="min-h-screen bg-[#1a100e] text-amber-50 flex flex-col p-6 md:p-8 relative">

				{/* BACKGROUND */}
				<div className="absolute inset-0 bg-cover bg-center opacity-40" style={{ backgroundImage: 'url(/employee_portal_bg.png)' }} />
				<div className="absolute inset-0 bg-gradient-to-b from-[#1a100e]/60 via-transparent to-[#1a100e]" />

				<div className="relative z-10 w-full max-w-4xl mx-auto flex flex-col flex-1">
					{/* TOP BAR */}
					<nav className="flex-shrink-0 flex items-center justify-between mb-6">
						<button onClick={onBack} className="cursor-pointer flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-white/20 px-4 py-2 rounded-xl text-sm font-bold text-amber-50 transition-all duration-300">
							<ArrowLeft size={16} /> Back
						</button>
						<Link 
							href="/audit-trail" 
							className="cursor-pointer flex items-center gap-2 px-4 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-500 font-bold rounded-xl transition-all duration-300"
						>
							<FileText size={18} /> Audit Trail
						</Link>
					</nav>
					
					{/* HEADER */}
					<header className="flex-shrink-0 text-center mb-8 md:mb-10">
						<h1 className="text-3xl md:text-4xl font-black tracking-tight text-white">Employee Audit Portal</h1>
					</header>

					{/* CIRCULAR DEPARTMENT SELECTORS */}
					<div className="flex-shrink-0 flex justify-center gap-4 md:gap-6 mb-6 overflow-x-auto pt-4 pb-2">
						{categoriesWithStats.map(cat => {
							const isActive = effectivePreviewId === cat.id;
							const CatIcon = cat.icon || Folder;
							return (
								<button
									key={cat.id}
									onClick={() => setPreviewId(cat.id)}
									aria-pressed={isActive}
									aria-label={`${cat.title}, ${cat.pending} pending`}
									className={`cursor-pointer relative flex flex-col items-center justify-center gap-1.5 w-16 h-16 md:w-20 md:h-20 rounded-full border-2 transition-all duration-300 flex-shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#1a100e] ${
										isActive 
											? 'border-amber-400 bg-amber-400/10 text-amber-400 scale-110 shadow-lg shadow-amber-900/30' 
											: 'border-white/10 bg-white/5 text-amber-50/50 hover:border-white/30 hover:bg-white/10 hover:text-amber-50'
									}`}
								>
									{cat.pending > 0 && (
										<span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-amber-400 text-[#1a100e] text-[11px] font-black flex items-center justify-center">
											{cat.pending}
										</span>
									)}
									<CatIcon size={20} strokeWidth={2} />
									<span className="text-[11px] font-bold uppercase tracking-wider truncate w-full text-center px-1">
										{cat.title.split(' ')[0]}
									</span>
								</button>
							);
						})}
					</div>

					{/* SINGLE ACTIVE DETAIL CARD (Compact) */}
					<div key={activeCat.id} className="relative z-20 animate-spring-in max-w-3xl mx-auto w-full">
						<div className="bg-white/5 border border-white/10 rounded-3xl p-5 md:p-8 backdrop-blur-sm flex flex-col gap-5">
							
							{/* Card Header */}
							<div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
								<div className="flex items-center gap-3">
									<div className="w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-400">
										{(() => {
											const Icon = activeCat.icon || Folder;
											return <Icon size={24} strokeWidth={1.5} />;
										})()}
									</div>
									<div>
										<h2 className="text-xl md:text-2xl font-bold text-white">{activeCat.title}</h2>
										<div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-[11px] font-bold text-amber-50/70">
											<Clock size={12} />
											Last Active: {lastActive}
										</div>
									</div>
								</div>

								<div className="text-center md:text-right">
									<div className="text-3xl md:text-4xl font-black text-amber-400 tabular-nums">{activeCat.pending}</div>
									<div className="text-[11px] font-bold uppercase tracking-widest text-amber-50/50 mt-1">Pending</div>
									<div className="text-[11px] font-bold text-amber-50/50 mt-1">{activeCat.total} total cases</div>
								</div>
							</div>

							{/* Status / Risk Breakdown */}
							<div className="mb-5">
								<div className="flex h-3 w-full bg-black/20 rounded-full overflow-hidden mb-3">
									{activeCat.total > 0 && (
										<>
											<div style={{ width: `${pApp}%`, backgroundColor: config.positive }} className="h-full transition-all duration-500" />
											<div style={{ width: `${pDec}%`, backgroundColor: config.negative }} className="h-full transition-all duration-500" />
											<div style={{ width: `${pPen}%`, backgroundColor: '#f59e0b' }} className="h-full transition-all duration-500" />
										</>
									)}
								</div>
								<div className="grid grid-cols-3 gap-3 text-center">
									<div className="p-2 rounded-xl bg-white/5 border border-white/5">
										<div className="text-base font-black" style={{ color: config.positive }}>{activeCat.approved}</div>
										<div className="text-[11px] font-bold uppercase tracking-wider text-amber-50/50">{config.posLabel}</div>
									</div>
									<div className="p-2 rounded-xl bg-white/5 border border-white/5">
										<div className="text-base font-black" style={{ color: config.negative }}>{activeCat.declined}</div>
										<div className="text-[11px] font-bold uppercase tracking-wider text-amber-50/50">{config.negLabel}</div>
									</div>
									<div className="p-2 rounded-xl bg-white/5 border border-white/5">
										<div className="text-base font-black text-amber-400">{activeCat.pending}</div>
										<div className="text-[11px] font-bold uppercase tracking-wider text-amber-50/50">Pending</div>
									</div>
								</div>
							</div>

							{/* Primary CTA Button (Reverted to original state logic) */}
							<button
								onClick={() => setSelectedCategory(activeCat.id)}
								className="cursor-pointer w-full bg-amber-400 hover:bg-amber-300 text-[#1a100e] font-black text-base uppercase tracking-wider py-3 rounded-2xl transition-all duration-300 hover:shadow-xl hover:shadow-amber-400/20 flex items-center justify-center gap-3"
							>
								Open {activeCat.title} queue
								<ArrowLeft className="rotate-180" size={18} />
							</button>

						</div>
					</div>
				</div>
			</div>
		);
	}

	// --- DASHBOARD VIEW ---
	const currentCategory = categoriesWithStats.find(c => c.id === selectedCategory)!;
	const config = CATEGORY_CONFIG[currentCategory.id] || CATEGORY_CONFIG.default;

	// Aggregate Chart Data
	const chartData = [
		{ value: currentCategory.approved, color: config.positive, label: config.posLabel },
		{ value: currentCategory.declined, color: config.negative, label: config.negLabel },
		{ value: currentCategory.pending, color: '#f59e0b', label: 'Pending' }, // Amber-500 for pending
	];

	// --- Derived case details (shared by all 4 consoles) ---
	const aiResult = activeCase?.ai_result as any;
	const aiDecision = aiResult?.decision;
	const aiStatus: string =
		(typeof aiDecision === 'object' && aiDecision?.status) ||
		(typeof aiDecision === 'string' && aiDecision) ||
		activeCase?.model_output.label ||
		'Unknown';
	const aiReasoning: string =
		stripRiskClaim(activeCase?.explanation.fullReasoning || activeCase?.explanation.summary || '');
	// Single source of truth for risk score (see lib/risk.ts). 0 = low risk, 100 = high risk.
	const risk = getRiskScore(aiResult);
	const riskScore: number | null = risk.value;
	const criticalFactors: string[] = aiResult?.key_metrics?.critical_factors || [];
	const aiDecisionObj = typeof aiDecision === 'object' && aiDecision ? aiDecision : null;
	const decisionScore: number | null =
		typeof aiDecisionObj?.score === 'number' ? aiDecisionObj.score : null;
	const approvalThreshold: number | null =
		typeof aiDecisionObj?.approval_threshold === 'number' ? aiDecisionObj.approval_threshold : null;
	const suggestedTone = statusTone(aiStatus);
	const riskTone = riskToneFor(riskScore);

	// Transparent metrics for loan cases (replaces the former "Model Confidence")
	const dataQuality = getDataQuality(aiResult);
	// Never show a stability figure when the engine withheld a score: there is no
	// decision to measure separation from, so the value is genuinely unavailable.
	const decisionStability = isInsufficientData(aiResult) ? null : getDecisionStabilityRaw(aiResult);

	const reliability = getReliabilityMetadata(aiResult);
	const dqTone = dataQualityTone(dataQuality?.quality_level);
	const stabilityToneInfo = stabilityTone(decisionStability);
	const dataIssues = dataQuality
		? Object.values(dataQuality.fields || {}).filter(f => !f.valid)
		: [];

	// Highlight grid fields + remaining secondary fields
	const highlightKeys = activeCase ? HIGHLIGHT_FIELDS[activeCase.domain] || [] : [];
	const inputEntries: [string, any][] = activeCase ? Object.entries(activeCase.input_features || {}) : [];
	const highlightEntries = highlightKeys
		.map(k => inputEntries.find(([key]) => key === k))
		.filter((e): e is [string, any] => !!e);
	const secondaryEntries = inputEntries.filter(([k]) => !highlightKeys.includes(k));

	return (
		<div className="h-screen bg-[#1a100e] text-amber-50 flex flex-col overflow-hidden relative">
			{/* BACKGROUND */}
			<div className="absolute inset-0 bg-cover bg-center opacity-30 pointer-events-none" style={{ backgroundImage: 'url(/app_bg.png)' }} />
			<div className="absolute inset-0 bg-gradient-to-b from-[#1a100e]/80 to-[#1a100e]/90 pointer-events-none" />
			{/* TOP HEADER */}
			<div className="h-24 border-b border-amber-900/30 bg-[#291d1a]/80 backdrop-blur-md px-8 flex items-center justify-between z-50 transition-all">
				<div className="flex items-center gap-6">
					<button onClick={() => setSelectedCategory(null)} className="p-3 hover:bg-amber-900/40 rounded-full text-amber-500"><ArrowLeft size={24} /></button>
					<div>
						<h1 className="font-black text-2xl text-white tracking-tight">{currentCategory.title}</h1>
						<div className="text-xs text-amber-500/70 uppercase tracking-wider font-bold">Audit Console</div>
					</div>
				</div>

				{/* Filter & Search Bar */}
				<div className="flex items-center gap-4">
					{/* CSV Upload Button */}
					<button
						onClick={() => fileInputRef.current?.click()}
						disabled={isUploading}
						className="px-4 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-500 font-bold rounded-xl transition-all flex items-center gap-2 disabled:opacity-50"
						title="Upload CSV file to batch process applications"
					>
						{isUploading ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />}
						{isUploading ? 'Processing...' : 'Upload CSV'}
					</button>
					<input
						type="file"
						ref={fileInputRef}
						hidden
						accept=".csv"
						onChange={handleCsvUpload}
					/>

					{/* Manage Policies Button */}
					<button
						onClick={() => setShowPolicyManager(true)}
						className="px-4 py-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-500 font-bold rounded-xl transition-all flex items-center gap-2"
					>
						<Settings size={18} />
						Manage Policies
					</button>

					<div className="flex bg-[#1a100e] p-1 rounded-lg border border-amber-900/30">
						{['Pending', 'All', 'Approved', 'Denied'].map((f) => {
							const isActive = filter === f;
							// Dynamic color for active filter
							let activeClass = 'bg-amber-900/60 text-white';
							if (isActive) {
								if (f === 'Approved') activeClass = 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/50';
								else if (f === 'Denied') activeClass = 'bg-red-500/20 text-red-400 border border-red-500/50';
								else if (f === 'Pending') activeClass = 'bg-amber-500/20 text-amber-400 border border-amber-500/50';
								else activeClass = 'bg-amber-700 text-white';
							}
							return (
								<button
									key={f}
									onClick={() => updateState({ filter: f as FilterType })}
									className={`px-4 py-2 text-xs font-bold rounded-md transition-all ${isActive ? activeClass : 'text-amber-500/60 hover:text-amber-300'}`}
								>
									{f}
								</button>
							);
						})}
					</div>
					<div className="relative">
						<Search className="absolute left-3 top-1/2 -translate-y-1/2 text-amber-500/50" size={16} />
						<input
							value={searchQuery}
							onChange={e => updateState({ searchQuery: e.target.value })}
							placeholder="Search ID..."
							className="bg-[#1a100e] border border-amber-900/30 rounded-xl pl-10 pr-4 py-3 text-sm outline-none focus:border-amber-500 text-amber-100 w-64 transition-all focus:w-80 placeholder-amber-900"
						/>
					</div>
				</div>
			</div>

			<div className="flex flex-1 overflow-hidden">
				{/* LIST PANEL */}
				<div className="w-[400px] h-full overflow-y-auto border-r border-amber-900/30 bg-[#1a100e] flex-shrink-0 flex flex-col">
					<div className="p-4 border-b border-amber-900/30 flex-shrink-0">
						<div className="flex items-center gap-4 bg-[#291d1a] p-4 rounded-xl border border-amber-900/30 shadow-sm">
							<DonutChart data={chartData} size={80} thickness={6} />
							<div className="flex flex-col gap-1">
								<div className="flex items-center gap-2 text-xs font-bold text-white drop-shadow-md"><span className="w-2 h-2 rounded-full" style={{ backgroundColor: config.positive }} /> {currentCategory.approved} {config.posLabel}</div>
								<div className="flex items-center gap-2 text-xs font-bold text-gray-50 drop-shadow-md"><span className="w-2 h-2 rounded-full" style={{ backgroundColor: config.negative }} /> {currentCategory.declined} {config.negLabel}</div>
								{currentCategory.pending > 0 && <div className="flex items-center gap-2 text-xs font-bold text-amber-400 drop-shadow-md"><span className="w-2 h-2 rounded-full bg-amber-500" /> {currentCategory.pending} Pending</div>}
							</div>
						</div>
					</div>

					<div className="p-4 flex flex-col gap-2 overflow-y-auto">
						{filteredCases.length === 0 && (
							<div className="flex flex-col items-center justify-center py-10 opacity-30 text-center text-amber-500">
								<CheckCircle2 size={40} className="mb-2" />
								<span className="text-xs uppercase font-bold">No cases found</span>
							</div>
						)}
						{filteredCases.map((c, index) => {
							const isPending = c.model_output.label === 'Pending';
							const isPositive = ['approved', 'hired', 'low risk', 'low_risk'].includes(c.model_output.label.toLowerCase());

							const statusColor = isPending ? '#f59e0b' : (isPositive ? config.positive : config.negative);
							const isActive = activeCase?.decision_id === c.decision_id;

							// Dynamic Stylings
							const bgColor = isActive ? `${statusColor}30` : `${statusColor}08`;
							const borderColor = isActive ? statusColor : `${statusColor}20`; // Much subtler border when inactive

							return (
								<button
									key={c.decision_id}
									onClick={() => updateState({ activeCase: c })}
									className={`w-full min-h-[160px] p-6 rounded-2xl border transition-all text-left relative overflow-hidden flex flex-col justify-between group`}
									style={{
										backgroundColor: bgColor,
										borderColor: borderColor,
										boxShadow: isActive ? `0 0 20px -5px ${statusColor}40` : 'none'
									}}
								>

									{/* Row 1: Roll Index & Case ID */}
									<div className="flex justify-between items-center opacity-70">
										<div className="flex items-center gap-1 text-[10px] font-mono text-amber-500/70 uppercase">
											<Hash size={10} /> Roll: {(index + 1).toString().padStart(3, '0')}
										</div>
										<div className="text-[10px] font-black uppercase text-amber-500/70 tracking-wider">
											ID: {c.decision_id.slice(0, 6)}
										</div>
									</div>

									{/* Row 2: Applicant ID (Big) */}
									<div className="flex items-center gap-4 my-2">
										<div className="p-3 rounded-full bg-black/20 text-white">
											{isPending ? <Clock size={24} className="animate-pulse text-amber-500" /> : <User size={24} />}
										</div>
										<div>
											<div className="text-[10px] font-bold text-amber-500/60 uppercase">Applicant</div>
											<div className="text-xl font-black text-white leading-none group-hover:text-amber-200 transition-colors">
												{c.applicant_name || c.input_features?.applicant_id || "Unknown"}
											</div>
										</div>
									</div>

									{/* Row 3: Status Badge */}
									<div className="flex items-center justify-between border-t border-black/10 pt-3">
										<div className="text-[10px] text-amber-500/60 font-medium">{c.timestamp || '2023-10-24'}</div>
										<span
											className="px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider shadow-lg"
											style={{ backgroundColor: statusColor, color: '#000' }}
										>
											{c.model_output.label}
										</span>
									</div>

								</button>
							);
						})}
					</div>
				</div>

				{/* DETAIL PANEL */}
				<div className="flex-1 h-full bg-[#150d0b] relative overflow-y-auto">
					{activeCase ? (
						<div className="flex flex-col gap-8 p-8 md:p-12">
							{/* ===== HEADER: CLIENT IDENTITY ===== */}
							<div className="flex flex-col xl:flex-row xl:items-start justify-between gap-6 pb-6 border-b border-amber-900/30">
								<div className="min-w-0">
									<div className="flex items-center gap-3 flex-wrap mb-3">
										<span className="text-[11px] font-black uppercase tracking-[0.2em] text-amber-500/70">Client Details</span>
										<span className="bg-amber-900/40 text-amber-200 text-[10px] uppercase font-bold px-2 py-0.5 rounded">{activeCase.domain}</span>
										{(activeCase as any).is_override && (
											<span className="bg-orange-500/15 border border-orange-500/60 text-orange-400 text-[10px] uppercase font-bold px-2.5 py-0.5 rounded-full">
												⚠ Override
											</span>
										)}
									</div>
									<h2 className="text-3xl md:text-4xl font-black text-white leading-tight truncate">
										{activeCase.applicant_name || activeCase.input_features?.applicant_id || 'Unknown Client'}
									</h2>
									<div className="flex items-center gap-4 mt-2 text-xs text-amber-500/60 font-medium">
										<span className="inline-flex items-center gap-1.5"><Clock size={12} /> {activeCase.timestamp ? new Date(activeCase.timestamp).toLocaleString() : '—'}</span>
									</div>
								</div>

								<div className="flex items-center gap-2 flex-shrink-0">
									<button
										onClick={() => {
											const dataStr = "data:text/plain;charset=utf-8," + encodeURIComponent(
												`Application History\n` +
												`ID: ${activeCase.decision_id}\n` +
												`Client: ${activeCase.applicant_name || activeCase.input_features?.applicant_id || "Unknown"}\n` +
												`Date: ${new Date().toLocaleString()}\n` +
												`----------------------------------------\n\n` +
												JSON.stringify(activeCase, null, 2)
											);
											const a = document.createElement('a');
											a.setAttribute("href", dataStr);
											a.setAttribute("download", `application_${activeCase.decision_id}.txt`);
											document.body.appendChild(a);
											a.click();
											a.remove();
										}}
										className="px-3 py-2 hover:bg-amber-500/20 rounded-lg text-amber-500 transition-all flex items-center gap-2 text-sm font-bold border border-amber-500/30"
										title="Download Text Summary"
									>
										<Download size={16} /> TXT
									</button>
									<button
										onClick={() => {
											const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(activeCase, null, 2));
											const a = document.createElement('a');
											a.setAttribute("href", dataStr);
											a.setAttribute("download", `application_${activeCase.decision_id}.json`);
											document.body.appendChild(a);
											a.click();
											a.remove();
										}}
										className="px-3 py-2 hover:bg-amber-500/20 rounded-lg text-amber-500 transition-all flex items-center gap-2 text-sm font-bold border border-amber-500/30"
										title="Download JSON Data"
									>
										<Download size={16} /> JSON
									</button>
								</div>
							</div>

							{/* ===== KPI ROW: DECISION STABILITY, DATA QUALITY, RISK ===== */}
							<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
								{/* Decision stability card */}
								<div className={`rounded-2xl p-6 border ${stabilityToneInfo.border} ${stabilityToneInfo.bg} flex flex-col justify-between`}>
									<div>
										<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70">Decision Stability</div>
										<div className="text-3xl md:text-4xl font-black tabular-nums leading-none mt-2">
											<span className={stabilityToneInfo.color}>{decisionStability === null ? 'N/A' : `${Math.round(decisionStability)}%`}</span>
										</div>

										{/* Visual indicator: six bands, filled up to the stability level */}
										<div className="mt-4 flex items-center gap-1" role="img" aria-label={`Decision stability ${decisionStability === null ? 'not assessed' : `${Math.round(decisionStability)} percent`}`}>
											{[0, 1, 2, 3, 4, 5].map(i => (
												<span
													key={i}
													className={`h-2.5 flex-1 rounded-full transition-all ${decisionStability !== null && i < Math.ceil(stabilityBarWidth(decisionStability) / (100 / 6)) ? stabilityToneInfo.dot : 'bg-black/30'}`}
												/>
											))}
										</div>
										<div className="mt-3 h-1.5 w-full rounded-full bg-black/40 overflow-hidden">
											<div className={`h-full rounded-full ${stabilityToneInfo.dot}`} style={{ width: `${stabilityBarWidth(decisionStability)}%` }} />
										</div>

										<div className={`mt-3 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${stabilityToneInfo.color}`}>
											<span className={`w-2 h-2 rounded-full ${stabilityToneInfo.dot}`} /> {stabilityToneInfo.label}
										</div>
										<p className="text-xs text-amber-100/70 mt-2 leading-relaxed">{stabilityToneInfo.explanation}</p>
										{reliability && (
											<div className="mt-3 text-[10px] font-bold uppercase tracking-wider text-amber-500/50">
												Rule-based · {reliability.is_statistically_calibrated ? 'calibrated' : 'not a statistical probability'}
											</div>
										)}
									</div>
									<div className={`mt-4 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${suggestedTone.text}`}>
										<span className={`w-2 h-2 rounded-full ${suggestedTone.dot}`} /> {aiStatus}
									</div>
								</div>

								{/* Data quality card */}
								<div className={`md:col-span-2 rounded-2xl p-6 border ${dqTone.border} ${dqTone.bg} flex flex-col justify-between`}>
									<div className="flex items-baseline justify-between mb-3">
										<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70">Data Quality</div>
										<div className={`text-2xl font-black uppercase tracking-wider ${dqTone.color}`}>{dqTone.label}</div>
									</div>
									{dataQuality ? (
										<>
											<div className="h-3 w-full rounded-full bg-black/40 overflow-hidden">
												<div className={`h-full rounded-full transition-all duration-500 ${dqTone.dot}`} style={{ width: `${dataQualityBarWidth(dataQuality)}%` }} />
											</div>
											{dqTone.explanation && (
												<p className={`text-sm mt-3 leading-relaxed ${dqTone.color}`}>{dqTone.explanation}</p>
											)}
											<ul className="mt-4 space-y-1.5">
												{Object.values(dataQuality.fields || {}).map(f => (
													<li key={f.field} className="flex items-center gap-2 text-sm">
														<span className={`w-2 h-2 rounded-full flex-shrink-0 ${f.valid ? 'bg-emerald-400' : 'bg-red-400'}`} />
														<span className="text-amber-100/80 font-semibold">{f.label}</span>
														<span className="text-amber-100/50">{f.valid ? 'provided and valid' : 'missing / invalid'}</span>
													</li>
												))}
											</ul>
										</>
									) : (
										<p className="text-sm text-amber-100/60">Data completeness is not assessed for this application type.</p>
									)}
								</div>
							</div>

							{/* Risk score card */}
							<div className="grid grid-cols-1 gap-4">
								<div className={`rounded-2xl p-6 border ${riskTone.border} ${riskTone.bg} flex flex-col justify-between`}>
									<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70">Risk Score</div>
									<div className="text-4xl font-black tabular-nums leading-none mt-2">
										<span className={riskTone.color}>{riskScore === null ? 'N/A' : riskScore}</span>
										{riskScore !== null && <span className="text-base font-bold text-amber-500/60 ml-1">/ 100</span>}
									</div>
									<div className={`mt-3 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${riskTone.color}`}>
										<span className={`w-2 h-2 rounded-full ${riskTone.dot}`} /> {riskTone.label}
									</div>
								</div>
							</div>

							{/* ===== DATA ISSUES → HUMAN REVIEW (loan, blocked application) ===== */}
							{dataIssues.length > 0 && (
								<div className="bg-orange-500/10 border border-orange-500/50 p-6 rounded-2xl">
									<h3 className="text-xl font-bold text-orange-400 mb-2">Insufficient Data — Routed for Human Review</h3>
									<p className="text-amber-100/70 text-sm mb-3">No automated loan recommendation was made. The following information is missing or invalid:</p>
									<ul className="space-y-2">
										{dataIssues.map(f => (
											<li key={f.field} className="flex gap-3 text-base text-amber-100/90 leading-relaxed">
												<span className="mt-2 w-1.5 h-1.5 rounded-full bg-orange-400 flex-shrink-0" />
												<span>{f.message}</span>
											</li>
										))}
									</ul>
								</div>
							)}

							{/* ===== PENDING ACTIONS ===== */}
							{activeCase.model_output.label === 'Pending' && (
								<div className="bg-amber-500/10 border border-amber-500/50 p-6 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
									<div>
										<h3 className="text-xl font-bold text-amber-400 mb-1">Needs Review</h3>
										<p className="text-amber-100/70 text-sm">This application is awaiting a human decision.</p>
									</div>
									<div className="flex gap-4">
										<button onClick={() => handleAction('Denied')} className="px-6 py-3 bg-red-500/20 hover:bg-red-500 hover:text-white border border-red-500 text-red-500 rounded-xl font-black uppercase transition-all flex items-center gap-2"><X size={18} /> Deny</button>
										<button onClick={() => handleAction('Approved')} className="px-6 py-3 bg-emerald-500/20 hover:bg-emerald-500 hover:text-white border border-emerald-500 text-emerald-500 rounded-xl font-black uppercase transition-all flex items-center gap-2"><Check size={18} /> Approve</button>
									</div>
								</div>
							)}

							{/* ===== AI EXPLANATION: STRUCTURED ===== */}
							<section>
								<div className="flex items-center justify-between mb-4">
									<h3 className="text-sm font-black uppercase tracking-[0.18em] text-amber-500/70 flex items-center gap-2">
										<AlertCircle size={16} /> AI Explanation
									</h3>
									<button
										onClick={() => setExplanationEditorState(prev => ({
											...prev,
											isOpen: true,
											mode: 'edit',
											initialText: activeCase.explanation.fullReasoning || activeCase.explanation.summary,
											counterfactuals: []
										}))}
										className="p-2 hover:bg-amber-500/20 rounded-lg text-amber-500 transition-all flex items-center gap-2 text-sm font-bold"
									>
										<Edit size={16} /> Edit
									</button>
								</div>
								<div className="bg-[#1f1613] rounded-2xl border border-amber-900/40 divide-y divide-amber-900/30 overflow-hidden">
									{/* Row 1: AI Suggestion */}
									<div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
										<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70">AI Suggestion</div>
										<span className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full border text-sm font-black uppercase tracking-wider ${suggestedTone.bg} ${suggestedTone.border} ${suggestedTone.text}`}>
											<span className={`w-2 h-2 rounded-full ${suggestedTone.dot}`} /> {aiStatus}
										</span>
									</div>

									{/* Row 2: Based on Automated Analysis */}
									<div className="p-6">
										<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70 mb-2">Based on Automated Analysis</div>
										<p className="text-lg text-gray-100 leading-relaxed font-medium">{aiReasoning || 'No analysis available for this application.'}</p>
									</div>

									{/* Row 3: decision score + critical factors (risk score lives once, in the KPI row above) */}
									<div className="p-6 grid grid-cols-2 gap-4">
										<div>
											<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70 mb-1">Decision Score</div>
											<div className="text-2xl font-black tabular-nums text-white">{decisionScore === null ? 'N/A' : decisionScore}</div>
											<div className="text-xs text-amber-100/50 mt-1">
												{approvalThreshold === null ? 'Approval threshold not reported' : `Approval threshold: ${approvalThreshold}`}
											</div>
										</div>
										<div>
											<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70 mb-1">Critical Factors</div>
											<div className="text-2xl font-black tabular-nums text-white">{criticalFactors.length}</div>
										</div>
									</div>

									{/* Row 4: Detailed analysis as bullets */}
									{criticalFactors.length > 0 && (
										<div className="p-6">
											<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70 mb-3">Detailed Analysis</div>
											<ul className="space-y-2.5">
												{criticalFactors.map((factor: string, i: number) => (
													<li key={i} className="flex gap-3 text-base text-amber-100/90 leading-relaxed">
														<span className="mt-2 w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />
														<span>{factor}</span>
													</li>
												))}
											</ul>
										</div>
									)}

									{/* Row 5: Recommended steps */}
									{aiResult?.counterfactuals?.length > 0 && (
										<div className="p-6">
											<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70 mb-3">Recommended Steps to Improve</div>
											<ol className="space-y-2.5">
												{aiResult.counterfactuals.slice(0, 5).map((cf: any, i: number) => (
													<li key={i} className="flex gap-3 text-base text-amber-100/90 leading-relaxed">
														<span className="text-amber-500 font-black flex-shrink-0 w-4 text-right">{i + 1}.</span>
														<span>{typeof cf === 'string' ? cf : JSON.stringify(cf)}</span>
													</li>
												))}
											</ol>
										</div>
									)}

									{/* Fallback counterfactual */}
									{!aiResult?.counterfactuals?.length && activeCase.counterfactual && activeCase.counterfactual !== 'N/A' && (
										<div className="p-6">
											<div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-500/70 mb-2">Alternative Recommendation</div>
											<p className="text-base text-amber-100/90 leading-relaxed">{activeCase.counterfactual}</p>
										</div>
									)}
								</div>
							</section>

							{/* ===== KEY APPLICATION HIGHLIGHTS ===== */}
							{highlightEntries.length > 0 && (
								<section>
									<h3 className="text-sm font-black uppercase tracking-[0.18em] text-amber-500/70 mb-4">Key Application Highlights</h3>
									<div className="grid grid-cols-2 md:grid-cols-4 gap-4">
										{highlightEntries.map(([key, val]) => (
											<div key={key} className="bg-[#1f1613] p-5 rounded-2xl border border-amber-900/30">
												<div className="text-[11px] uppercase font-bold tracking-wider text-amber-500/60 mb-2">{humanizeKey(key)}</div>
												<div className="text-xl md:text-2xl font-black text-white truncate" title={String(val)}>{formatFieldValue(key, val)}</div>
											</div>
										))}
									</div>
								</section>
							)}

							{/* ===== SECONDARY FIELDS + FAIRNESS ===== */}
							<div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
								<div className="lg:col-span-2">
									<h3 className="text-sm font-black uppercase tracking-[0.18em] text-amber-500/70 mb-4">Application Data</h3>
									<div className="bg-[#1f1613] rounded-2xl border border-amber-900/30 divide-y divide-amber-900/20">
										{secondaryEntries.length === 0 && (
											<div className="p-5 text-sm text-amber-500/50">No additional fields.</div>
										)}
										{secondaryEntries.map(([key, val]) => (
											<div key={key} className="flex items-center justify-between gap-6 px-5 py-3.5">
												<span className="text-sm font-medium text-amber-500/70">{humanizeKey(key)}</span>
												<span className="text-sm font-bold text-amber-50 text-right truncate" title={String(val)}>{formatFieldValue(key, val)}</span>
											</div>
										))}
									</div>
								</div>

								<div className="lg:col-span-1 space-y-4">
									<h3 className="text-sm font-black uppercase tracking-[0.18em] text-amber-500/70 mb-4">Assessment Summary</h3>
									<div className="bg-[#1f1613] p-5 rounded-2xl border border-amber-900/30">
										<div className="text-[11px] uppercase font-bold tracking-wider text-amber-500/60 mb-2">Status</div>
										<div className={`text-lg font-black ${suggestedTone.text}`}>{aiStatus}</div>
									</div>
									<div className="bg-[#1f1613] p-5 rounded-2xl border border-amber-900/30">
										<div className="text-[11px] uppercase font-bold tracking-wider text-amber-500/60 mb-2">Decision Score</div>
										<div className="text-lg font-black text-white">
											{decisionScore === null ? 'N/A' : decisionScore}
											{approvalThreshold !== null && <span className="text-xs font-bold text-amber-500/60 ml-1">/ threshold {approvalThreshold}</span>}
										</div>
									</div>
									{aiResult?.fairness && (
										<div className="bg-[#1f1613] p-5 rounded-2xl border border-amber-900/30">
											<div className="text-[11px] uppercase font-bold tracking-wider text-amber-500/60 mb-2">Fairness</div>
											<div className="text-sm font-medium text-amber-50 mb-1">{aiResult.fairness.assessment}</div>
											{aiResult.fairness.concerns && (
												<div className="text-xs text-amber-300/60 mt-2">{aiResult.fairness.concerns}</div>
											)}
										</div>
									)}
								</div>
							</div>

						</div>
					) : (
						<div className="h-full flex flex-col items-center justify-center opacity-10">
							<CheckCircle2 size={120} className="mb-8 text-amber-500" />
							<div className="text-4xl font-black tracking-tighter text-amber-500 uppercase">Select Case</div>
						</div>
					)}
				</div>
			</div>

			{/* Modals */}
			{showPolicyManager && (
				<PolicyManager onClose={() => setShowPolicyManager(false)} />
			)}

			{explanationEditorState.isOpen && activeCase && (
				<ExplanationEditor
					applicationId={activeCase.decision_id}
					currentExplanation={explanationEditorState.initialText}
					counterfactuals={explanationEditorState.counterfactuals}
					isOverride={explanationEditorState.mode === 'override' || (activeCase as any).is_override}
					onClose={() => setExplanationEditorState(prev => ({ ...prev, isOpen: false }))}
					onSubmit={explanationEditorState.mode === 'override' ? async (text, counterfactuals) => {
						if (explanationEditorState.action && selectedCategory) {
							const caseId = activeCase.decision_id;
							
							// Optimistic UI update - remove immediately
							setRealData(prev => ({
								...prev,
								[selectedCategory]: prev[selectedCategory].filter(c => c.decision_id !== caseId)
							}));
							updateState({ activeCase: null });
							
							await api.updateApplicationStatus(
								caseId,
								selectedCategory,
								explanationEditorState.action,
								text
							);
						}
					} : undefined}
					onSave={async () => {
						// For non-override edits, just refresh
						if (explanationEditorState.mode !== 'override') {
							const newData = await api.getApplications();
							setRealData(newData);
							if (selectedCategory) {
								const updatedCase = newData[selectedCategory].find(c => c.decision_id === activeCase.decision_id);
								if (updatedCase) updateState({ activeCase: updatedCase });
							}
						}
					}}
				/>
			)}
		</div>
	);
}
