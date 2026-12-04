type Test = { selector: string; id: string; title: string; rule?: string; features: string[]; anchors: string[] };
type Case = { selector: string; id: string; title: string; tests: Test[] };
type Suite = {
    selector: string; id: string; package?: string; version?: string; title?: string; description?: string;
    source: string; framework: string; spec?: string; cases: Case[]; tests: number;
};

/** What `fhirtone suites --json` answers: every suite, one suite, case or test, or the matches of a text search. */
export type Catalog =
    | { kind: "list"; suites: Suite[] }
    | { kind: "suite"; suite: Suite }
    | { kind: "case"; suite: Suite; case: Case }
    | { kind: "test"; suite: Suite; case: Case; test: Test }
    | { kind: "search"; query: string; matches: { suite: Suite; suiteMatch: boolean; cases: Case[]; tests: Test[] }[] };
