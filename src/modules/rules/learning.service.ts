/**
 * Self-learning from the chats. After a chat message (or a 👍 / 👎 on a reply) one
 * small AI request reviews the exchange and says whether it shows a CORRECT or a
 * WRONG response and which general lesson follows:
 *   - wrong   → the correction becomes a lesson (or raises an existing one: a
 *               repeated mistake moves up and is marked as repeated);
 *   - correct → the lesson / logic that produced it is reinforced.
 * Active lessons are added to the common rule of every later quote
 * (rule.service.ts). The user can edit, switch off, delete or merge them.
 * Runs in the background, one review at a time; it never delays or breaks a chat.
 */
import type { LlmProvider } from '../../lib/llm';
import { getEffectiveLlmConfig, getLlmProvider } from '../../lib/llm';
import { prisma } from '../../lib/prisma';
import { getPromptText } from '../prompts/prompt.service';
import type { BomBoard } from '../quote/quote.bom';

export type Verdict = 'CORRECT' | 'WRONG';

export interface LearnInput {
  quoteId: number;
  brands: string[];
  source: 'CHAT' | 'BUTTON';
  /** The reply the user reacted to. */
  previousReply: string;
  /** What the user wrote (or the comment with 👎). */
  userMessage: string;
  /** The answer to it (chat only). */
  reply?: string;
  before?: BomBoard[] | null;
  after?: BomBoard[] | null;
  /** 👍 / 👎: the user's own verdict — the AI may not change it. */
  verdict?: Verdict;
}

interface LearnedEvent {
  brand?: unknown;
  verdict?: unknown;
  detail?: unknown;
  lessonId?: unknown;
  lesson?: unknown;
  topic?: unknown;
}

const MAX_CHANGES = 40;

/** The BOM lines a chat message changed, as short text ("- old" / "+ new"). */
export function bomChanges(before?: BomBoard[] | null, after?: BomBoard[] | null): string {
  if (!before || !after) return '';
  const count = (boards: BomBoard[]) => {
    const m = new Map<string, number>();
    for (const b of boards)
      for (const f of b.feeders ?? [])
        for (const it of f.items ?? []) {
          const key = `${b.name} / ${f.name} / ${it.description} / ${it.modelNo ?? 'no code'} / qty ${it.qty}`;
          m.set(key, (m.get(key) ?? 0) + 1);
        }
    return m;
  };
  const a = count(before);
  const b = count(after);
  const removed = [...a].filter(([k, n]) => (b.get(k) ?? 0) < n).map(([k]) => `- ${k}`);
  const added = [...b].filter(([k, n]) => (a.get(k) ?? 0) < n).map(([k]) => `+ ${k}`);
  const lines = [...removed.slice(0, MAX_CHANGES / 2), ...added.slice(0, MAX_CHANGES / 2)];
  const more = removed.length + added.length - lines.length;
  return lines.join('\n') + (more > 0 ? `\n(and ${more} more)` : '');
}

function parseEvents(raw: string): LearnedEvent[] {
  try {
    const cleaned = raw.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/i, '').trim();
    const start = cleaned.indexOf('{');
    const parsed = JSON.parse(start > 0 ? cleaned.slice(start) : cleaned) as { events?: unknown };
    return Array.isArray(parsed.events) ? (parsed.events as LearnedEvent[]).slice(0, 10) : [];
  } catch {
    return [];
  }
}

const sameText = (a: string, b: string) =>
  a.toLowerCase().replace(/\W+/g, ' ').trim() === b.toLowerCase().replace(/\W+/g, ' ').trim();

