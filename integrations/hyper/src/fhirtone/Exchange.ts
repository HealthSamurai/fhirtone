/** One HTTP call recorded during a test; headers and bodies are present only when asked for (show with body). */
export type Exchange = {
    method: string;
    url: string;
    /** HTTP status; absent when the request got no response. */
    status?: number;
    ms: number;
    /** Where the call came from when not the test itself, e.g. "fixture patient". */
    note?: string;
    /** Network error of a request that got no response. */
    error?: string;
    reqHeaders?: Record<string, string>;
    reqBody?: string;
    resHeaders?: Record<string, string>;
    resBody?: string;
};
