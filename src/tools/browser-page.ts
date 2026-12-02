import { CdpPageError } from '../cdp/page-errors.js';

export async function pageToolResponse<T extends Record<string, unknown>>(run: () => Promise<T>) {
  try {
    const data = await run();
    return { structuredContent: data, content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
  } catch (error) {
    const failure = error instanceof CdpPageError ? error : new CdpPageError('PAGE_READ_FAILED');
    return {
      isError: true,
      content: [{ type: 'text' as const, text: JSON.stringify({ code: failure.code, error: failure.message }) }],
    };
  }
}
