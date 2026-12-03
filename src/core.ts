// Core Europe PMC REST API client. Zero runtime dependencies outside Node/Workers.
import type { FetchText } from './types.js';

export const REPO = 'europepmc-life-sciences-mcp';
export const API_BASE = 'https://www.ebi.ac.uk/europepmc/webservices/rest';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export class InputError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'InputError';
  }
}

export interface EuropePmcArticle {
  id: string;
  source: string;
  pmid: string | null;
  pmcid: string | null;
  doi: string | null;
  title: string;
  authors: string | null;
  journal: string | null;
  pub_year: string | null;
  pub_type: string | null;
  cited_by_count: number;
  is_open_access: boolean;
  abstract: string | null;
  grants: Array<{ grant_id: string | null; agency: string | null; acronym: string | null }>;
  europepmc_url: string;
}

function parseJson<T>(raw: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('upstream returned malformed JSON');
  }
}

function stripTags(s: string | undefined | null): string | null {
  if (!s) return null;
  return s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || null;
}

function normalizeArticle(r: any): EuropePmcArticle {
  const source = String(r.source ?? 'MED');
  const id = String(r.id ?? r.pmid ?? r.pmcid ?? '');
  const journal =
    r.journalInfo?.journal?.title ??
    r.journalTitle ??
    r.bookOrReportDetails?.publisher ??
    null;
  const grantsRaw = Array.isArray(r.grantsList?.grant) ? r.grantsList.grant : [];
  const grants = grantsRaw.map((g: any) => ({
    grant_id: g.grantId ? String(g.grantId) : null,
    agency: g.agency ? String(g.agency) : null,
    acronym: g.acronym ? String(g.acronym) : null,
  }));

  return {
    id,
    source,
    pmid: r.pmid ? String(r.pmid) : null,
    pmcid: r.pmcid ? String(r.pmcid) : null,
    doi: r.doi ? String(r.doi) : null,
    title: stripTags(r.title) ?? '',
    authors: r.authorString ? String(r.authorString) : null,
    journal: journal ? String(journal) : null,
    pub_year: r.pubYear ? String(r.pubYear) : null,
    pub_type: Array.isArray(r.pubTypeList?.pubType)
      ? r.pubTypeList.pubType[0] ?? null
      : r.pubType
      ? String(r.pubType)
      : null,
    cited_by_count: Number(r.citedByCount ?? 0),
    is_open_access: r.isOpenAccess === 'Y' || r.isOpenAccess === true,
    abstract: stripTags(r.abstractText),
    grants,
    europepmc_url: `https://europepmc.org/article/${source}/${id}`,
  };
}

function clampPageSize(limit?: number, fallback = 10): number {
  const n = limit ?? fallback;
  if (!Number.isInteger(n) || n < 1 || n > 50) {
    throw new InputError('limit must be an integer between 1 and 50.');
  }
  return n;
}

function clampPage(page?: number): number {
  const n = page ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 100) {
    throw new InputError('page must be an integer between 1 and 100.');
  }
  return n;
}

export function normalizeSourceAndId(rawId: string, explicitSource?: string): { source: string; id: string } {
  const trimmed = rawId.trim();
  if (!trimmed) throw new InputError('Article identifier is required.');
  if (/^PMC\d+$/i.test(trimmed)) {
    return { source: (explicitSource ?? 'PMC').toUpperCase(), id: trimmed.toUpperCase() };
  }
  if (/^\d+$/.test(trimmed)) {
    return { source: (explicitSource ?? 'MED').toUpperCase(), id: trimmed };
  }
  const src = (explicitSource ?? 'MED').toUpperCase();
  if (!/^[A-Z]{2,6}$/.test(src)) {
    throw new InputError(`Invalid Europe PMC source "${src}". Examples: "MED", "PMC", "PPR", "AGR".`);
  }
  return { source: src, id: trimmed };
}

