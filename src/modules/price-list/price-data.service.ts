/**
 * Price data: the catalogue numbers and prices of every price-list PDF, kept in
 * our database (price_records) and maintained in the background — on upload, and
 * at start-up for files that have none yet. Local and free (no AI call).
 *   1. EXTRACT — scripts/price_rows.py (PyMuPDF) reads each page's price tables.
 *   2. VERIFY  — every row is looked up again in the original PDF with a second,
 *      independent reader (pdfjs): VERIFIED = code and price stand on one line;
 *      REVIEW = something does not fully agree; FAILED = not found there.
 * Quotes take prices from VERIFIED rows only (applyPriceData). Nothing here knows
 * a product or a brand.
 */
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../lib/http-error';
import { extractPages, type Page } from '../../lib/pdf/extract-rows';
import { isPdf } from './price-list.ai';

export interface ExtractedRow {
  page: number;
  code: string;
  price: number;
  others: number[];
  description: string;
}
interface ExtractResult {
  pages: number;
  unpriced: number;
  rows: ExtractedRow[];
}
export type PriceStatus = 'VERIFIED' | 'REVIEW' | 'FAILED';

async function extractPriceRows(pdfPath: string): Promise<ExtractResult> {
  const script = path.resolve(process.cwd(), 'scripts', 'price_rows.py');
  const out = path.join(os.tmpdir(), `jobwork-price-rows-${process.pid}-${Date.now()}.json`);
  const python = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'py' : 'python3');
  try {
    await new Promise<void>((resolve, reject) => {
      let stderr = '';
      const args = [...(python === 'py' ? ['-3'] : []), script, path.resolve(pdfPath), out];
      const child = spawn(python, args, { windowsHide: true });
      child.stdout.resume(); // nothing is read from it; never let the pipe fill up
      child.stderr.on('data', (d) => (stderr += String(d)));
      child.on('error', (e) => reject(new Error(`Python could not be started: ${e.message}`)));
      child.on('close', (code) =>
        code === 0
          ? resolve()
          : reject(new Error(stderr.trim().split('\n').slice(-2).join(' ') || `price_rows.py ended with code ${code}`)),
      );
    });
    return JSON.parse(await fs.readFile(out, 'utf8')) as ExtractResult;
  } finally {
    await fs.rm(out, { force: true }).catch(() => undefined);
  }
}

/** Words printed within this many points of each other count as one table line. */
const LINE_SLACK = 6;
/** Below this (₹) a number is more likely a packing quantity than a price: a person decides. */
const LOW_PRICE = 25;
const NUMBER = /\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?/g;

/** Check the extracted rows against the PDF's pages as the second reader sees them. */
export function verifyRows(
  rows: ExtractedRow[],
  pages: Page[],
): (ExtractedRow & { status: PriceStatus; note: string | null })[] {
  const wordsByPage = new Map(pages.map((p) => [p.pageNo, p.rows.flatMap((row) => row.words)]));
  const pricesByCode = new Map<string, Set<number>>();
  for (const r of rows) {
    const k = r.code.toUpperCase();
    (pricesByCode.get(k) ?? pricesByCode.set(k, new Set()).get(k)!).add(r.price);
  }
  return rows.map((r) => {
    const code = r.code.toUpperCase();
    const words = wordsByPage.get(r.page) ?? [];
    // The code as a whole token — not as a part of a longer code.
    const hasCode = (s: string) =>
      s.toUpperCase().split(/[\s|]+/).some((t) => t.replace(/^[.,;:()]+|[.,;:()]+$/g, '') === code);
    const hasPrice = (s: string) => (s.match(NUMBER) ?? []).some((n) => Number(n.replace(/,/g, '')) === r.price);
    const codeWords = words.filter((w) => hasCode(w.str));
    if (!codeWords.length) {
      return { ...r, status: 'FAILED', note: `The second reading does not find the code on page ${r.page}.` };
    }
    const onLine = codeWords.some((c) =>
      words.some((w) => Math.abs(w.top - c.top) <= LINE_SLACK && w.x >= c.x && hasPrice(w.str)),
    );
    if (!onLine) {
      return words.some((w) => hasPrice(w.str))
        ? { ...r, status: 'REVIEW', note: 'The price is on the page but not on the code’s line.' }
        : { ...r, status: 'FAILED', note: `The second reading does not find the price on page ${r.page}.` };
    }
    if (r.others.length) {
      return { ...r, status: 'REVIEW', note: `Several prices stand on this line: ${[r.price, ...r.others].join(', ')}.` };
    }
    if (r.price < LOW_PRICE) {
      return { ...r, status: 'REVIEW', note: 'Unusually low — may be a quantity from a neighbouring column.' };
    }
    const all = [...(pricesByCode.get(code) ?? [])];
    if (all.length > 1) {
      return { ...r, status: 'REVIEW', note: `Printed with different prices in this file: ${all.join(', ')}.` };
    }
    return { ...r, status: 'VERIFIED', note: null };
  });
}

let queue: Promise<void> = Promise.resolve();

/** Resolves when every queued job has finished (used by scripts/tests). */
export function whenPriceDataIdle(): Promise<void> {
  return queue;
}

/** Build (or rebuild) a price list's data in the background. Only PDFs have a page layout to read. */
export async function startPriceData(documentId: number): Promise<void> {
  const doc = await prisma.productDocument.findUnique({ where: { id: documentId } });
  if (!doc) throw HttpError.notFound('Price list not found');
  if (doc.kind !== 'PRICE_LIST' || !isPdf(doc.mimeType, doc.fileName)) return;
  if (doc.priceStatus === 'PROCESSING') return;
  await prisma.productDocument.update({
    where: { id: documentId },
    data: { priceStatus: 'PROCESSING', priceError: null },
  });
  queue = queue
    .then(() => runPriceData(documentId))
    .catch((err) => console.warn('[price data]', (err as Error).message));
}

