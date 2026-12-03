import { describe, expect, it } from 'vitest';
import {
  getArticleDetails,
  getCitations,
  getReferences,
  InputError,
  normalizeSourceAndId,
  searchGrants,
  searchLiterature,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import type { FetchText } from '../src/types.js';

const SAMPLE_SEARCH = JSON.stringify({
  hitCount: 150,
  resultList: {
    result: [
      {
        id: '22745249',
        source: 'MED',
        pmid: '22745249',
        pmcid: 'PMC6286148',
        doi: '10.1126/science.1225829',
        title: 'A <i>programmable</i> dual-RNA-guided DNA endonuclease in adaptive bacterial immunity.',
        authorString: 'Jinek M, Chylinski K, Fonfara I, Hauer M, Doudna JA, Charpentier E.',
        journalInfo: { journal: { title: 'Science' } },
        pubYear: '2012',
        pubTypeList: { pubType: ['Journal Article'] },
        citedByCount: 12251,
        isOpenAccess: 'Y',
        abstractText: 'Clustered regularly interspaced short palindromic repeats (CRISPR) provide immunity.',
        grantsList: {
          grant: [{ grantId: 'HHMI-01', agency: 'Howard Hughes Medical Institute', acronym: 'HHMI' }],
        },
      },
    ],
  },
});

const SAMPLE_CITATIONS = JSON.stringify({
  hitCount: 12251,
  citationList: {
    citation: [
      {
        id: '42771321',
        source: 'MED',
        title: 'Electroporation for High-Efficiency Delivery of CRISPR.',
        authorString: 'Papaioannou NY, Lederer CW.',
        journalAbbreviation: 'Methods Mol Biol',
        pubYear: '2026',
        citedByCount: 2,
      },
    ],
  },
});

const SAMPLE_REFERENCES = JSON.stringify({
  hitCount: 35,
  referenceList: {
    reference: [
      {
        id: '17379808',
        source: 'MED',
        title: 'CRISPR provides acquired resistance against viruses in prokaryotes.',
        authorString: 'Barrangou R, Fremaux C.',
        journalAbbreviation: 'Science',
        pubYear: '2007',
        doi: '10.1126/science.1138140',
      },
    ],
  },
});

const mockFetch = (body: string, spy?: string[]): FetchText => async (url) => {
  spy?.push(url);
  return body;
};

describe('europepmc-life-sciences-mcp core', () => {
  it('infers MED for numeric PMIDs and PMC for PMCIDs', () => {
    expect(normalizeSourceAndId('22745249')).toEqual({ source: 'MED', id: '22745249' });
    expect(normalizeSourceAndId('pmc3383430')).toEqual({ source: 'PMC', id: 'PMC3383430' });
    expect(() => normalizeSourceAndId('')).toThrow(InputError);
  });

  it('searchLiterature strips HTML tags and supports open_access_only and citation sort', async () => {
    const urls: string[] = [];
    const res = await searchLiterature(mockFetch(SAMPLE_SEARCH, urls), {
      query: 'CRISPR',
      open_access_only: true,
      sort_by: 'citations',
      limit: 5,
    });
    expect(urls[0]).toContain('OPEN_ACCESS%3Ay');
    expect(urls[0]).toContain('sort=CITED+desc');
    expect(res.hit_count).toBe(150);
    expect(res.articles[0].title).toBe('A programmable dual-RNA-guided DNA endonuclease in adaptive bacterial immunity.');
    expect(res.articles[0].is_open_access).toBe(true);
  });

  it('getArticleDetails queries by PMID, PMCID, or DOI', async () => {
    const urls: string[] = [];
    const res = await getArticleDetails(mockFetch(SAMPLE_SEARCH, urls), { identifier: '10.1126/science.1225829' });
    expect(urls[0]).toContain('DOI%3A%2210.1126%2Fscience.1225829%22');
    expect(res.article.pmid).toBe('22745249');
    expect(res.article.grants).toHaveLength(1);
  });

  it('getCitations parses citation list and pagination', async () => {
    const urls: string[] = [];
    const res = await getCitations(mockFetch(SAMPLE_CITATIONS, urls), { id: '22745249', page: 2, limit: 5 });
    expect(urls[0]).toContain('/MED/22745249/citations?');
    expect(urls[0]).toContain('page=2');
    expect(res.hit_count).toBe(12251);
    expect(res.citations[0].id).toBe('42771321');
  });

  it('getReferences parses reference list cleanly', async () => {
    const urls: string[] = [];
    const res = await getReferences(mockFetch(SAMPLE_REFERENCES, urls), { id: '22745249', limit: 5 });
    expect(urls[0]).toContain('/MED/22745249/references?');
    expect(res.hit_count).toBe(35);
    expect(res.references[0].doi).toBe('10.1126/science.1138140');
  });

  it('searchGrants aggregates distinct grant records and validates empty args', async () => {
    const urls: string[] = [];
    const res = await searchGrants(mockFetch(SAMPLE_SEARCH, urls), { agency: 'Howard Hughes Medical Institute' });
    expect(urls[0]).toContain('GRANT_AGENCY%3A%22Howard+Hughes+Medical+Institute%22');
    expect(urls[0]).toContain('HAS_GRANT%3Ay');
    expect(res.grants).toHaveLength(1);
    expect(res.grants[0].grant_id).toBe('HHMI-01');
    await expect(searchGrants(mockFetch(SAMPLE_SEARCH), {})).rejects.toThrow(InputError);
  });

  it('rejects out-of-range limit with InputError', async () => {
    await expect(searchLiterature(mockFetch(SAMPLE_SEARCH), { query: 'CRISPR', limit: 99 })).rejects.toThrow(InputError);
  });
});

describe('europepmc-life-sciences-mcp worker', () => {
  it('returns healthy JSON on /health and HTML on /', async () => {
    const health = await worker.fetch(new Request('https://example.test/health'));
    expect(health.status).toBe(200);
    const body = (await health.json()) as { ok: boolean; name: string };
    expect(body.ok).toBe(true);
    expect(body.name).toBe('europepmc-life-sciences-mcp');

    const root = await worker.fetch(new Request('https://example.test/'));
    expect(root.status).toBe(200);
    expect(await root.text()).toContain('europepmc-life-sciences-mcp');
  });

  it('downgrades future protocol header 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.test/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });

  it('handles initialize and tools/list over Streamable HTTP', async () => {
    const initRes = await worker.fetch(
      new Request('https://example.test/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'vitest', version: '1.0' } },
        }),
      })
    );
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as any;
    expect(initJson.result.serverInfo.name).toBe('europepmc-life-sciences-mcp');

    const listRes = await worker.fetch(
      new Request('https://example.test/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as any;
    expect(listJson.result.tools).toHaveLength(5);
    for (const tool of listJson.result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
    }
  });

  it('rejects non-POST requests on /mcp with 405', async () => {
    const res = await worker.fetch(new Request('https://example.test/mcp', { method: 'GET' }));
    expect(res.status).toBe(405);
  });
});