export async function searchLiterature(
  fetchText: FetchText,
  args: {
    query: string;
    open_access_only?: boolean;
    sort_by?: 'relevance' | 'citations' | 'date';
    limit?: number;
  }
) {
  const q = args.query?.trim();
  if (!q) throw new InputError('query is required.');
  const pageSize = clampPageSize(args.limit, 10);
  const fullQuery = args.open_access_only ? `(${q}) AND OPEN_ACCESS:y` : q;
  const sortMap: Record<string, string> = {
    relevance: '',
    citations: 'CITED desc',
    date: 'P_PDATE_D desc',
  };
  const sort = sortMap[args.sort_by ?? 'relevance'] ?? '';

  const qs = new URLSearchParams({
    query: fullQuery,
    resultType: 'core',
    pageSize: String(pageSize),
    format: 'json',
  });
  if (sort) qs.set('sort', sort);

  const raw = await fetchText(`${API_BASE}/search?${qs.toString()}`, { cacheTtl: 1800 });
  const data = parseJson<any>(raw);
  const hitCount = Number(data.hitCount ?? 0);
  const list = Array.isArray(data.resultList?.result) ? data.resultList.result : [];
  const articles = list.map(normalizeArticle);

  return {
    summary: `Found ${hitCount} Europe PMC records matching "${q}" (returning ${articles.length}).`,
    query: fullQuery,
    hit_count: hitCount,
    articles,
  };
}

export async function getArticleDetails(
  fetchText: FetchText,
  args: {
    identifier: string;
  }
) {
  const rawId = args.identifier?.trim();
  if (!rawId) throw new InputError('identifier (PMID, PMCID, or DOI) is required.');

  let query: string;
  if (/^PMC\d+$/i.test(rawId)) {
    query = `PMCID:${rawId.toUpperCase()}`;
  } else if (/^10\.\d{4,9}\//i.test(rawId)) {
    query = `DOI:"${rawId}"`;
  } else if (/^\d+$/.test(rawId)) {
    query = `EXT_ID:${rawId} AND SRC:MED`;
  } else {
    query = `EXT_ID:"${rawId}"`;
  }

  const qs = new URLSearchParams({
    query,
    resultType: 'core',
    pageSize: '1',
    format: 'json',
  });
  const raw = await fetchText(`${API_BASE}/search?${qs.toString()}`, { cacheTtl: 3600 });
  const data = parseJson<any>(raw);
  const list = Array.isArray(data.resultList?.result) ? data.resultList.result : [];
  if (list.length === 0) {
    throw new InputError(`No Europe PMC article found for identifier "${rawId}".`);
  }
  const article = normalizeArticle(list[0]);
  return {
    summary: `${article.source}:${article.id} "${article.title}" (${article.pub_year ?? 'n.d.'}, cited by ${article.cited_by_count}).`,
    article,
  };
}

export async function getCitations(
  fetchText: FetchText,
  args: {
    id: string;
    source?: string;
    page?: number;
    limit?: number;
  }
) {
  const { source, id } = normalizeSourceAndId(args.id, args.source);
  const page = clampPage(args.page);
  const pageSize = clampPageSize(args.limit, 10);
  const qs = new URLSearchParams({
    format: 'json',
    page: String(page),
    pageSize: String(pageSize),
  });
  const raw = await fetchText(`${API_BASE}/${encodeURIComponent(source)}/${encodeURIComponent(id)}/citations?${qs.toString()}`, {
    cacheTtl: 1800,
  });
  const data = parseJson<any>(raw);
  const hitCount = Number(data.hitCount ?? 0);
  const list = Array.isArray(data.citationList?.citation) ? data.citationList.citation : [];
  const citations = list.map((c: any) => ({
    id: String(c.id ?? ''),
    source: String(c.source ?? ''),
    title: stripTags(c.title) ?? '',
    authors: c.authorString ? String(c.authorString) : null,
    journal: c.journalAbbreviation ? String(c.journalAbbreviation) : null,
    pub_year: c.pubYear ? String(c.pubYear) : null,
    cited_by_count: Number(c.citedByCount ?? 0),
  }));

  return {
    summary: `Article ${source}:${id} has ${hitCount} citations in Europe PMC (returning ${citations.length} on page ${page}).`,
    source,
    id,
    hit_count: hitCount,
    page,
    citations,
  };
}