/** Review one exchange and store what it teaches. Returns the number of events stored. */
export async function learnFromExchange(provider: LlmProvider, input: LearnInput): Promise<number> {
  const companies = await prisma.company.findMany({
    where: { name: { in: input.brands } },
    select: {
      id: true,
      name: true,
      commonRule: { select: { content: true } },
      ruleLessons: {
        orderBy: [{ wrongCount: 'desc' }, { lastSeenAt: 'desc' }],
        take: 150,
        select: { id: true, lesson: true, topic: true },
      },
    },
  });
  if (!companies.length) return 0;

  // The rules are the stable part of the request (cached by the provider).
  const system =
    (await getPromptText('rules.learn')) +
    companies.map((c) => `\n\nCOMMON RULE of brand "${c.name}":\n${c.commonRule?.content.trim() || '(none)'}`).join('');
  const changes = bomChanges(input.before, input.after);
  const user =
    companies
      .map(
        (c) =>
          `LESSONS of brand "${c.name}":\n` +
          (c.ruleLessons.map((l) => `[${l.id}] ${l.topic ? `${l.topic}: ` : ''}${l.lesson}`).join('\n') || '(none yet)'),
      )
      .join('\n\n') +
    `\n\nEARLIER REPLY:\n${input.previousReply.slice(0, 4000)}` +
    (input.verdict
      ? `\n\nTHE USER MARKED THAT REPLY ${input.verdict}.` +
        (input.userMessage.trim() ? ` Comment:\n${input.userMessage.slice(0, 4000)}` : '')
      : `\n\nUSER MESSAGE:\n${input.userMessage.slice(0, 4000)}`) +
    (input.reply ? `\n\nREPLY TO IT:\n${input.reply.slice(0, 4000)}` : '') +
    (changes ? `\n\nBOM LINES CHANGED (- before, + after):\n${changes}` : '');
  const raw = await provider.complete([{ role: 'user', content: user }], {
    system,
    json: true,
    maxTokens: 4000,
    label: 'rules:learn',
  });

  let stored = 0;
  for (const e of parseEvents(raw)) {
    const verdict = input.verdict ?? (String(e.verdict ?? '').toUpperCase() as Verdict);
    if (verdict !== 'CORRECT' && verdict !== 'WRONG') continue;
    const named = companies.find((c) => c.name.toLowerCase() === String(e.brand ?? '').trim().toLowerCase());
    const company = named ?? (companies.length === 1 ? companies[0]! : null);
    if (!company) continue;
    const detail = String(e.detail ?? '').trim().slice(0, 2000);
    const text = String(e.lesson ?? '').trim().slice(0, 2000);
    // An id that is not in this brand's list is ignored.
    let lessonId = company.ruleLessons.find((l) => l.id === Number(e.lessonId))?.id ?? null;
    if (!lessonId && text) lessonId = company.ruleLessons.find((l) => sameText(l.lesson, text))?.id ?? null;
    if (!lessonId && !text) continue;
    if (lessonId) {
      // Known lesson: counted (repeated mistakes rise in priority). One the user
      // switched off stays off, and its wording stays the user's.
      await prisma.ruleLesson.update({
        where: { id: lessonId },
        data: {
          ...(verdict === 'WRONG' ? { wrongCount: { increment: 1 } } : { correctCount: { increment: 1 } }),
          lastSeenAt: new Date(),
        },
      });
    } else {
      const created = await prisma.ruleLesson.create({
        data: {
          companyId: company.id,
          topic: String(e.topic ?? '').trim().slice(0, 120),
          lesson: text,
          wrongCount: verdict === 'WRONG' ? 1 : 0,
          correctCount: verdict === 'CORRECT' ? 1 : 0,
        },
      });
      lessonId = created.id;
      company.ruleLessons.push({ id: created.id, lesson: text, topic: created.topic });
    }
    await prisma.ruleFeedback.create({
      data: {
        companyId: company.id,
        quoteId: input.quoteId,
        lessonId,
        verdict,
        source: input.source,
        detail: detail || input.userMessage.slice(0, 500) || text,
      },
    });
    stored++;
  }
  return stored;
}

let queue: Promise<void> = Promise.resolve();

/** Queue a review of one exchange (background; does nothing when learning is off). */
export function learnInBackground(input: LearnInput): void {
  queue = queue
    .then(async () => {
      const cfg = await getEffectiveLlmConfig();
      if (!cfg.selfLearning) return;
      const provider = await getLlmProvider();
      if (provider.name === 'stub') return;
      await learnFromExchange(provider, input);
    })
    .catch((err) => console.warn('[learning] review failed:', (err as Error).message));
}
