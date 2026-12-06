import { FORM_FIELDS } from './constants';

export type AutofillResult = {
	values: Record<string, string>;
	filled: string[];
	skipped: string[];
};

// "Monthly Income" / "monthly-income" -> "monthly_income"
const normalize = (s: string) => s.trim().toLowerCase().replace(/[\s\-]+/g, '_');

export function parseAutofill(rawText: string, type: string): AutofillResult {
	const fields = FORM_FIELDS[type] || [];
	const byName = new Map(fields.map(f => [f.name, f]));
	const values: Record<string, string> = {};
	const filled: string[] = [];
	const skipped: string[] = [];

	const text = rawText.replace(/^\uFEFF/, ''); // strip BOM some editors add

	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith('#')) continue;   // blank or comment
		const idx = line.indexOf(':');
		if (idx === -1) continue;                      // not a key: value line

		const key = normalize(line.slice(0, idx));
		const val = line.slice(idx + 1).trim();
		const field = byName.get(key);

		if (!field || val === '') { skipped.push(key); continue; }

		if (field.type === 'select') {
			const match = field.options?.find(o => o.toLowerCase() === val.toLowerCase());
			if (!match) { skipped.push(key); continue; }
			values[key] = match;
		} else if (field.type === 'number') {
			const cleaned = val.replace(/^RM\s*/i, '').replace(/,/g, '');
			if (isNaN(Number(cleaned))) { skipped.push(key); continue; }
			values[key] = cleaned;
		} else {
			values[key] = val;
		}
		filled.push(key);
	}
	return { values, filled, skipped };
}