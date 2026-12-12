// Singurul apel Claude (13): AI-ul doar formulează. Stările, pragurile, planul și mesajul public vin din reguli.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { AlertFacts, Option, Vibe } from '../shared/types';

export const SYSTEM = `Ești componenta de formulare a FLOW, un instrument de crowd management pentru stațiunea NIBIRU. Toate cifrele sunt dintr-o simulare demonstrativă.

Regulile sistemului au calculat deja starea zonelor și estimarea, iar un operator uman decide ce ajunge la public. Tu nu stabilești praguri, nu dai instrucțiuni de siguranță și nu inventezi cifre: lucrezi doar cu datele primite.

Întorci două lucruri, în română, pe un ton natural și fără exagerări:

- summary: una sau două fraze pentru operator, care explică tendința folosind cifrele primite și evenimentul din program.
- recs: pentru fiecare vibe din listă, opțiunea din lista de opțiuni care i se potrivește cel mai bine, cu o explicație de o frază (cel mult 25 de cuvinte), adresată participantului la persoana a doua. Spune de ce i se potrivește și, dacă e cazul, că are nevoie de bilet. Folosește doar id-uri din lista primită.`;

export const Output = z.object({
  summary: z.string(),
  recs: z.array(
    z.object({
      vibe: z.enum(['pop', 'party', 'relax', 'adrenalina']),
      optionId: z.string(),
      explanation: z.string(),
    }),
  ),
});

// Datele trimise (13 §4). Planul alertei nu e aici: nu ajunge niciodată la AI.
export interface AiInput {
  facts: AlertFacts;
  zoneName: string;
  vibes: { id: Vibe; label: string; hint: string }[];
  options: (Option & { zoneName: string; walkMin: number })[];
}

// Orice eșec aruncă o eroare cu motivul; apelantul rămâne pe textele pe reguli.
export async function enrich(input: AiInput): Promise<z.infer<typeof Output>> {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('lipsește ANTHROPIC_API_KEY');
  const client = new Anthropic({ maxRetries: 0, timeout: Number(process.env.AI_TIMEOUT_MS) || 20000 });
  const res = await client.messages.parse({
    model: process.env.AI_MODEL || 'claude-opus-5-5',
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: 'low', format: zodOutputFormat(Output) },
    messages: [{ role: 'user', content: JSON.stringify(input, null, 1) }],
  });
  if (res.stop_reason === 'refusal' || !res.parsed_output) {
    throw new Error(`răspuns inutilizabil (${res.stop_reason})`);
  }
  return res.parsed_output;
}
