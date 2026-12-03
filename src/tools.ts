// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getArticleDetails,
  getCitations,
  getReferences,
  InputError,
  REPO,
  searchGrants,
  searchLiterature,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'europepmc-life-sciences',
  metaDescription:
    'Search Europe PMC biomedical literature, article details, citation networks, references, and research grants over MCP.',
  intro:
    'Live Europe PMC life sciences literature search, full article metadata, citation links, bibliography references, and grant funding lookups via the EBI REST API.',
};

export const TOOL_INFO = [
  {
    name: 'search_literature',
    blurb: 'Search Europe PMC biomedical articles and preprints with optional open-access filtering and citation or date sorting.',
  },
  {
    name: 'get_article_details',
    blurb: 'Fetch full metadata, abstract, authors, journal, citation count, and grant links by PMID, PMCID, or DOI.',
  },
  {
    name: 'get_citations',
    blurb: 'Retrieve articles in Europe PMC that cite a given PMID or PMCID.',
  },
  {
    name: 'get_references',
    blurb: 'Retrieve the reference list cited by a given Europe PMC article.',
  },
  {
    name: 'search_grants',
    blurb: 'Find grant-funded life sciences publications and extracted grant metadata by grant ID, funding agency, or topic.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream Europe PMC API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'search_literature',
    {
      title: 'Search Europe PMC literature',
      description:
        'Search over 40 million biomedical and life sciences publications in Europe PMC with optional open-access filtering and sorting.',
      inputSchema: {
        query: z.string().min(1).describe('Search query string (e.g. "CRISPR Cas9", "AUTH:Doudna", or "mRNA vaccine").'),
        open_access_only: z.boolean().optional().describe('Restrict results to open-access full-text articles. Default false.'),
        sort_by: z.enum(['relevance', 'citations', 'date']).optional().describe('Sort order. Default "relevance".'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of articles to return (1-50). Default 10.'),
      },
      annotations: { title: 'Search Europe PMC literature', ...RO },
    },
    wrap((a: any) => searchLiterature(fetchText, a))
  );

  server.registerTool(
    'get_article_details',
    {
      title: 'Get Europe PMC article details',
      description:
        'Retrieve full metadata, abstract, authors, journal details, citation count, and funding grants for a single PMID, PMCID, or DOI.',
      inputSchema: {
        identifier: z.string().min(3).describe('PMID (e.g. "22745249"), PMCID (e.g. "PMC3383430"), or DOI (e.g. "10.1126/science.1225829").'),
      },
      annotations: { title: 'Get Europe PMC article details', ...RO },
    },
    wrap((a: any) => getArticleDetails(fetchText, a))
  );

  server.registerTool(
    'get_citations',
    {
      title: 'Get citing articles in Europe PMC',
      description:
        'Retrieve publications in Europe PMC that cite a target article identified by PMID or PMCID.',
      inputSchema: {
        id: z.string().min(2).describe('Article ID such as PMID "22745249" or PMCID "PMC3383430".'),
        source: z.string().optional().describe('Optional Europe PMC source code ("MED", "PMC", "PPR"). Inferred automatically if omitted.'),
        page: z.number().int().min(1).max(100).optional().describe('1-based page number. Default 1.'),
        limit: z.number().int().min(1).max(50).optional().describe('Results per page (1-50). Default 10.'),
      },
      annotations: { title: 'Get citing articles in Europe PMC', ...RO },
    },
    wrap((a: any) => getCitations(fetchText, a))
  );

  server.registerTool(
    'get_references',
    {
      title: 'Get article references in Europe PMC',
      description:
        'Retrieve the bibliography references cited by a target Europe PMC article.',
      inputSchema: {
        id: z.string().min(2).describe('Article ID such as PMID "22745249" or PMCID "PMC3383430".'),
        source: z.string().optional().describe('Optional Europe PMC source code ("MED", "PMC", "PPR"). Inferred automatically if omitted.'),
        page: z.number().int().min(1).max(100).optional().describe('1-based page number. Default 1.'),
        limit: z.number().int().min(1).max(50).optional().describe('Results per page (1-50). Default 10.'),
      },
      annotations: { title: 'Get article references in Europe PMC', ...RO },
    },
    wrap((a: any) => getReferences(fetchText, a))
  );

  server.registerTool(
    'search_grants',
    {
      title: 'Search Europe PMC research grants',
      description:
        'Search grant-funded biomedical publications and extract linked grant IDs and funding agencies from Europe PMC.',
      inputSchema: {
        query: z.string().optional().describe('Optional scientific topic query (e.g. "cancer immunotherapy").'),
        agency: z.string().optional().describe('Optional funding agency name (e.g. "Wellcome Trust", "NCI NIH HHS").'),
        grant_id: z.string().optional().describe('Optional specific grant identifier (e.g. "R01CA123456").'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of funded articles to return (1-50). Default 10.'),
      },
      annotations: { title: 'Search Europe PMC research grants', ...RO },
    },
    wrap((a: any) => searchGrants(fetchText, a))
  );

  return server;
}
