/** One saved run as `fhirtone runs --json` lists it: id, status, suites × servers and result counts. */
export type RunSummary = {
    /** Run id: pass it to fhirtone.results, fhirtone.show and fhirtone.runView. */
    id: string;
    /** running, done, or failed (the run itself broke, not a test). */
    status: string;
    startedAt: string;
    finishedAt?: string;
    suites: string[];
    servers: string[];
    /** Results by status: pass, fail, error, unsupported, skip. */
    counts: Record<string, number>;
    /** Number of results stored so far. */
    results: number;
    /** Why the run failed, when it did. */
    error?: string;
};