async function runPriceData(documentId: number): Promise<void> {
  const doc = await prisma.productDocument.findUnique({ where: { id: documentId } });
  if (!doc) return;
  try {
    const extracted = await extractPriceRows(doc.storagePath);
    const pages = await extractPages(new Uint8Array(await fs.readFile(doc.storagePath)));
    // The same code + price on the same page (a repeated table) is one row.
    const seen = new Set<string>();
    const rows = verifyRows(extracted.rows, pages).filter((r) => {
      const key = `${r.code.toUpperCase()}|${r.price}|${r.page}`;
      return !seen.has(key) && Boolean(seen.add(key));
    });
    await prisma.$transaction(
      async (tx) => {
        await tx.priceRecord.deleteMany({ where: { documentId } });
        for (let i = 0; i < rows.length; i += 500) {
          await tx.priceRecord.createMany({
            data: rows.slice(i, i + 500).map((r) => ({
              documentId,
              catalogNo: r.code.slice(0, 160),
              description: r.description,
              listPrice: r.price,
              otherPrices: r.others.length ? (r.others as Prisma.InputJsonValue) : undefined,
              pageNo: r.page,
              status: r.status,
              note: r.note?.slice(0, 500) ?? null,
            })),
          });
        }
        await tx.productDocument.update({
          where: { id: documentId },
          data: {
            priceStatus: 'COMPLETED',
            priceError: null,
            priceRows: rows.length,
            priceVerified: rows.filter((r) => r.status === 'VERIFIED').length,
            priceUnpriced: extracted.unpriced,
            priceCheckedAt: new Date(),
          },
        });
      },
      { timeout: 120_000 },
    );
  } catch (err) {
    await prisma.productDocument
      .update({
        where: { id: documentId },
        data: { priceStatus: 'FAILED', priceError: (err as Error).message.slice(0, 2000) },
      })
      .catch(() => undefined); // the file may have been deleted meanwhile
  }
}

/** Boot: restart what a restart interrupted and build the data of files that have none yet. */
export async function maintainPriceData(): Promise<void> {
  await prisma.productDocument.updateMany({
    where: { priceStatus: 'PROCESSING' },
    data: { priceStatus: 'NOT_STARTED' },
  });
  const docs = await prisma.productDocument.findMany({
    where: { kind: 'PRICE_LIST', priceStatus: 'NOT_STARTED' },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  for (const d of docs) await startPriceData(d.id);
}

export async function listPriceRecords(
  documentId: number,
  query: { page: number; limit: number; search?: string; status?: PriceStatus },
) {
  const where: Prisma.PriceRecordWhereInput = {
    documentId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.search
      ? { OR: [{ catalogNo: { contains: query.search } }, { description: { contains: query.search } }] }
      : {}),
  };
  const [data, total, summary] = await Promise.all([
    prisma.priceRecord.findMany({
      where,
      orderBy: [{ pageNo: 'asc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.priceRecord.count({ where }),
    prisma.productDocument.findUnique({
      where: { id: documentId },
      select: {
        priceStatus: true,
        priceError: true,
        priceRows: true,
        priceVerified: true,
        priceUnpriced: true,
        priceCheckedAt: true,
      },
    }),
  ]);
  if (!summary) throw HttpError.notFound('Price list not found');
  return {
    data,
    summary,
    meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
  };
}

export interface PriceItem {
  catalogNo: string | null;
  listPrice: number | null;
  note: string;
}
export interface PriceDataUse {
  confirmed: number;
  filled: number;
  corrected: string[];
}

/**
 * Price the items that carry a catalogue number from the VERIFIED price data of
 * the quoted files: confirm the price, fill a missing one, correct a wrong one
 * (noted on the line). A code whose verified prices differ between files is left
 * as it is — the code alone cannot say which list applies.
 */
export async function applyPriceData(items: PriceItem[], documentIds: number[]): Promise<PriceDataUse> {
  const use: PriceDataUse = { confirmed: 0, filled: 0, corrected: [] };
  const codes = [...new Set(items.flatMap((i) => (i.catalogNo ? [i.catalogNo.trim()] : [])))];
  if (!codes.length || !documentIds.length) return use;
  const rows = await prisma.priceRecord.findMany({
    where: { documentId: { in: documentIds }, catalogNo: { in: codes }, status: 'VERIFIED' },
    select: { catalogNo: true, listPrice: true, pageNo: true },
  });
  const byCode = new Map<string, { prices: Set<number>; page: number }>();
  for (const r of rows) {
    const k = r.catalogNo.toUpperCase();
    const e = byCode.get(k) ?? { prices: new Set<number>(), page: r.pageNo };
    e.prices.add(Number(r.listPrice));
    byCode.set(k, e);
  }
  for (const it of items) {
    const hit = it.catalogNo ? byCode.get(it.catalogNo.trim().toUpperCase()) : undefined;
    if (!hit || hit.prices.size !== 1) continue;
    const price = [...hit.prices][0]!;
    const from = it.listPrice;
    if (from == null) {
      it.listPrice = price;
      it.note = `Price from the verified price data (page ${hit.page}). ${it.note}`.trim().slice(0, 1000);
      use.filled++;
    } else if (Math.abs(from - price) > 0.005) {
      it.listPrice = price;
      it.note = `Price corrected from ${from} to ${price} by the verified price data (page ${hit.page}). ${it.note}`
        .trim()
        .slice(0, 1000);
      use.corrected.push(`${it.catalogNo}: ${from} → ${price}`);
    } else {
      use.confirmed++;
    }
  }
  return use;
}
