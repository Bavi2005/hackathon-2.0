import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Loader2, Download, Clock, CheckCircle2, XCircle, Upload } from 'lucide-react';
import { CATEGORIES, FORM_FIELDS } from '../lib/constants';
import { ApplicationType, AiResultType } from '../lib/types';
import { parseAutofill } from '../lib/autofill';
import AiResult from './AiResult';
import AssessmentDetails from './AssessmentDetails';
import { api } from '../lib/api';

interface CustomerPortalProps {
	onBack: () => void;
}

export default function CustomerPortal({ onBack }: CustomerPortalProps) {
	const [applicationType, setApplicationType] = useState<ApplicationType>(null);
	const [formData, setFormData] = useState<any>({});
	const [isSubmitting, setIsSubmitting] = useState(false);

	// Autofill state
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [uploadMsg, setUploadMsg] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);

	// Polling State
	const [submittedId, setSubmittedId] = useState<string | null>(null);
	const [pollStatus, setPollStatus] = useState<'idle' | 'waiting' | 'completed'>('idle');
	const [aiResult, setAiResult] = useState<AiResultType | null>(null);
	// Raw automated assessment of the submitted application (shown while pending).
	const [submittedResult, setSubmittedResult] = useState<any | null>(null);

	// First word of the customer's name, used for greetings
	const firstName = (formData.full_name || '').trim().split(/\s+/)[0];

	// Polling Effect
	useEffect(() => {
		let interval: NodeJS.Timeout;
		if (pollStatus === 'waiting' && submittedId && applicationType) {
			interval = setInterval(async () => {
				try {
					const status = await api.getApplicationStatus(submittedId, applicationType);
					// New applications enter the human-review queue (status
					// pending_human), so transform() labels them "Pending" until an
					// auditor decides. Show the result screen once that has happened.
					if (status && status.model_output.label !== 'Pending') {
						// Carry the transparent metrics through so the result screen can
						// explain the decision (stability + data completeness).
						setAiResult({
							decision: status.model_output.label,
							summary: status.explanation.summary,
							counterfactuals: status.ai_result?.counterfactuals,
							key_metrics: status.ai_result?.key_metrics,
							data_quality: status.ai_result?.data_quality,
							reliability_metadata: status.ai_result?.reliability_metadata
						});
						setPollStatus('completed');
					}
				} catch (e) { console.error("Polling Error", e); }
			}, 2000); // Check every 2 seconds
		}
		return () => clearInterval(interval);
	}, [pollStatus, submittedId, applicationType]);

	// Fetch the persisted record once (used by the waiting screen to show the
	// automated metrics while an auditor has not decided yet).
	useEffect(() => {
		let cancelled = false;
		if (!submittedId) return;
		api.getRawApplication(submittedId).then(app => {
			if (!cancelled && app?.ai_result) setSubmittedResult(app.ai_result);
		}).catch(() => { });
		return () => { cancelled = true; };
	}, [submittedId]);

	// Reads a .txt file in the browser and merges recognised fields into formData
	const handleAutofillFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file || !applicationType) return;

		if (!file.name.toLowerCase().endsWith('.txt')) {
			setUploadMsg({ kind: 'err', text: 'Please upload a .txt file.' });
		} else if (file.size > 100 * 1024) {
			setUploadMsg({ kind: 'err', text: 'File is too large (limit 100 KB).' });
		} else {
			const { values, filled, skipped } = parseAutofill(await file.text(), applicationType);
			if (filled.length === 0) {
				setUploadMsg({ kind: 'err', text: 'No matching fields found. Is this the right category file?' });
			} else {
				setFormData((prev: any) => ({ ...prev, ...values })); // file overrides; other typed values stay
				setUploadMsg({
					kind: skipped.length ? 'warn' : 'ok',
					text: `Filled ${filled.length} field(s).` +
						(skipped.length ? ` Ignored: ${skipped.join(', ')}.` : ' Please review before submitting.'),
				});
			}
		}
		e.target.value = ''; // allows re-uploading the same file
	};

	const handleFormSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setIsSubmitting(true);
		try {
			// Convert numeric fields based on FORM_FIELDS config
			const cleanedData = { ...formData };
			const fields = FORM_FIELDS[applicationType || 'loan'] || [];
			fields.forEach(field => {
				if (field.type === 'number' && cleanedData[field.name]) {
					cleanedData[field.name] = Number(cleanedData[field.name]);
				}
			});

			const response = await api.submitApplication(applicationType, cleanedData);
			setSubmittedId(response.id);
			setPollStatus('waiting');
			setIsSubmitting(false);
		} catch (e) {
			console.error("Submission error:", e);
			alert("Submission failed. Please try again.");
			setIsSubmitting(false);
		}
	};

	// --- SUCCESS / RESULT SCREEN ---
	if (aiResult) {
		return <AiResult result={aiResult} onReset={() => {
			setAiResult(null);
			setApplicationType(null);
			setFormData({});
			setUploadMsg(null);
			setSubmittedId(null);
			setPollStatus('idle');
		}} />;
	}

	// --- WAITING SCREEN ---
	if (pollStatus === 'waiting') {
		return (
			<div className="min-h-screen bg-[#1a100e] flex flex-col items-center justify-center p-8 relative overflow-hidden">
				<div className="absolute inset-0 bg-gradient-to-b from-[#291d1a]/50 to-[#1a100e]" />
				<div className="relative z-10 text-center max-w-xl p-10 bg-amber-900/10 backdrop-blur-xl rounded-[3rem] border border-amber-500/20 shadow-2xl">
					<Loader2 size={80} className="text-amber-400 animate-spin mx-auto mb-8" />
					<h1 className="text-4xl font-black text-amber-50 mb-4">Application Submitted</h1>
					<p className="text-xl text-amber-200/80 font-medium mb-8 leading-relaxed">
						Thank you for applying{firstName ? `, ${firstName}` : ''}. Your application <span className="text-amber-400 font-mono font-bold">#{submittedId?.slice(0, 8)}</span> is currently under review by our AI Auditing System.
					</p>
					<div className="bg-black/30 rounded-xl p-4 flex items-center justify-center gap-3 text-sm text-amber-400 font-bold uppercase tracking-widest">
						<Clock size={16} /> Live Status: Pending Review
					</div>

					{/* Automated assessment metrics (rule-based, explained, never a prediction) */}
					{submittedResult && (
						<div className="mt-8 text-left">
							<AssessmentDetails
								aiResult={submittedResult}
								isPending
								observedDecision={submittedResult?.decision?.status}
							/>
						</div>
					)}

					<p className="text-xs text-amber-500/50 mt-6">Please do not close this window.</p>
				</div>
			</div>
		);
	}

	// --- FORM SCREEN ---
	if (applicationType) {
		return (
			<div className="min-h-screen bg-[#1a100e] text-amber-100 p-8 relative overflow-hidden flex flex-col items-center">
				{/* BACKDROP FOR FORM */}
				<div className="absolute inset-0 bg-cover bg-center opacity-40" style={{ backgroundImage: 'url(/app_bg.png)' }} />
				<div className="absolute inset-0 bg-gradient-to-b from-[#1a100e]/80 via-[#1a100e]/50 to-[#1a100e]" />

				<div className="w-full max-w-2xl relative z-10">
					<button
						onClick={() => { setApplicationType(null); setFormData({}); setUploadMsg(null); }}
						className="mb-8 flex items-center gap-2 text-amber-400 hover:text-amber-300 font-bold"
					>
						<ArrowLeft size={20} /> Back
					</button>
					<div className="bg-white/5 backdrop-blur-2xl rounded-[2.5rem] p-10 border border-amber-500/20 shadow-2xl">
						<h1 className="text-4xl font-black text-white mb-2 capitalize">{applicationType} Application</h1>
						<p className="text-amber-400/70 mb-2">
							{firstName ? `Hello, ${firstName}. ` : 'Dear valued customer, '}
							please complete the details below, or upload a text file to fill them in automatically.
						</p>

						{/* AUTOFILL UPLOAD */}
						<div className="mb-8 mt-6 rounded-2xl border border-dashed border-amber-500/40 bg-black/20 p-5">
							<input ref={fileInputRef} type="file" accept=".txt,text/plain" hidden onChange={handleAutofillFile} />
							<div className="flex flex-wrap items-center justify-between gap-3">
								<button
									type="button"
									onClick={() => fileInputRef.current?.click()}
									className="flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-2 font-bold text-amber-400 hover:bg-amber-500/20"
								>
									<Upload size={18} /> Upload .txt to autofill
								</button>
								<a
									href={`/samples/${applicationType}_sample.txt`}
									download
									className="text-sm text-amber-400/70 underline hover:text-amber-300"
								>
									Download sample file
								</a>
							</div>
							{uploadMsg && (
								<p className={`mt-3 text-sm ${uploadMsg.kind === 'ok' ? 'text-emerald-400' : uploadMsg.kind === 'warn' ? 'text-amber-300' : 'text-red-400'}`}>
									{uploadMsg.text}
								</p>
							)}
						</div>

						<form onSubmit={handleFormSubmit} className="space-y-6">
							{FORM_FIELDS[applicationType].map(field => (
								<div key={field.name}>
									<label className="block text-sm font-bold text-amber-200/80 mb-2">{field.label}</label>
									{field.type === 'select' ? (
										<select
											required
											value={formData[field.name] ?? ''}
											onChange={e => setFormData({ ...formData, [field.name]: e.target.value })}
											className="w-full bg-black/40 backdrop-blur-md border border-amber-500/20 rounded-xl px-4 py-3 text-white focus:border-amber-400 outline-none"
										>
											<option value="">Select...</option>
											{field.options?.map(opt => <option key={opt} value={opt} className="bg-[#1a100e]">{opt}</option>)}
										</select>
									) : (
										<input
											required
											type={field.type}
											value={formData[field.name] ?? ''}
											onChange={e => setFormData({ ...formData, [field.name]: e.target.value })}
											className="w-full bg-black/40 backdrop-blur-md border border-amber-500/20 rounded-xl px-4 py-3 text-white focus:border-amber-400 outline-none"
										/>
									)}
								</div>
							))}
							<button disabled={isSubmitting} type="submit" className="w-full bg-gradient-to-r from-amber-600 to-yellow-600 hover:from-amber-500 hover:to-yellow-500 text-white font-black py-4 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg">
								{isSubmitting ? <Loader2 className="animate-spin" /> : <Download size={20} />} Submit Application
							</button>
						</form>
					</div>
				</div>
			</div>
		);
	}

	// --- CUSTOMER PORTAL SELECTION ---
	return (
		<div className="min-h-screen bg-[#1a100e] flex flex-col items-center justify-center p-8 relative overflow-hidden">
			{/* BACKDROP FOR SELECTION */}
			<div className="absolute inset-0 bg-cover bg-center opacity-60" style={{ backgroundImage: 'url(/customer_selection_bg.png)' }} />
			<div className="absolute inset-0 bg-gradient-to-b from-[#1a100e]/40 via-transparent to-[#1a100e]" />

			<button onClick={onBack} className="absolute top-8 left-8 flex items-center gap-2 text-amber-400 hover:text-amber-300 z-20 font-bold"><ArrowLeft size={20} /> Back</button>
			<div className="relative z-10 text-center max-w-4xl">
				<h1 className="text-5xl font-black text-white mb-4">What are you applying for?</h1>
				<div className="grid grid-cols-2 gap-6 max-w-3xl mx-auto">
					{CATEGORIES.map(cat => (
						<button key={cat.id} onClick={() => setApplicationType(cat.id as ApplicationType)} className="bg-white/5 backdrop-blur-xl border border-white/10 hover:border-amber-500 hover:bg-amber-900/20 rounded-3xl p-8 transition-all group">
							<cat.icon size={48} className="mx-auto mb-4 text-amber-400 group-hover:scale-110 transition-transform" />
							<h2 className="text-2xl font-bold text-white">{cat.title}</h2>
						</button>
					))}
				</div>
			</div>
		</div>
	);
}