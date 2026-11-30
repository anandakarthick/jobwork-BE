/**
 * The common rule: each brand has ONE rule text, applied automatically to every
 * quote and chat of that brand (there is no rule selection). What the chats have
 * taught (rule_lessons) is added after it, most repeated mistakes first. The rule
 * goes to the AI as text, so the saved wording always applies — nothing to train.
 */
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../lib/http-error';

/** Lessons added to a quote: enough for months of corrections, bounded in cost. */
const MAX_LESSONS_PER_BRAND = 80;

export interface CommonRules {
  /** The text the AI receives; empty when no brand has a rule. */
  text: string;
  /** What was applied, for the reply, e.g. "LK common rule v3 + 4 lessons". */
  names: string[];
}

/** The common rules (and lessons) of the quoted brands. */
export async function commonRulesForBrands(brands: string[]): Promise<CommonRules> {
  if (!brands.length) return { text: '', names: [] };
  const companies = await prisma.company.findMany({
    where: { name: { in: brands } },
    select: {
      name: true,
      commonRule: { select: { content: true, version: true } },
      ruleLessons: {
        where: { status: 'ACTIVE' },
        orderBy: [{ wrongCount: 'desc' }, { correctCount: 'desc' }, { lastSeenAt: 'desc' }],
        take: MAX_LESSONS_PER_BRAND,
        select: { lesson: true, wrongCount: true },
      },
    },
    orderBy: { id: 'asc' },
  });
  const parts: string[] = [];
  const names: string[] = [];
  for (const c of companies) {
    const rule = c.commonRule?.content.trim() ?? '';
    if (!rule && !c.ruleLessons.length) continue;
    const lessons = c.ruleLessons.map(
      (l) => `- ${l.wrongCount > 1 ? `[corrected ${l.wrongCount} times — never repeat this mistake] ` : ''}${l.lesson.trim()}`,
    );
    parts.push(
      `Brand "${c.name}" — COMMON RULE:\n${rule}` +
        (lessons.length
          ? `\n\nBrand "${c.name}" — LESSONS FROM EARLIER QUOTES (corrections by the engineers; where one ` +
            `contradicts the common rule, the lesson applies; the first ones matter most):\n${lessons.join('\n')}`
          : ''),
    );
    names.push(
      `${c.name} common rule${c.commonRule ? ` v${c.commonRule.version}` : ''}` +
        (lessons.length ? ` + ${lessons.length} lesson${lessons.length === 1 ? '' : 's'}` : ''),
    );
  }
  return { text: parts.join('\n\n'), names };
}

async function ensureCompany(companyId: number) {
  const co = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
  if (!co) throw HttpError.notFound('Brand not found');
}

/** Everything the brand page shows: the rule, its versions, the lessons, recent feedback. */
export async function getCommonRule(companyId: number) {
  await ensureCompany(companyId);
  const [rule, versions, lessons, feedback] = await Promise.all([
    prisma.brandCommonRule.findUnique({ where: { companyId } }),
    prisma.brandRuleVersion.findMany({
      where: { companyId },
      orderBy: { version: 'desc' },
      take: 30,
      select: { id: true, version: true, note: true, createdAt: true },
    }),
    prisma.ruleLesson.findMany({
      where: { companyId },
      orderBy: [{ wrongCount: 'desc' }, { correctCount: 'desc' }, { lastSeenAt: 'desc' }],
      take: 300,
    }),
    prisma.ruleFeedback.findMany({
      where: { companyId },
      orderBy: { id: 'desc' },
      take: 30,
      select: { id: true, quoteId: true, lessonId: true, verdict: true, source: true, detail: true, createdAt: true },
    }),
  ]);
  return {
    content: rule?.content ?? '',
    version: rule?.version ?? 0,
    updatedAt: rule?.updatedAt ?? null,
    versions,
    lessons,
    feedback,
  };
}

/**
 * Save a new text of the brand's common rule (a new version). `baseVersion` is
 * the version the editor started from: if the rule changed since, nothing is
 * overwritten and the user is told.
 */
