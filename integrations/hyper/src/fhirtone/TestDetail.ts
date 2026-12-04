/** What `fhirtone show --json` answers for one test on one server: status, why, the rule, versions and its HTTP calls. */
export type TestDetail = {
    run: string;
    suite: string;
    suiteVersion?: string;
    server: string;
    /** Software name and version the server reported. */
    serverVersion?: string;
    /** Test id inside the suite: case/test. */
    test: string;
    title?: string;
    status: types.fhirtone.Result["status"];
    message?: string;
    reason?: string;
    /** URL of the spec rule. */
    rule?: string;
    /** Spec section numbers or requirement ids from the title, e.g. 3.1.0.2. */
    anchors: string[];
    ms: number;
    exchanges: types.fhirtone.Exchange[];
    /** The same test on the same server in the newest earlier run that has it (show with previous); null when none. */
    previous?: types.fhirtone.TestDetail | null;
};
