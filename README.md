# europepmc-life-sciences-mcp

Search Europe PMC biomedical and life sciences publications, retrieve full article details, inspect citing papers and references, and trace research grants over Model Context Protocol (MCP). Biotech R&D teams, medical writers, and literature pipelines can query more than 40 million indexed life sciences records with zero API keys and zero sign-up. It works out of the box.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://europepmc-life-sciences-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `search_literature` | Search Europe PMC articles and preprints with optional open-access filtering and citation or date sorting |
| `get_article_details` | Fetch full metadata, abstract, authors, journal, citation count, and grant links by PMID, PMCID, or DOI |
| `get_citations` | Retrieve articles in Europe PMC that cite a given PMID or PMCID |
| `get_references` | Retrieve the reference list cited by a given Europe PMC article |
| `search_grants` | Find grant-funded biomedical publications and extracted grant IDs by funding agency, grant ID, or topic |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "europepmc-life-sciences": {
      "url": "https://europepmc-life-sciences-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream call hits `ebi.ac.uk/europepmc/webservices/rest` with a clear `User-Agent` header and automatic retry on transient network or 5xx failures. Cloudflare edge caching applies only to HTTP 2xx responses, so upstream faults don't stick in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly down to the SDK version.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.europepmc-life-sciences-mcp) with hosted commercial servers and priority endpoints.