export async function saveCommonRule(
  companyId: number,
  input: { content: string; baseVersion?: number },
  note = 'Edited',
  /** Marked MERGED in the same transaction (its text is part of the new version). */
  lessonToMerge?: number,
) {
  await ensureCompany(companyId);
  const content = input.content.trim();
  await prisma.$transaction(async (tx) => {
    const current = await tx.brandCommonRule.findUnique({ where: { companyId } });
    const version = current?.version ?? 0;
    if (input.baseVersion !== undefined && input.baseVersion !== version) {
      throw HttpError.badRequest(
        'The common rule was changed meanwhile. Reload the page and make your change again.',
      );
    }
    if ((current?.content ?? '') === content) return;
    const last = await tx.brandRuleVersion.aggregate({ where: { companyId }, _max: { version: true } });
    const next = Math.max(version, last._max.version ?? 0) + 1;
    if (current) {
      // Guarded by version: two saves at the same moment cannot both win.
      const { count } = await tx.brandCommonRule.updateMany({
        where: { companyId, version },
        data: { content, version: next },
      });
      if (!count) throw HttpError.badRequest('The common rule was changed meanwhile. Reload the page and try again.');
    } else {
      await tx.brandCommonRule.create({ data: { companyId, content, version: next } });
    }
    await tx.brandRuleVersion.create({ data: { companyId, version: next, content, note: note.slice(0, 190) } });
    if (lessonToMerge) await tx.ruleLesson.update({ where: { id: lessonToMerge }, data: { status: 'MERGED' } });
  });
  return getCommonRule(companyId);
}

export async function getRuleVersion(companyId: number, versionId: number) {
  const row = await prisma.brandRuleVersion.findFirst({ where: { id: versionId, companyId } });
  if (!row) throw HttpError.notFound('Version not found');
  return row;
}

/** Make an earlier version the current rule (saved as a new version). */
export async function restoreRuleVersion(companyId: number, versionId: number) {
  const row = await getRuleVersion(companyId, versionId);
  return saveCommonRule(companyId, { content: row.content }, `Restored version ${row.version}`);
}

async function ensureLesson(companyId: number, lessonId: number) {
  const row = await prisma.ruleLesson.findFirst({ where: { id: lessonId, companyId } });
  if (!row) throw HttpError.notFound('Lesson not found');
  return row;
}

/** Edit a lesson's wording or switch it on / off. */
export async function updateLesson(
  companyId: number,
  lessonId: number,
  input: { lesson?: string; status?: 'ACTIVE' | 'DISABLED' },
) {
  await ensureLesson(companyId, lessonId);
  await prisma.ruleLesson.update({ where: { id: lessonId }, data: input });
  return getCommonRule(companyId);
}

const LEARNED_HEADING = '## Learned corrections';

/** Write a lesson into the rule text itself (a new version); it stops being a separate lesson. */
export async function mergeLesson(companyId: number, lessonId: number) {
  const lesson = await ensureLesson(companyId, lessonId);
  if (lesson.status === 'MERGED') throw HttpError.badRequest('This lesson is already part of the rule.');
  const rule = await prisma.brandCommonRule.findUnique({ where: { companyId } });
  const base = rule?.content.trim() ?? '';
  // It goes to the end of the "Learned corrections" section, wherever that stands.
  const at = base.indexOf(LEARNED_HEADING);
  const nextSection = at < 0 ? -1 : base.indexOf('\n## ', at + LEARNED_HEADING.length);
  const line = `- ${lesson.lesson.trim()}`;
  const content =
    at < 0
      ? `${base}\n\n${LEARNED_HEADING}\n${line}`
      : nextSection < 0
        ? `${base}\n${line}`
        : `${base.slice(0, nextSection).trimEnd()}\n${line}\n${base.slice(nextSection)}`;
  return saveCommonRule(companyId, { content, baseVersion: rule?.version ?? 0 }, 'Lesson added to the rule', lessonId);
}

export async function deleteLesson(companyId: number, lessonId: number) {
  await ensureLesson(companyId, lessonId);
  await prisma.ruleLesson.delete({ where: { id: lessonId } });
  return getCommonRule(companyId);
}
