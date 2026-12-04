/** One test on one server in a run, as `fhirtone results --json` lists it. */
export type Result = {
    suite: string;
    server: string;
    /** Test id inside the suite: case/test, e.g. crud/read. */
    test: string;
    /** pass; fail = the server breaks the rule; error = the rule could not be checked; unsupported = not declared by the server. */
    status: "pass" | "fail" | "error" | "unsupported" | "skip";
    title?: string;
    /** URL of the spec rule the test checks. */
    rule?: string;
    /** Assertion or error message of a fail or error. */
    message?: string;
    /** Why a test is unsupported or skipped. */
    reason?: string;
};