export async function getReferences(
  fetchText: FetchText,
  args: {
    id: string;
    source?: string;
    page?: number;
    limit?: number;
  }
) {
  const { source, id } = normalizeSourceAndId(args.id, args.source);
  const page = clampPage(args.page);
  const pageSize = clampPageSize(args.limit, 10);
  const qs = new URLSearchParams({
    format: 'json',
    page: String(page),
    pageSize: String(pageSize),
  });
  const raw = await fetchText(`${API_BASE}/${encodeURIComponent(source)}/${encodeURIComponent(id)}/references?${qs.toString()}`, {
    cacheTtl: 3600,
  });
  const data = parseJson<any>(raw);
  const hitCount = Number(data.hitCount ?? 0);
  const list = Array.isArray(data.referenceList?.reference) ? data.referenceList.reference : [];
  const references = list.map((r: any) => ({
    id: r.id ? String(r.id) : null,
    source: r.source ? String(r.source) : null,
    title: stripTags(r.title) ?? '',
    authors: r.authorString ? String(r.authorString) : null,
    journal: r.journalAbbreviation ? String(r.journalAbbreviation) : null,
    pub_year: r.pubYear ? String(r.pubYear) : null,
    doi: r.doi ? String(r.doi) : null,
  }));

  return {
    summary: `Article ${source}:${id} cites ${hitCount} references in Europe PMC (returning ${references.length} on page ${page}).`,
    source,
    id,
    hit_count: hitCount,
    page,
    references,
  };
}

export async function searchGrants(
  fetchText: FetchText,
  args: {
    query?: string;
    agency?: string;
    grant_id?: string;
    limit?: number;
  }
) {
  const parts: string[] = [];
  if (args.grant_id?.trim()) parts.push(`GRANT_ID:"${args.grant_id.trim().replace(/"/g, '')}"`);
  if (args.agency?.trim()) parts.push(`GRANT_AGENCY:"${args.agency.trim().replace(/"/g, '')}"`);
  if (args.query?.trim()) parts.push(`(${args.query.trim()})`);
  if (parts.length === 0) {
    throw new InputError('Provide at least one of grant_id, agency, or query.');
  }
  const pageSize = clampPageSize(args.limit, 10);
  const fullQuery = `${parts.join(' AND ')} AND HAS_GRANT:y`;
  const qs = new URLSearchParams({
    query: fullQuery,
    resultType: 'core',
    pageSize: String(pageSize),
    format: 'json',
  });

  const raw = await fetchText(`${API_BASE}/search?${qs.toString()}`, { cacheTtl: 1800 });
  const data = parseJson<any>(raw);
  const hitCount = Number(data.hitCount ?? 0);
  const list = Array.isArray(data.resultList?.result) ? data.resultList.result : [];
  const articles = list.map(normalizeArticle);

  const grantMap = new Map<string, { grant_id: string | null; agency: string | null; acronym: string | null; article_count: number }>();
  for (const a of articles) {
    for (const g of a.grants) {
      const key = `${g.grant_id ?? ''}|${g.agency ?? ''}`;
      const existing = grantMap.get(key);
      if (existing) existing.article_count += 1;
      else grantMap.set(key, { ...g, article_count: 1 });
    }
  }

  return {
    summary: `Found ${hitCount} grant-funded Europe PMC articles (returning ${articles.length} articles with ${grantMap.size} distinct grant records).`,
    query: fullQuery,
    hit_count: hitCount,
    grants: Array.from(grantMap.values()),
    articles,
  };
}
